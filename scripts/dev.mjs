// Local dev: writes js/config.mjs, runs tsc in watch mode, and serves the site at http://localhost:3000.
// Requests to /api/<name> run the Vercel Function in api/<name>.js, so accounts work locally too.
// Set BROWSER=none to skip opening a browser tab.
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {extname, join, normalize, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

await import('./write-config.mjs');
spawn(process.execPath, ['node_modules/typescript/bin/tsc', '--watch', '--preserveWatchOutput'], {stdio: 'inherit'});

const root = resolve('.');
const port = Number(process.env.PORT) || 3000;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml'};

// Hop-by-hop headers belong to the Node connection, and fetch's Request refuses some of them.
const hopHeaders = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'expect', 'proxy-connection']);
async function serveApi(req, res, name) {
  const path = join(root, 'api', `${name}.js`);
  if (!(await stat(path).catch(() => null))?.isFile()) return res.writeHead(404).end('Not found');
  const handler = (await import(pathToFileURL(path).href))[req.method];
  if (!handler) return res.writeHead(405).end('Method not allowed');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const headers = Object.entries(req.headers).filter(([key]) => !hopHeaders.has(key));
  const request = new Request(`http://${req.headers.host}${req.url}`, {method: req.method, headers,
    body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)});
  const response = await handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

createServer(async (req, res) => {
  const api = /^\/api\/([a-z0-9-]+)$/.exec(new URL(req.url, 'http://x').pathname);
  if (api) return serveApi(req, res, api[1]).catch(error => {
    console.error(`/api/${api[1]} crashed:`, error);
    if (!res.headersSent) res.writeHead(500, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({error: 'The local API crashed. See the terminal for details.'}));
  });
  let file = join(root, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, {'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('Not found');
  }
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close the other server or run with PORT=3001.` : e);
  process.exit(1);
}).listen(port, () => {
  const url = `http://localhost:${port}`;
  console.log(`Serving at ${url}  (Ctrl+C to stop)`);
  if (process.env.BROWSER === 'none') return;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, {stdio: 'ignore', detached: true}).on('error', () => {}).unref();
});
