import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { gameApi } from './server/games.js';

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { study: resolve('index.html'), play: resolve('play.html') } } },
  plugins: [{
    name: 'invite-games',
    configureServer(server) {
      server.middlewares.use(gameApi(resolve(process.env.GAMES_FILE ?? '.games.json')));
    },
    configurePreviewServer(server) {
      server.middlewares.use(gameApi(resolve(process.env.GAMES_FILE ?? '.games.json')));
    },
  }],
});
