import { createServer } from 'node:http';
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameApi } from './games.js';
import { engineApi } from './engines.js';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const file = resolve(process.env.GAMES_FILE ?? 'data/games.json');
if (file === dist || file.startsWith(dist + sep)) throw new Error('Keep GAMES_FILE outside dist.');
statSync(resolve(dist, 'play.html'));
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
const games = gameApi(file, Date.now, {
  secureCookies: process.env.SECURE_COOKIES === '1',
  trustProxy: process.env.TRUST_PROXY === '1',
});
const engines = engineApi({
  executable: process.env.LC0_PATH, weights: process.env.LC0_WEIGHTS, backend: process.env.LC0_BACKEND,
}, games.hasActiveRatedGame);

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.txt': 'text/plain',
};

function serve(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname: path, search } = url;
  if (path === '/healthz') {
    res.setHeader('Cache-Control', 'no-store');
    res.end('ok');
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405).end();
    return;
  }
  if (path === '/') {
    res.writeHead(302, { Location: (url.searchParams.has('review') ? '/index.html' : '/play.html') + search }).end();
    return;
  }
  const allowed = /^\/(?:index\.html|play\.html|(?:assets|engine)\/[\w.-]+)$/.test(path);
  const target = resolve(dist, '.' + path);
  const type = mime[extname(target)];
  const info = allowed && type && statSync(target, { throwIfNoEntry: false });
  if (!info || !info.isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Length', info.size);
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.method === 'HEAD') res.end();
  else createReadStream(target).on('error', () => res.destroy()).pipe(res);
}

const server = createServer({ requestTimeout: 20000, headersTimeout: 10000 }, (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  void games(req, res, () => engines(req, res, () => serve(req, res)));
});
server.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '0.0.0.0', () => {
  console.log('Gambit listening on port ' + server.address().port);
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close());
