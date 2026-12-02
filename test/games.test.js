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

test('rated matchmaking isolates pools, restricts seats and settles each result once', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'variation-rated-'));
  const file = join(directory, 'games.json');
  let time = 1000;
  let api = gameApi(file, () => time);
  const server = createServer((req, res) => api(req, res, () => res.end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  function client() {
    let cookie;
    return async (path, body) => {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...(cookie && { Cookie: cookie }), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) {
        assert.match(setCookie, /HttpOnly; SameSite=Strict/);
        cookie = setCookie.split(';')[0];
      }
      return { status: response.status, data: await response.json() };
    };
  }
  const a = client(), b = client(), guest = client();
  const password = 'unique-test-password';
  assert.equal((await guest('queue', { control: 'blitz' })).status, 401);
  assert.equal((await a('account/register', { name: 'Rook', password })).data.rating.blitz.current, 1200);
  assert.equal((await b('account/register', { name: 'rook', password })).status, 409);
  assert.equal((await b('account/register', { name: 'Knight', password })).status, 200);
  assert.equal((await a('queue', { control: 'blitz' })).data.queued, 'blitz');
  assert.equal((await b('queue', { control: 'rapid' })).data.active, null);
  assert.equal((await b('queue', { cancel: true })).data.queued, undefined);
  const match = (await b('queue', { control: 'blitz' })).data.active;
  assert.ok(match);
  assert.equal((await a('queue')).data.active, match);
  assert.equal((await b('queue', { control: 'rapid' })).data.active, match);
  const route = 'games/' + match;
  const seatA = (await a(route)).data;
  assert.equal(seatA.control, 'Blitz · 3+2');
  assert.equal(seatA.remaining.w, 180000);
  assert.equal(seatA.pgn, undefined);
  assert.equal((await guest(route)).status, 403);
  assert.equal((await guest(route + '/join', {})).status, 403);

  api = gameApi(file, () => time);
  assert.equal((await a('account')).data.active, match);
  const finished = await b(route + '/resign', {});
  assert.equal(finished.status, 200);
  assert.equal(finished.data.rating.after, 1184);
  assert.equal((await b(route + '/resign', {})).status, 409);
  assert.equal((await a(route)).data.rating.after, 1216);
  assert.ok((await a(route)).data.pgn);
  api = gameApi(file, () => time);
  const account = (await a('account')).data;
  assert.equal(account.active, null);
  assert.equal(account.history.length, 1);
  assert.equal(account.rating.rapid.current, 1200);
  assert.equal(account.rating.blitz.wins, 1);

  await a('queue', { control: 'rapid' });
  const rapid = (await b('queue', { control: 'rapid' })).data.active;
  assert.ok(rapid);
  time += 600000;
  assert.equal((await a('account')).data.active, null);
  assert.equal((await b('games/' + rapid)).data.result.reason, 'timeout');
  assert.equal((await a('account')).data.history.length, 2);
  await a('account/logout', {});
  assert.equal((await a('account')).data, null);
  assert.equal((await a('account/login', { name: 'ROOK', password })).data.history.length, 2);
});
