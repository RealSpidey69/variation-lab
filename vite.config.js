import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { engineApi } from './server/engines.js';
import { gameApi } from './server/games.js';

function configure(server) {
  server.middlewares.use(gameApi(resolve(process.env.GAMES_FILE ?? '.games.json')));
  server.middlewares.use(engineApi({
    executable: process.env.LC0_PATH,
    weights: process.env.LC0_WEIGHTS,
    backend: process.env.LC0_BACKEND,
  }));
}

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { study: resolve('index.html'), play: resolve('play.html') } } },
  plugins: [{
    name: 'invite-games',
    configureServer: configure,
    configurePreviewServer: configure,
  }],
});
