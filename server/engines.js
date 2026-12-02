import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import { parseLine } from '../src/game.js';

const budget = 1600;
const timeout = 12000;
const maxPlies = 1024;

export function validatePosition(input) {
  if (typeof input?.fen !== 'string' || !/^[a-zA-Z0-9/ -]{1,120}$/.test(input.fen) ||
      !Array.isArray(input.moves) || input.moves.length > maxPlies) throw new Error('Invalid chess position.');
  const board = new Chess(input.fen);
  const fen = board.fen();
  for (const move of input.moves) {
    if (typeof move !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error('Invalid move history.');
    board.move(move);
  }
  const moves = board.history({ verbose: true }).map(move => move.lan);
  return {
    fen: board.fen(),
    command: 'position fen ' + fen + (moves.length ? ' moves ' + moves.join(' ') : ''),
    count: Math.min(3, board.moves().length),
  };
}

export function searchUci(config, position, signal) {
  return new Promise((resolve, reject) => {
    const args = [
      ...(config.args ?? []),
      ...(config.weights ? ['--weights=' + config.weights] : []),
      ...(config.backend ? ['--backend=' + config.backend] : []),
    ];
    const child = spawn(config.executable, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const output = createInterface({ input: child.stdout });
    const rows = new Map();
    let stage = 'boot';
    let name = 'Lc0';
    const timer = setTimeout(() => finish(new Error('Lc0 timed out.')), timeout);
    const abort = () => finish(new Error('Lc0 search stopped.'));
    function finish(error) {
      if (stage === 'closed') return;
      stage = 'closed';
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      output.close();
      child.kill('SIGKILL');
      if (error) reject(error);
      else resolve({ name, budget, lines: [...rows.values()].sort((a, b) => a.rank - b.rank) });
    }
    const send = command => child.stdin.write(command + '\n');
    child.on('error', () => finish(new Error('Could not start Lc0. Check Lc0 executable settings.')));
    child.on('exit', () => finish(new Error('Lc0 exited early. Check its weights and backend.')));
    child.stdin.on('error', () => finish(new Error('Lc0 closed its input.')));
    output.on('line', line => {
      if (stage === 'boot' && line.startsWith('id name ')) name = line.slice(8).trim();
      if (stage === 'boot' && line === 'uciok') {
        stage = 'ready';
        send('setoption name MultiPV value ' + position.count);
        send('isready');
      } else if (stage === 'ready' && line === 'readyok') {
        stage = 'search';
        send(position.command);
        send('go nodes ' + budget);
      } else if (stage === 'search' && line.startsWith('bestmove')) {
        finish(rows.size ? undefined : new Error('Lc0 returned no candidate lines.'));
      } else if (stage === 'search') {
        const parsed = parseLine(line, position.fen);
        if (parsed && parsed.rank >= 1 && parsed.rank <= position.count) rows.set(parsed.rank, parsed);
      }
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else send('uci');
  });
}

export function engineApi(config, hasActiveRatedGame = () => false) {
  let active = false;
  return async (req, res, next) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path !== '/api/engines' && path !== '/api/engines/lc0') return next();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, data) => {
      if (res.destroyed) return;
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    if (path === '/api/engines' && req.method === 'GET') return send(200, { lc0: Boolean(config.executable), budget });
    if (path !== '/api/engines/lc0' || req.method !== 'POST') return send(405, { error: 'Unsupported method.' });
    try {
      if (hasActiveRatedGame(req)) return send(409, { error: 'Engine analysis is paused during your rated game.' });
    } catch {
      return send(503, { error: 'Could not check your game status.' });
    }
    if (!config.executable) return send(503, { error: 'Lc0 is not configured on this server.' });
    if (active) return send(429, { error: 'Lc0 is busy. Try again shortly.' });
    let position;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 12000) {
          send(413, { error: 'Position request is too large.' });
          return;
        }
      }
      position = validatePosition(JSON.parse(body));
      if (position.count === 0) return send(422, { error: 'This position has no legal moves.' });
    } catch {
      return send(400, { error: 'Enter a valid chess position and move history.' });
    }
    if (active) return send(429, { error: 'Lc0 is busy. Try again shortly.' });
    if (res.destroyed) return;
    active = true;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      send(200, await searchUci(config, position, controller.signal));
    } catch (error) {
      send(502, { error: error.message });
    } finally {
      active = false;
    }
  };
}
