import { mkdir, copyFile } from 'node:fs/promises';

const target = new URL('../public/engine/', import.meta.url);
const source = new URL('../node_modules/stockfish/bin/', import.meta.url);
await mkdir(target, { recursive: true });
for (const extension of ['js', 'wasm']) {
  const name = `stockfish-18-lite-single.${extension}`;
  await copyFile(new URL(name, source), new URL(name, target));
}
await copyFile(new URL('../node_modules/stockfish/Copying.txt', import.meta.url), new URL('COPYING.txt', target));
