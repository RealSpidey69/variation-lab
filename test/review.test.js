import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadGame } from '../src/game.js';
import { reviewGame } from '../src/review.js';

test('Stockfish flags the move that allows Fool’s Mate', async () => {
  const executable = fileURLToPath(new URL('../node_modules/stockfish/bin/stockfish-18-lite-single.js', import.meta.url));
  function worker() {
    const child = spawn(process.execPath, [executable], { stdio: ['pipe', 'pipe', 'inherit'] });
    const adapter = {
      postMessage: message => child.stdin.write(message + '\n'),
      terminate: () => child.kill(),
    };
    createInterface({ input: child.stdout }).on('line', data => adapter.onmessage({ data }));
    child.on('error', error => adapter.onerror(error));
    return adapter;
  }
  const findings = await reviewGame(loadGame('1. f3 e5 2. g4 Qh4#'), 'w', () => {}, worker);
  assert.equal(findings[0].entry.move.san, 'g4');
  assert.equal(findings[0].played.moves[1].san, 'Qh4#');
  assert.equal(findings[0].topic, 'King safety');
});
