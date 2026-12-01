import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { Chess } from 'chess.js';

const initial = 600_000;
const increment = 5_000;
const opponent = color => color === 'w' ? 'b' : 'w';
const fail = (status, message) => Object.assign(new Error(message), { status });

export function gameApi(file, now = Date.now) {
  const games = new Map(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);

  function save() {
    writeFileSync(file + '.tmp', JSON.stringify([...games]), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }

  return async (req, res, next) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!path.startsWith('/api/games')) return next();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    try {
      let input = {};
      if (req.method === 'POST') {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) throw fail(413, 'Request too large.');
        }
        try { input = JSON.parse(body || '{}'); } catch { throw fail(400, 'Invalid request.'); }
        if (!input || typeof input !== 'object') throw fail(400, 'Invalid request.');
      }
      const time = now();
      let game, color, token;
      if (path === '/api/games' && req.method === 'POST') {
        token = randomUUID();
        color = 'w';
        game = { id: randomUUID(), seats: { w: token }, remaining: { w: initial, b: initial }, moves: [], result: null, started: null, offer: null };
        games.set(game.id, game);
        save();
      } else {
        const route = /^\/api\/games\/([a-f0-9-]+)(?:\/(join|move|draw|resign))?$/.exec(path);
        game = route && games.get(route[1]);
        if (!game) throw fail(404, 'Game not found.');
        const action = route[2];
        color = ['w', 'b'].find(seat => game.seats[seat] && req.headers.authorization === 'Bearer ' + game.seats[seat]);
        if (req.method === 'POST' && action === 'join') {
          if (!color && game.seats.b) throw fail(409, 'Both seats are taken.');
          if (!color) {
            color = 'b';
            token = randomUUID();
            game.seats.b = token;
            game.started = time;
            save();
          }
        }
        if (!color) throw fail(403, 'Join from your invite link to play.');
        const board = boardFor(game);
        const turn = board.turn();
        if (game.started !== null && !game.result && time - game.started >= game.remaining[turn]) {
          game.remaining[turn] = 0;
          game.result = { winner: hasMatingMaterial(board, opponent(turn)) ? opponent(turn) : null, reason: 'timeout' };
          save();
        }
        if (req.method === 'POST' && action !== 'join') {
          if (game.result || game.started === null) throw fail(409, 'This game is not in progress.');
          if (action === 'move') {
            if (turn !== color || input.ply !== game.moves.length) throw fail(409, 'The position has changed.');
            let played;
            try { played = board.move(input.move); } catch { throw fail(400, 'Illegal move.'); }
            game.moves.push(played.lan);
            game.remaining[turn] += increment - (time - game.started);
            game.started = time;
            if (game.offer === color) game.offer = null;
            if (board.isCheckmate()) game.result = { winner: color, reason: 'checkmate' };
            else if (board.isDraw()) game.result = { winner: null, reason: board.isStalemate() ? 'stalemate' : 'draw' };
          } else if (action === 'resign' || action === 'draw' && game.offer === opponent(color)) {
            game.remaining[turn] -= time - game.started;
            game.result = { winner: action === 'resign' ? opponent(color) : null, reason: action === 'resign' ? 'resignation' : 'draw agreement' };
          } else if (action === 'draw') {
            game.offer = color;
          } else throw fail(404, 'Unknown game action.');
          save();
        } else if (req.method !== 'GET' && action !== 'join') throw fail(405, 'Unsupported method.');
      }
      const board = boardFor(game);
      const remaining = { ...game.remaining };
      if (game.started !== null && !game.result) remaining[board.turn()] = Math.max(0, remaining[board.turn()] - (time - game.started));
      if (game.result) {
        board.setHeader('Result', game.result.winner === 'w' ? '1-0' : game.result.winner === 'b' ? '0-1' : '1/2-1/2');
      }
      res.end(JSON.stringify({
        id: game.id, color, token, remaining, result: game.result, offer: game.offer,
        active: game.started !== null && !game.result, fen: board.fen(), ply: game.moves.length,
        moves: board.history(), pgn: game.result ? board.pgn() : undefined,
      }));
    } catch (error) {
      res.statusCode = error.status ?? 500;
      res.end(JSON.stringify({ error: error.status ? error.message : 'Could not save the game.' }));
    }
  };
}

function boardFor(game) {
  const board = new Chess();
  for (const move of game.moves) board.move(move);
  return board;
}

function hasMatingMaterial(board, color) {
  // A lone king can never deliver mate, even with help from opposing pieces.
  return !board.isInsufficientMaterial() && board.board().flat().some(piece => piece?.color === color && piece.type !== 'k');
}
