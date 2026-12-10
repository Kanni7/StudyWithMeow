// @ts-check
// The account backend behind /api/study?action=... (see api/study.js).
// It checks Firebase ID tokens from Google sign-in and keeps one Firestore document per account in `members/{uid}`:
//   {email, plan: 'free' | 'kitten' | 'scholar', createdAt, backup?, backupAt?}
// Payments (subscribe, verify, cancel) and shared rooms (group) are not built yet and answer 503.
//
// Environment variables (in Vercel, or in .env.local for `npm run dev`):
//   FIREBASE_SERVICE_ACCOUNT  The service account key JSON from Firebase, pasted as is or base64-encoded.
//   FIREBASE_API_KEY          apiKey from the Firebase web app config.
//   FIREBASE_APP_ID           appId from the Firebase web app config.
//   FIREBASE_AUTH_DOMAIN      Optional. Defaults to <project-id>.firebaseapp.com.
import {initializeApp, getApps, cert} from 'firebase-admin/app';
import {initializeFirestore, FieldValue} from 'firebase-admin/firestore';
import {createRemoteJWKSet, jwtVerify} from 'jose';
// firebase-admin/auth is avoided on purpose: its jwks-rsa dependency require()s the ES-module-only jose,
// which Vercel's Node runtime refuses (ERR_REQUIRE_ESM). Tokens are checked with jose directly instead.

/** @typedef {'free' | 'kitten' | 'scholar'} PlanId */
/** @type {Record<PlanId, number>} */
const PLAN_RANK = {free: 0, kitten: 1, scholar: 2};
const CATS = ['mochi', 'luna', 'pip'];
const OUTFITS = ['none', 'cap', 'bow', 'scarf', 'beanie', 'flowers'];
const ROOM_IDS = ['sunset', 'garden', 'rain', 'lavender', 'night', 'cream'];
const MIX_KINDS = ['rain', 'cafe', 'fire', 'piano'];
const MAX_BODY_CHARS = 512 * 1024;

class HttpError extends Error {
  /** @param {number} status @param {string} message @param {string} code */
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

const json = (/** @type {object} */ body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

/** Reads a setting, dropping whitespace and one pair of surrounding quotes pasted along with it. @param {string} name */
const setting = name => (process.env[name] || '').trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();

/** Parses the key file JSON, pasted as is or base64-encoded. @param {string} raw */
function parseKeyFile(raw) {
  if (!raw.startsWith('{')) return JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  try {
    return JSON.parse(raw);
  } catch (error) {
    // Some forms save the file's line breaks as the two characters \n. In Google's key files a real line break is always
    // followed by two spaces and a quote, or by the closing }, which never happens inside private_key, so only those are restored.
    if (!raw.includes('\\n')) throw error;
    return JSON.parse(raw.replace(/(?:\\n)+$/, '').replace(/\\n(?=  "|}$)/g, '\n'));
  }
}

/** Explains why the key file could not be read, from its shape only, so nothing secret is repeated. @param {string} raw */
function keyFileProblem(raw) {
  if (!raw.includes('private_key') && /firebaseConfig|apiKey|authDomain/.test(raw)) {
    return 'FIREBASE_SERVICE_ACCOUNT holds the web app config. It needs the service account key file instead: Project settings > Service accounts > Generate new private key.';
  }
  if (/^-----BEGIN/.test(raw)) return 'FIREBASE_SERVICE_ACCOUNT holds only the private key. Paste the whole key file, from { to }.';
  if (!raw.startsWith('{')) return 'FIREBASE_SERVICE_ACCOUNT should start with {. Open the key file in Notepad and paste everything in it.';
  if (!raw.endsWith('}')) return 'FIREBASE_SERVICE_ACCOUNT looks cut off: it should end with }. Paste the whole key file.';
  return 'FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole service account key file, from { to }, without changing it.';
}

/** @returns {{account?: any, problem?: string}} */
function readServiceAccount() {
  const raw = setting('FIREBASE_SERVICE_ACCOUNT');
  if (!raw) return {problem: 'FIREBASE_SERVICE_ACCOUNT is not set.'};
  let account;
  try {
    account = parseKeyFile(raw);
  } catch {
    return {problem: keyFileProblem(raw)};
  }
  // Keys pasted through some dashboards arrive with literal "\n" sequences instead of newlines.
  if (typeof account?.private_key === 'string') account.private_key = account.private_key.replace(/\\n/g, '\n');
  if (!account?.private_key && account?.apiKey) return {problem: keyFileProblem(raw)};
  if (!account?.project_id || !account.client_email || !account.private_key) {
    return {problem: 'FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key. Use the key from Project settings > Service accounts.'};
  }
  return {account};
}

/** @type {{ready: boolean, problems?: string[], projectId?: string, firebaseConfig?: object, db?: FirebaseFirestore.Firestore} | undefined} */
let setup;
/** @returns {NonNullable<typeof setup>} */
function connect() {
  if (setup) return setup;
  const {account, problem} = readServiceAccount();
  const apiKey = setting('FIREBASE_API_KEY'), appId = setting('FIREBASE_APP_ID');
  // Names only, never values, so the config response can say what to fix without leaking anything.
  const problems = [problem, !apiKey && 'FIREBASE_API_KEY is not set.', !appId && 'FIREBASE_APP_ID is not set.'].filter(p => typeof p === 'string');
  if (problems.length) {
    console.warn('Accounts are off:', problems.join(' '));
    return (setup = {ready: false, problems});
  }
  try {
    const app = getApps()[0] || initializeApp({credential: cert(account), projectId: account.project_id});
    const authDomain = setting('FIREBASE_AUTH_DOMAIN') || `${account.project_id}.firebaseapp.com`;
    // preferRest skips the gRPC channel setup, which keeps serverless cold starts short.
    const db = initializeFirestore(app, {preferRest: true});
    return (setup = {ready: true, db, projectId: account.project_id, firebaseConfig: {apiKey, authDomain, projectId: account.project_id, appId}});
  } catch (error) {
    console.error('Accounts are off: the Firebase service account could not be used.', error);
    return (setup = {ready: false, problems: ['Firebase rejected the service account key. Generate a new key and paste it into FIREBASE_SERVICE_ACCOUNT.']});
  }
}

// Google's public keys for Firebase ID tokens. jose caches them and refetches when a token names a new key.
const firebaseKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

class InvalidToken extends Error {}

/**
 * Checks a Firebase ID token the way Firebase documents for third-party JWT libraries:
 * an RS256 signature from Google's keys, this project as audience and issuer, an unexpired token, and a user id.
 * @param {string} token @param {string} projectId @param {Parameters<typeof jwtVerify>[1]} keys
 */
export async function verifyFirebaseToken(token, projectId, keys = firebaseKeys) {
  try {
    const {payload} = await jwtVerify(token, keys, {algorithms: ['RS256'], audience: projectId, issuer: `https://securetoken.google.com/${projectId}`, clockTolerance: 5});
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new InvalidToken('The token has no user id.');
    if (typeof payload.auth_time !== 'number' || payload.auth_time > Date.now() / 1000 + 5) throw new InvalidToken('The token has no valid sign-in time.');
    return {uid: payload.sub, email: payload.email_verified === true && typeof payload.email === 'string' ? payload.email.toLowerCase() : ''};
  } catch (error) {
    // Every jose error code means a bad token, except failing to fetch or read Google's keys, which is our problem.
    const code = /** @type {any} */ (error)?.code;
    const keysUnavailable = ['ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID', 'ERR_JOSE_GENERIC'].includes(code);
    const joseError = typeof code === 'string' && (code.startsWith('ERR_JOSE') || code.startsWith('ERR_JW'));
    if (error instanceof InvalidToken || (joseError && !keysUnavailable)) {
      throw new HttpError(401, 'Your sign-in has expired. Please sign in again.', 'SIGN_IN_EXPIRED');
    }
    throw error;
  }
}

/** @param {Request} request @param {string} projectId */
async function signedInUser(request, projectId) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!token) throw new HttpError(401, 'Please sign in first.', 'SIGN_IN_REQUIRED');
  return verifyFirebaseToken(token, projectId);
}

/** Loads the account's document, creating it on first sign-in. @param {FirebaseFirestore.Firestore} db @param {{uid: string, email: string}} user */
async function loadMember(db, user) {
  const ref = db.collection('members').doc(user.uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) await ref.set({email: user.email, plan: 'free', createdAt: FieldValue.serverTimestamp()});
  else if (user.email && snapshot.get('email') !== user.email) await ref.update({email: user.email});
  return {ref, record: snapshot.data() || {}};
}

/** Until payments exist, a plan is whatever the account's `plan` field says; set it by hand in Firestore to grant one. */
const planOf = (/** @type {any} */ record) => /** @type {PlanId} */ (Object.hasOwn(PLAN_RANK, record.plan) ? record.plan : 'free');

/** @param {any} style */
const cleanStyle = style => ({catId: CATS.includes(style?.catId) ? style.catId : 'mochi', outfit: OUTFITS.includes(style?.outfit) ? style.outfit : 'none'});
/** @param {any} mix */
function cleanMix(mix) {
  /** @type {Record<string, number>} */
  const clean = {};
  for (const kind of MIX_KINDS) {
    const volume = Number(mix?.[kind]);
    if (Number.isFinite(volume) && volume > 0) clean[kind] = Math.min(100, Math.round(volume));
  }
  return clean;
}
/** @param {any} d */
const cleanDurations = d => ['focus', 'short', 'long'].every(phase => Number.isInteger(d?.[phase]) && d[phase] >= 1 && d[phase] <= 180)
  ? {focus: d.focus, short: d.short, long: d.long} : null;

/** Validates a backup sent by the browser, with the same limits the app uses. Returns null when it isn't a backup at all. @param {any} data */
export function cleanBackup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const rooms = (Array.isArray(data.rooms) ? data.rooms : []).slice(0, 20).flatMap((/** @type {any} */ room) => {
    const durations = cleanDurations(room?.durations);
    if (!durations || !ROOM_IDS.includes(room.room)) return [];
    return [{id: String(room.id || '').slice(0, 64) || crypto.randomUUID(), name: String(room.name || 'My cozy room').trim().slice(0, 40) || 'My cozy room',
      room: room.room, durations, style: cleanStyle(room.style), mix: cleanMix(room.mix)}];
  });
  const history = (Array.isArray(data.history) ? data.history : []).slice(-2000).flatMap((/** @type {any} */ row) =>
    /^\d{4}-\d{2}-\d{2}$/.test(row?.day) && typeof row.subject === 'string' && Number.isFinite(row.seconds) && row.seconds >= 0
      ? [{day: row.day, subject: row.subject.trim().slice(0, 40) || 'General', seconds: Math.min(86400, Math.round(row.seconds))}] : []);
  const goal = Number.isInteger(data.goal) && data.goal >= 5 && data.goal <= 720 ? data.goal : 120;
  return {style: cleanStyle(data.style), rooms, history, goal, mix: cleanMix(data.mix)};
}

/** @param {Request} request */
async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) throw new HttpError(413, 'That is too large to save.', 'TOO_LARGE');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, 'That request could not be read.', 'BAD_JSON'); }
}

const safeCode = (/** @type {unknown} */ value) => String(value ?? '').replace(/[^\w/-]/g, '').slice(0, 60);

/** @param {Request} request */
export async function handle(request) {
  const action = new URL(request.url).searchParams.get('action') || '';
  try {
    if (action === 'client-error') {
      const body = await readJson(request).catch(() => ({}));
      console.warn('client-error', JSON.stringify({stage: safeCode(body.stage), code: safeCode(body.code), plan: safeCode(body.plan)}));
      return new Response(null, {status: 204});
    }
    const {ready, problems, db, projectId, firebaseConfig} = connect();
    if (action === 'config') return json({accountsReady: ready, paymentsReady: false, testMode: false, ...(firebaseConfig && {firebaseConfig}), ...(problems && {setupProblems: problems})});
    if (['subscribe', 'verify', 'cancel'].includes(action)) throw new HttpError(503, 'Payments are not set up yet. Your free desk still works.', 'PAYMENTS_UNAVAILABLE');
    if (action === 'group') throw new HttpError(503, 'Shared study rooms are not available yet.', 'ROOMS_UNAVAILABLE');
    if (action !== 'me' && action !== 'state') throw new HttpError(404, 'Unknown action.', 'UNKNOWN_ACTION');
    if (!ready || !db || !projectId) throw new HttpError(503, 'Accounts are not set up yet.', 'ACCOUNTS_UNAVAILABLE');

    const user = await signedInUser(request, projectId);
    const {ref, record} = await loadMember(db, user);
    const plan = planOf(record);
    if (action === 'me') return json({plan});

    // Restoring is open to every account, so nobody loses a backup after their plan ends; saving is a paid feature.
    if (request.method === 'GET') return json({data: record.backup ?? null});
    if (request.method !== 'POST') throw new HttpError(405, 'That method is not allowed.', 'METHOD_NOT_ALLOWED');
    if (PLAN_RANK[plan] < PLAN_RANK.kitten) throw new HttpError(403, 'Account backup is part of Study Kitten and Scholar Cat.', 'PLAN_REQUIRED');
    const backup = cleanBackup((await readJson(request)).data);
    if (!backup) throw new HttpError(400, 'That backup could not be read.', 'BAD_BACKUP');
    await ref.set({backup, backupAt: FieldValue.serverTimestamp()}, {merge: true});
    return json({ok: true});
  } catch (error) {
    if (error instanceof HttpError) return json({error: error.message, code: error.code}, error.status);
    console.error(`/api/study ${action} failed`, error);
    return json({error: 'Something went wrong on our side. Please try again.', code: 'SERVER_ERROR'}, 500);
  }
}
