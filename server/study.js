// @ts-check
// The account backend behind /api/study?action=... (see api/study.js).
// It checks Firebase ID tokens from Google sign-in and keeps one Firestore document per account in `members/{uid}`:
//   {email, createdAt, backup?, backupAt?}
// Everything is free, so there are no plans or payments.
// Shared study rooms (action=group) keep one document per room in `rooms/{sha256(code)}`, described above groupAction below.
//
// Environment variables (in Vercel, or in .env.local for `npm run dev`):
//   FIREBASE_SERVICE_ACCOUNT  The service account key JSON from Firebase, pasted as is or base64-encoded.
//   FIREBASE_API_KEY          apiKey from the Firebase web app config.
//   FIREBASE_APP_ID           appId from the Firebase web app config.
//   FIREBASE_AUTH_DOMAIN      Optional. Defaults to <project-id>.firebaseapp.com.
import {initializeApp, getApps, cert} from 'firebase-admin/app';
import {initializeFirestore, FieldValue, FieldPath, Timestamp} from 'firebase-admin/firestore';
import {createHash, randomBytes} from 'node:crypto';
import {createRemoteJWKSet, jwtVerify} from 'jose';
// firebase-admin/auth is avoided on purpose: its jwks-rsa dependency require()s the ES-module-only jose,
// which Vercel's Node runtime refuses (ERR_REQUIRE_ESM). Tokens are checked with jose directly instead.

const CATS = ['mochi', 'luna', 'pip', 'peepee', 'coco'];
const OUTFITS = ['none', 'cap', 'bow', 'scarf', 'beanie', 'flowers'];
const ROOM_IDS = ['sunset', 'garden', 'rain', 'lavender', 'night', 'cream', 'wisteria-steps', 'water-lily-hour', 'rainy-bookshop', 'lantern-cove', 'after-the-rain', 'palm-lake'];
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
  if (!snapshot.exists) await ref.set({email: user.email, createdAt: FieldValue.serverTimestamp()});
  else if (user.email && snapshot.get('email') !== user.email) await ref.update({email: user.email});
  return {ref, record: snapshot.data() || {}};
}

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

// ---- Shared study rooms ----
// rooms/{id}, where id = sha256(code), so knowing a room's id is not enough to join it:
//   {name, code, hostUid, createdAt, expiresAt: Timestamp, mode: 'own' | 'host', timerRevision, timer: Timer | null,
//    members: {[uid]: {seat, name, catId, outfit, joinedAt, seenAt, timer?: Timer}}}
// Timer = {phase, seconds, running, endsAt, durations}. In 'own' mode (the default) each member runs their own timer and
// sees everyone else's. In 'host' mode everyone follows the host's timer, which is also kept in the room's `timer`.
// members/{uid}.roomId points at the room the account is in, so `current` can reconnect after a refresh.
// Add a Firestore TTL policy on rooms.expiresAt to delete ended rooms automatically.
export const ROOM_LIMIT = 6;
const ROOM_HOURS = 24;
const SEEN_WRITE_MS = 30_000; // a poll writes "still here" at most this often, to keep Firestore writes low
const AWAY_MS = 150_000; // members not seen for this long show as away (background tabs poll every 30s)
const PHASES = ['focus', 'short', 'long'];

/** Room or kitten name: no control characters, trimmed, capped. @param {unknown} value @param {number} max @param {string} fallback */
const cleanName = (value, max, fallback) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '') || fallback;
/** @param {string} code */
const roomId = code => createHash('sha256').update(code).digest('hex');
/** @param {unknown} value */
const cleanInvite = value => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value) ? value.toLowerCase() : null;

/** Validates the host's timer. @param {any} timer @param {number} now */
export function cleanTimer(timer, now) {
  if (!timer || !PHASES.includes(timer.phase) || !Number.isInteger(timer.seconds) || timer.seconds < 0 || timer.seconds > 10800) return null;
  const running = timer.running === true && timer.seconds > 0;
  return {phase: timer.phase, seconds: timer.seconds, running, endsAt: running ? now + timer.seconds * 1000 : null, durations: cleanDurations(timer.durations)};
}

/** The member fields a browser may set: its kitten's name and look. @param {any} body */
const memberLook = body => ({name: cleanName(body?.nameTag, 24, 'Kitten'), ...cleanStyle(body?.cat)});

/**
 * What one member's browser sees. Account ids and emails stay on the server; `seat` is a random per-room id for drawing.
 * @param {string} id @param {any} room @param {string} uid @param {number} now
 */
export function roomView(id, room, uid, now) {
  const mode = room.mode === 'host' ? 'host' : 'own';
  const members = Object.entries(room.members || {})
    .sort(([, a], [, b]) => (a.joinedAt || 0) - (b.joinedAt || 0))
    .map(([memberUid, m]) => ({seat: m.seat, name: m.name, catId: m.catId, outfit: m.outfit,
      host: memberUid === room.hostUid, you: memberUid === uid, away: memberUid !== uid && now - (m.seenAt || 0) > AWAY_MS,
      timer: (mode === 'host' ? room.timer : m.timer) || null}));
  return {id, name: room.name, code: room.code, mode, isHost: room.hostUid === uid, members, timer: room.timer || null,
    timerRevision: room.timerRevision || 0, expiresAt: room.expiresAt?.toMillis?.() ?? room.expiresAt, serverNow: now};
}

/** @param {any} room @param {number} now */
const roomEnded = (room, now) => !room || (room.expiresAt?.toMillis?.() ?? room.expiresAt ?? 0) <= now;

/**
 * Handles one /api/study?action=group request for a signed-in account. Operations:
 *   current: the room this account is in, or null.        create: {name, nameTag, cat}
 *   join: {code, nameTag, cat}                            read: {id, nameTag?, cat?}  (the 5-second poll; also says "still here")
 *   timer: {id, timer}  saves the caller's own timer; the host's is also the room's timer. Guests can't while following the host.
 *   mode: {id, mode: 'own' | 'host'} (host only)          leave: {id} (the host ends the room for everyone)
 * @param {FirebaseFirestore.Firestore} db @param {{uid: string}} user @param {any} body @param {number} [now]
 */
export async function groupAction(db, user, body, now = Date.now()) {
  const {uid} = user;
  const operation = body?.operation;
  const memberRef = db.collection('members').doc(uid);
  const rooms = db.collection('rooms');
  const notFound = () => new HttpError(404, 'This study room has ended or expired.', 'ROOM_NOT_FOUND');

  if (operation === 'current') {
    const id = (await memberRef.get()).get('roomId');
    if (typeof id !== 'string' || !id) return null;
    const room = (await rooms.doc(id).get()).data();
    if (roomEnded(room, now) || !room?.members?.[uid]) {
      await memberRef.set({roomId: FieldValue.delete()}, {merge: true});
      return null;
    }
    return roomView(id, room, uid, now);
  }

  if (operation === 'create') {
    const code = randomBytes(16).toString('hex'), id = roomId(code);
    const room = {name: cleanName(body.name, 40, 'Our study desk'), code, hostUid: uid, createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + ROOM_HOURS * 3600_000), mode: 'own', timer: null, timerRevision: 0,
      members: {[uid]: {seat: randomBytes(6).toString('hex'), ...memberLook(body), joinedAt: now, seenAt: now}}};
    await db.runTransaction(async tx => {
      const current = (await tx.get(memberRef)).get('roomId');
      if (typeof current === 'string' && current) {
        const other = (await tx.get(rooms.doc(current))).data();
        if (!roomEnded(other, now) && other?.members?.[uid]) throw new HttpError(409, 'You’re already in a study room. Leave it before making another.', 'ALREADY_IN_ROOM');
      }
      tx.create(rooms.doc(id), room);
      tx.set(memberRef, {roomId: id}, {merge: true});
    });
    return roomView(id, room, uid, now);
  }

  if (operation === 'join') {
    const code = cleanInvite(body.code);
    if (!code) throw new HttpError(400, 'Paste a complete invite link or its 32-character code.', 'BAD_INVITE');
    const id = roomId(code), ref = rooms.doc(id);
    const room = await db.runTransaction(async tx => {
      const [snapshot, member] = await Promise.all([tx.get(ref), tx.get(memberRef)]);
      const room = snapshot.data();
      if (roomEnded(room, now)) throw new HttpError(404, 'This invitation has ended. Ask your friend for a new link.', 'ROOM_NOT_FOUND');
      const current = member.get('roomId');
      if (typeof current === 'string' && current && current !== id) {
        const other = (await tx.get(rooms.doc(current))).data();
        if (!roomEnded(other, now) && other?.members?.[uid]) throw new HttpError(409, 'You’re already in another study room. Leave it before joining this one.', 'ALREADY_IN_ROOM');
      }
      const members = room.members || {};
      if (!members[uid] && Object.keys(members).length >= ROOM_LIMIT) throw new HttpError(409, `This room is full: it holds ${ROOM_LIMIT} people.`, 'ROOM_FULL');
      const entry = {seat: members[uid]?.seat || randomBytes(6).toString('hex'), ...memberLook(body), joinedAt: members[uid]?.joinedAt || now, seenAt: now};
      tx.update(ref, new FieldPath('members', uid), entry);
      tx.set(memberRef, {roomId: id}, {merge: true});
      return {...room, members: {...members, [uid]: entry}};
    });
    return roomView(id, room, uid, now);
  }

  if (!['read', 'timer', 'mode', 'leave'].includes(operation)) throw new HttpError(400, 'Unknown room operation.', 'BAD_OPERATION');
  const id = typeof body.id === 'string' && /^[a-f0-9]{64}$/.test(body.id) ? body.id : null;
  if (!id) throw notFound();
  const ref = rooms.doc(id);
  const snapshot = await ref.get();
  const room = snapshot.data();
  if (roomEnded(room, now)) {
    if (snapshot.exists) await ref.delete().catch(() => {});
    throw notFound();
  }
  const me = room.members?.[uid];
  if (!me) throw new HttpError(403, 'You’re no longer in this study room.', 'NOT_A_MEMBER');

  if (operation === 'read') {
    // Write "still here" only when the look changed or the last write is getting old.
    const look = body.cat || body.nameTag ? memberLook(body) : null;
    const changed = look && (look.name !== me.name || look.catId !== me.catId || look.outfit !== me.outfit);
    if (changed || now - (me.seenAt || 0) > SEEN_WRITE_MS) {
      const entry = {...me, ...(look || {}), seenAt: now};
      await ref.update(new FieldPath('members', uid), entry);
      room.members[uid] = entry;
    }
    return roomView(id, room, uid, now);
  }

  if (operation === 'timer') {
    const isHost = room.hostUid === uid;
    if (room.mode === 'host' && !isHost) throw new HttpError(409, 'Your host is leading the timer right now.', 'FOLLOWING_HOST');
    const timer = cleanTimer(body.timer, now);
    if (!timer) throw new HttpError(400, 'That timer could not be read.', 'BAD_TIMER');
    const entry = {...me, timer, seenAt: now};
    if (isHost) {
      const timerRevision = (room.timerRevision || 0) + 1;
      await ref.update(new FieldPath('members', uid), entry, 'timer', timer, 'timerRevision', timerRevision);
      Object.assign(room, {timer, timerRevision});
    } else await ref.update(new FieldPath('members', uid), entry);
    room.members[uid] = entry;
    return roomView(id, room, uid, now);
  }

  if (operation === 'mode') {
    if (room.hostUid !== uid) throw new HttpError(403, 'Only the host can change how the room’s timers work.', 'NOT_HOST');
    if (!['own', 'host'].includes(body.mode)) throw new HttpError(400, 'Unknown timer mode.', 'BAD_MODE');
    // A new revision makes followers pick up the host's timer straight away.
    const timerRevision = (room.timerRevision || 0) + 1;
    await ref.update('mode', body.mode, 'timerRevision', timerRevision);
    return roomView(id, {...room, mode: body.mode, timerRevision}, uid, now);
  }

  // leave: a guest steps out; the host ends the room for everyone (their stale roomId is cleared by `current`).
  if (room.hostUid === uid) await ref.delete();
  else await ref.update(new FieldPath('members', uid), FieldValue.delete());
  await memberRef.set({roomId: FieldValue.delete()}, {merge: true});
  return {ok: true};
}

/** @param {Request} request */
export async function handle(request) {
  const action = new URL(request.url).searchParams.get('action') || '';
  try {
    if (action === 'client-error') {
      const body = await readJson(request).catch(() => ({}));
      console.warn('client-error', JSON.stringify({stage: safeCode(body.stage), code: safeCode(body.code)}));
      return new Response(null, {status: 204});
    }
    const {ready, problems, db, projectId, firebaseConfig} = connect();
    if (action === 'config') return json({accountsReady: ready, roomsReady: ready, ...(firebaseConfig && {firebaseConfig}), ...(problems && {setupProblems: problems})});
    if (!['me', 'state', 'group'].includes(action)) throw new HttpError(404, 'Unknown action.', 'UNKNOWN_ACTION');
    if (!ready || !db || !projectId) throw new HttpError(503, 'Accounts are not set up yet.', 'ACCOUNTS_UNAVAILABLE');

    const user = await signedInUser(request, projectId);
    if (action === 'group') {
      if (request.method !== 'POST') throw new HttpError(405, 'That method is not allowed.', 'METHOD_NOT_ALLOWED');
      return json(await groupAction(db, user, await readJson(request)));
    }
    const {ref, record} = await loadMember(db, user);
    if (action === 'me') return json({ok: true});

    if (request.method === 'GET') return json({data: record.backup ?? null});
    if (request.method !== 'POST') throw new HttpError(405, 'That method is not allowed.', 'METHOD_NOT_ALLOWED');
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
