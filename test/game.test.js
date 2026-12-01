import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMove, loadGame, parseLine, positionCommand } from '../src/game.js';

test('PGN and alternate moves preserve the mainline and branch history', () => {
  const { root, mainline } = loadGame('1. e4 e5 2. Nf3');
  const branch = addMove(mainline[0], 'c5');
  assert.equal(mainline[1].move.san, 'e5');
  assert.equal(addMove(mainline[0], 'c5'), branch);
  assert.equal(positionCommand(branch), `position fen ${root.fen} moves e2e4 c7c5`);
  assert.throws(() => addMove(branch, 'e2e5'));
});

test('custom starting position supports all legal promotions', () => {
  const { root } = loadGame('[SetUp "1"]\n[FEN "7k/P7/8/8/8/8/8/4K3 w - - 0 1"]\n\n*');
  const knight = addMove(root, 'a7a8n');
  assert.equal(knight.move.promotion, 'n');
  assert.ok(positionCommand(knight).endsWith('moves a7a8n'));
});

test('UCI parsing retains score and converts candidate moves to SAN', () => {
  const { root } = loadGame();
  const line = parseLine('info depth 14 seldepth 20 multipv 2 score cp 24 nodes 4300 pv e2e4 e7e5', root.fen);
  assert.deepEqual(line.moves.map(move => move.san), ['e4', 'e5']);
  assert.equal(line.rank, 2);
  assert.equal(line.score, 24);
  assert.equal(parseLine('info depth 14 multipv 2 score cp 24 pv e2e5', root.fen), null);
});
