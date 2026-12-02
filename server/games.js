import { randomBytes, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { Chess } from 'chess.js';
import { controls, digest, opposite as opponent, passwordHash, secret, settleRatings, startingRating, verifyPassword } from './ratings.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const queueAge = 20000;

export function gameApi(file, now = Date.now, { secureCookies = false, trustProxy = false } = {}) {
  let saved = existsSync(file) ? readFileSync(file, 'utf8') : '{}';
  let games, accounts, sessions;
  const queue = new Map();
  const attempts = new Map();

  function restore() {
    const data = JSON.parse(saved);
    games = new Map(Array.isArray(data) ? data : data.games);
    accounts = new Map(data.accounts);
    sessions = new Map(data.sessions);
  }
  restore();

  function save() {
    const snapshot = JSON.stringify({ games: [...games], accounts: [...accounts], sessions: [...sessions] });
    try {
      writeFileSync(file + '.tmp', snapshot, { mode: 0o600, flush: true });
      renameSync(file + '.tmp', file);
      saved = snapshot;
    } catch (error) {
      restore();
      throw error;
    }
    if (process.platform !== 'win32') {
      try {
        const directory = openSync(dirname(file), 'r');
        try { fsyncSync(directory); } finally { closeSync(directory); }
      } catch (error) {
        console.error('Could not sync the game data directory:', error.code);
      }
    }
  }

  function createGame({ control = 'rapid', token, players, time = null }) {
    const { initial } = controls[control];
    const game = {
      id: randomUUID(), seats: token ? { w: token } : {}, remaining: { w: initial, b: initial },
      moves: [], result: null, started: time, offer: null, control, rated: Boolean(players), players,
    };
    games.set(game.id, game);
    return game;
  }

  function expire(game, time, board) {
    if (!game || game.result || game.started === null) return;
    board ??= boardFor(game);
    const turn = board.turn();
    if (time - game.started < game.remaining[turn]) return;
    game.remaining[turn] = 0;
    game.result = { winner: hasMatingMaterial(board, opponent(turn)) ? opponent(turn) : null, reason: 'timeout' };
    settleRatings(game, accounts, time);
    save();
  }

  function profile(account, time) {
    if (account.active) expire(games.get(account.active), time);
    const rating = {};
    for (const control of Object.keys(controls)) {
      rating[control] = { current: account.ratings[control] ?? startingRating, peak: startingRating, wins: 0, losses: 0, draws: 0 };
    }
    for (const entry of account.history) {
      const pool = rating[entry.control];
      pool.peak = Math.max(pool.peak, entry.after);
      const key = entry.result === 'loss' ? 'losses' : entry.result + 's';
      pool[key]++;
    }
    return { name: account.name, rating, history: account.history.slice(-25).reverse(), active: account.active, queued: queue.get(account.id)?.control };
  }

  function sessionCookie(req, res, value, maxAge) {
    const secure = secureCookies || req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', 'variation_session=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : ''));
  }

  function currentSession(req) {
    const raw = /(?:^|;\s*)variation_session=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    return raw && digest(raw);
  }

  function enqueue(account, control, time) {
    const prior = queue.get(account.id);
    const entry = { control, since: prior?.control === control ? prior.since : time, seen: time };
    queue.set(account.id, entry);
    const ownRating = account.ratings[control] ?? startingRating;
    const eligible = [...queue.entries()].filter(([id, candidate]) => {
      const other = accounts.get(id);
      if (id === account.id || other.active || control !== candidate.control) return false;
      const difference = Math.abs((other.ratings[control] ?? startingRating) - ownRating);
      const seconds = (time - Math.min(entry.since, candidate.since)) / 1000;
      return difference <= 150 + 25 * seconds;
    }).sort((a, b) => a[1].since - b[1].since);
    if (!eligible.length) return;
    const other = accounts.get(eligible[0][0]);
    const [w, b] = randomBytes(1)[0] % 2 ? [account.id, other.id] : [other.id, account.id];
    const game = createGame({ control, players: { w, b }, time });
    account.active = other.active = game.id;
    save();
    queue.delete(account.id);
    queue.delete(other.id);
  }

  function accountFor(req, time) {
    const session = sessions.get(currentSession(req));
    return session?.expires > time ? accounts.get(session.id) : null;
  }

  function limitLogin(req, time) {
    for (const [key, attempt] of attempts) if (attempt.until <= time) attempts.delete(key);
    const forwarded = trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
    const ip = forwarded || req.socket.remoteAddress;
    const attempt = attempts.get(ip) ?? { count: 0, until: time + 60000 };
    attempts.set(ip, attempt);
    if (++attempt.count > 12) throw fail(429, 'Too many attempts. Try again in a minute.');
  }

  function issueSession(req, res, account, time) {
    const sessionKey = currentSession(req);
    if (sessionKey) sessions.delete(sessionKey);
    for (const [key, entry] of sessions) if (entry.expires <= time) sessions.delete(key);
    const token = secret();
    sessions.set(digest(token), { id: account.id, expires: time + sessionAge });
    save();
    sessionCookie(req, res, token, sessionAge / 1000);
  }

  function validPassword(password) {
    return typeof password === 'string' && password.length >= 12 && password.length <= 128;
  }

  const api = async (req, res, next) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!['/api/games', '/api/account', '/api/queue', '/api/fair-play'].some(prefix => path === prefix || path.startsWith(prefix + '/'))) return next();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    try {
      let input = {};
      if (req.method === 'POST') {
        const site = req.headers['sec-fetch-site'];
        if (site && site !== 'same-origin' && site !== 'none') throw fail(403, 'Open Variation Lab directly to continue.');
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) throw fail(413, 'Request too large.');
        }
        try { input = JSON.parse(body || '{}'); } catch { throw fail(400, 'Invalid request.'); }
        if (!input || typeof input !== 'object') throw fail(400, 'Invalid request.');
      }
      const time = now();
      const sessionKey = currentSession(req);
      let account = accountFor(req, time);
      for (const [id, entry] of queue) if (time - entry.seen >= queueAge) queue.delete(id);
      if (path === '/api/fair-play' && req.method === 'GET') {
        return res.end(JSON.stringify({ active: api.hasActiveRatedGame(req) }));
      }
      if (path === '/api/account') {
        if (req.method !== 'GET') throw fail(405, 'Unsupported method.');
        return res.end(JSON.stringify(account ? profile(account, time) : null));
      }
      if ((path === '/api/account/register' || path === '/api/account/login') && req.method === 'POST') {
        const { name, password } = input;
        if (typeof name !== 'string' || !/^[a-zA-Z0-9_]{3,24}$/.test(name) || !validPassword(password)) {
          throw fail(400, 'Use a 3–24 character username and a 12–128 character password.');
        }
        limitLogin(req, time);
        const username = name.toLowerCase();
        const found = accounts.get(username);
        if (path.endsWith('/register')) {
          const hash = await passwordHash(password);
          if (accounts.has(username)) throw fail(409, 'That username is taken.');
          account = { id: username, name, hash, active: null, ratings: {}, history: [] };
          accounts.set(username, account);
        } else {
          const hash = found?.hash;
          if (!await verifyPassword(password, hash) || accounts.get(username)?.hash !== hash) {
            throw fail(401, 'Check your username and password.');
          }
          account = accounts.get(username);
        }
        issueSession(req, res, account, time);
        return res.end(JSON.stringify(profile(account, time)));
      }
      if (path === '/api/account/password' && req.method === 'POST') {
        if (!account) throw fail(401, 'Sign in to change your password.');
        const { password, newPassword } = input;
        if (!validPassword(password) || !validPassword(newPassword) || password === newPassword) {
          throw fail(400, 'Choose a different password with 12–128 characters.');
        }
        limitLogin(req, time);
        const original = account.hash;
        if (!await verifyPassword(password, original)) throw fail(401, 'Check your current password.');
        const replacement = await passwordHash(newPassword);
        account = accountFor(req, now());
        if (!account || account.hash !== original) throw fail(409, 'Your session changed. Sign in again.');
        account.hash = replacement;
        for (const [key, entry] of sessions) if (entry.id === account.id) sessions.delete(key);
        issueSession(req, res, account, now());
        return res.end(JSON.stringify(profile(account, now())));
      }
      if (path === '/api/account/logout' && req.method === 'POST') {
        if (account) queue.delete(account.id);
        if (sessionKey && sessions.delete(sessionKey)) save();
        sessionCookie(req, res, '', 0);
        return res.end('null');
      }
      if (path === '/api/queue') {
        if (!account) throw fail(401, 'Sign in to play rated games.');
        if (account.active) expire(games.get(account.active), time);
        if (req.method === 'POST' && input.cancel === true) queue.delete(account.id);
        else if (req.method === 'POST') {
          if (!Object.hasOwn(controls, input.control)) throw fail(400, 'Choose Rapid or Blitz.');
          if (!account.active) enqueue(account, input.control, time);
        } else if (req.method === 'GET') {
          const entry = queue.get(account.id);
          if (entry && !account.active) enqueue(account, entry.control, time);
        } else throw fail(405, 'Unsupported method.');
        return res.end(JSON.stringify(profile(account, time)));
      }

      let game, color, token;
      if (path === '/api/games' && req.method === 'POST') {
        token = randomUUID();
        color = 'w';
        game = createGame({ token });
        save();
      } else {
        const route = /^\/api\/games\/([a-f0-9-]+)(?:\/(join|move|draw|resign|report))?$/.exec(path);
        game = route && games.get(route[1]);
        if (!game) throw fail(404, 'Game not found.');
        const action = route[2];
        color = ['w', 'b'].find(seat => game.rated
          ? account?.id === game.players[seat]
          : game.seats[seat] && req.headers.authorization === 'Bearer ' + game.seats[seat]);
        if (req.method === 'POST' && action === 'join') {
          if (game.rated) throw fail(403, 'Sign in with your match account.');
          if (!color && game.seats.b) throw fail(409, 'Both seats are taken.');
          if (!color) {
            color = 'b';
            token = randomUUID();
            game.seats.b = token;
            game.started = time;
            save();
          }
        }
        if (!color) throw fail(403, game.rated ? 'Sign in with your match account.' : 'Join from your invite link to play.');
        if (action === 'report' && req.method === 'POST') {
          if (!game.rated || !game.result) throw fail(409, 'You can report a completed rated match.');
          if (!['engine-assistance', 'rating-manipulation'].includes(input.reason)) throw fail(400, 'Choose a report reason.');
          game.reports ??= {};
          if (!game.reports[color]) {
            game.reports[color] = { time, reason: input.reason };
            save();
          }
          return res.end(JSON.stringify({ reported: true }));
        }
        const board = boardFor(game);
        const turn = board.turn();
        expire(game, time, board);
        if (req.method === 'POST' && action !== 'join') {
          if (game.result || game.started === null) throw fail(409, 'This game is not in progress.');
          if (action === 'move') {
            if (turn !== color || input.ply !== game.moves.length) throw fail(409, 'The position has changed.');
            let played;
            try { played = board.move(input.move); } catch { throw fail(400, 'Illegal move.'); }
            game.moves.push(played.lan);
            game.remaining[turn] += controls[game.control ?? 'rapid'].increment - (time - game.started);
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
          if (game.result) settleRatings(game, accounts, time);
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
        rated: Boolean(game.rated), reported: Boolean(game.reports?.[color]), control: controls[game.control ?? 'rapid'].label, rating: game.rating?.[color],
        active: game.started !== null && !game.result, fen: board.fen(), ply: game.moves.length,
        moves: board.history(), last: game.moves.length ? { from: game.moves.at(-1).slice(0, 2), to: game.moves.at(-1).slice(2, 4) } : undefined, pgn: game.result ? board.pgn() : undefined,
      }));
    } catch (error) {
      res.statusCode = error.status ?? 500;
      res.end(JSON.stringify({ error: error.status ? error.message : 'Could not save the game.' }));
    }
  };
  api.hasActiveRatedGame = req => {
    const time = now();
    const account = accountFor(req, time);
    if (!account?.active) return false;
    const game = games.get(account.active);
    expire(game, time);
    return Boolean(game?.rated && !game.result);
  };
  return api;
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
