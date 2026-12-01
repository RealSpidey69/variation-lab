import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gameApi } from '../server/games.js';
import { loadGame } from '../src/game.js';

async function harness(t) {
  const directory = await mkdtemp(join(tmpdir(), 'variation-lab-'));
  const file = join(directory, 'games.json');
  let time = 1000;
  let api = gameApi(file, () => time);
  const server = createServer((req, res) => api(req, res, () => res.end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/games';
  async function request(path, token, input) {
    const response = await fetch(base + path, {
      method: input === undefined ? 'GET' : 'POST',
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      body: JSON.stringify(input),
    });
    return { status: response.status, ...await response.json() };
  }
  const white = await request('', null, {});
  const path = '/' + white.id;
  const black = await request(path + '/join', null, {});
  return {
    white, black, path, request, advance: ms => { time += ms; },
    restart: () => { api = gameApi(file, () => time); },
  };
}

test('private seats play to mate and only receive PGN after the game', async t => {
  const { white, black, path, request, advance, restart } = await harness(t);
  assert.equal(white.active, false);
  assert.equal(black.active, true);
  assert.equal((await request(path)).status, 403);
  assert.equal((await request(path + '/join', null, {})).status, 409);
  assert.equal((await request(path + '/move', black.token, { ply: 0, move: 'e5' })).status, 409);
  assert.equal((await request(path + '/move', white.token, { ply: 0, move: 'f2f5' })).status, 400);
  advance(1000);
  const first = await request(path + '/move', white.token, { ply: 0, move: 'f3' });
  assert.equal(first.remaining.w, 604000);
  assert.equal(first.pgn, undefined);
  restart();
  assert.equal((await request(path, black.token)).ply, 1);
  assert.equal((await request(path + '/move', black.token, { ply: 0, move: 'e5' })).status, 409);
  assert.equal((await request(path + '/move', black.token, { ply: 1, move: 'e5' })).ply, 2);
  assert.equal((await request(path + '/move', white.token, { ply: 2, move: 'g4' })).ply, 3);
  const finished = await request(path + '/move', black.token, { ply: 3, move: 'Qh4#' });
  assert.deepEqual(finished.result, { winner: 'b', reason: 'checkmate' });
  assert.equal(loadGame(finished.pgn).mainline.length, 4);
  assert.equal((await request(path, white.token)).pgn, finished.pgn);
});

test('server resolves a flag before a late move', async t => {
  const { white, path, request, advance } = await harness(t);
  advance(600000);
  assert.equal((await request(path + '/move', white.token, { ply: 0, move: 'e4' })).status, 409);
  const result = await request(path, white.token);
  assert.equal(result.remaining.w, 0);
  assert.deepEqual(result.result, { winner: 'b', reason: 'timeout' });
});

test('draw offer needs acceptance from the other seat', async t => {
  const { white, black, path, request } = await harness(t);
  assert.equal((await request(path + '/draw', white.token, {})).offer, 'w');
  const result = await request(path + '/draw', black.token, {});
  assert.deepEqual(result.result, { winner: null, reason: 'draw agreement' });
});
