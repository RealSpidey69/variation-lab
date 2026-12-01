import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_POSITION } from 'chess.js';
import { engineApi, validatePosition } from '../server/engines.js';

test('Lc0 forwards legal move history and returns ranked, playable variations', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'variation-engines-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const fixture = join(folder, 'uci-fixture.cjs');
  await writeFile(fixture, `const lines = require('node:readline').createInterface({ input: process.stdin });
lines.on('line', line => {
  if (line === 'uci') console.log('id name Lc0 test\\nuciok');
  if (line === 'isready') console.log('readyok');
  if (line.startsWith('position ') && !line.endsWith(' moves e2e4')) process.exit(1);
  if (line === 'go nodes 1600') {
    console.log('info depth 5 score cp 16 nodes 1600 multipv 2 pv c7c5 g1f3');
    console.log('info depth 5 score cp 28 nodes 1600 multipv 1 pv e7e5 g1f3');
    console.log('bestmove e7e5');
  }
});
`);

  const configured = engineApi({ executable: process.execPath, args: [fixture] });
  const unconfigured = engineApi({});
  const handler = (req, res) => {
    const api = req.headers['x-without-lc0'] ? unconfigured : configured;
    return api(req, res, () => res.end());
  };
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/engines';
  const position = { fen: DEFAULT_POSITION, moves: ['e2e4'] };
  const post = (body, headers) => fetch(base + '/lc0', { method: 'POST', body: JSON.stringify(body), headers });

  assert.deepEqual(await (await fetch(base)).json(), { lc0: true, budget: 1600 });
  assert.equal((await post(position, { 'x-without-lc0': '1' })).status, 503);
  assert.equal((await post({ ...position, moves: ['e2e5'] })).status, 400);
  const response = await post(position);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.name, 'Lc0 test');
  assert.deepEqual(result.lines.map(line => line.moves.map(move => move.san)), [['e5', 'Nf3'], ['c5', 'Nf3']]);
});

test('Lc0 input rejects multiline commands and counts legal candidates', () => {
  assert.throws(() => validatePosition({ fen: DEFAULT_POSITION + '\nquit', moves: [] }));
  assert.throws(() => validatePosition({ fen: DEFAULT_POSITION, moves: ['e2e4\nquit'] }));
  assert.equal(validatePosition({ fen: '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', moves: [] }).count, 0);
});
