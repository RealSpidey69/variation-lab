import { defineConfig } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'gambit-browser-'));
process.on('exit', () => rmSync(data, { recursive: true, force: true }));
const url = 'http://127.0.0.1:4317';
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    baseURL: url,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'npm start',
    url: url + '/healthz',
    env: { HOST: '127.0.0.1', PORT: '4317', GAMES_FILE: join(data, 'games.json') },
  },
});
