import { resolve } from 'node:path';
import { defineConfig, normalizePath } from 'vite';
import { engineApi } from './server/engines.js';
import { gameApi } from './server/games.js';

const gamesFile = normalizePath(resolve(process.env.GAMES_FILE ?? '.games.json'));
for (const directory of ['public', 'dist']) {
  if (gamesFile.startsWith(normalizePath(resolve(directory)) + '/')) {
    throw new Error('GAMES_FILE must be outside public and dist.');
  }
}

function configure(server) {
  server.middlewares.use((req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/' || req.method !== 'GET') return next();
    const page = url.searchParams.has('review') ? '/index.html' : '/play.html';
    res.writeHead(302, { Location: page + url.search }).end();
  });
  const games = gameApi(gamesFile);
  server.middlewares.use(games);
  server.middlewares.use(engineApi({
    executable: process.env.LC0_PATH,
    weights: process.env.LC0_WEIGHTS,
    backend: process.env.LC0_BACKEND,
  }, games.hasActiveRatedGame));
}

export default defineConfig({
  base: './',
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.games.json*', gamesFile, gamesFile + '.tmp'] },
  },
  build: { rollupOptions: { input: { study: resolve('index.html'), play: resolve('play.html') } } },
  plugins: [{
    name: 'invite-games',
    configureServer: configure,
    configurePreviewServer: configure,
  }],
});
