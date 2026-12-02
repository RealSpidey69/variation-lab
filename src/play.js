import { Chess } from 'chess.js';
import { button, renderBoard } from './board.js';
import { gameRequest, seatToken } from './match-api.js';
import { setupLobby } from './lobby.js';
import './style.css';
import './landing.css';

const find = id => document.getElementById(id);
const url = new URL(location.href);
const human = color => color === 'w' ? 'White' : 'Black';
let id = url.searchParams.get('game');
let state;
let selected;
let pending = false;
let receivedAt = performance.now();

function render() {
  const board = new Chess(state?.fen);
  document.body.dataset.view = id ? 'game' : 'lobby';
  document.body.dataset.color = state?.color ?? 'w';
  find('play-title').textContent = state?.rated || url.searchParams.has('rated') ? 'Rated game' : 'Private game';
  const canMove = state?.active && board.turn() === state.color && !pending;
  const legal = canMove ? board.moves({ verbose: true }) : [];
  renderBoard(find('board'), { board, legal, flipped: state?.color === 'b', selected, last: state?.last, disabled: !canMove, onSquare(square, piece) {
    const moves = legal.filter(move => move.from === selected && move.to === square);
    if (moves.length === 1) return play(moves[0]);
    if (moves.length) {
      find('promotion').replaceChildren(...moves.map(move => button(move.san, () => play(move))));
      find('promotion').hidden = false;
      return;
    }
    find('promotion').hidden = true;
    selected = piece?.color === state.color ? square : null;
    render();
    find('board').querySelector(`[data-square="${square}"]`).focus();
  } });
  find('join').hidden = !id || url.searchParams.has('rated') || Boolean(seatToken(id));
  find('game-heading').textContent = state?.rated || url.searchParams.has('rated') ? 'Rated game' : 'Play a friend';
  if (state?.control) find('play-format').textContent = state.control;
  find('draw').hidden = !state?.active;
  find('resign').hidden = !state?.active;
  find('draw').textContent = state?.offer === state?.color && state?.offer ? 'Draw offered' :
    state?.offer ? 'Accept draw' : 'Offer draw';
  find('draw').disabled = Boolean(state?.offer && state.offer === state.color);
  find('invite-label').hidden = Boolean(state?.active || state?.result || state?.color !== 'w');
  find('invite').value = url.href;
  const review = find('review');
  review.hidden = !state?.result;
  if (state?.result) review.href = './index.html?review=' + encodeURIComponent(id);
  find('game-status').textContent = state?.result ?
    `${state.result.winner ? human(state.result.winner) + ' wins' : 'Draw'} · ${state.result.reason}` :
    state?.active ? `You play ${human(state.color)} · ${human(board.turn())} to move` :
    state ? 'Waiting for your friend. Share the invite link.' : url.searchParams.has('rated') ? 'Sign in on the play page if your session expired.' : id ? 'Join the game to play.' : 'Create a game and share the invite link.';
  const moves = state?.moves ?? [];
  find('live-moves').replaceChildren(...Array.from({ length: Math.ceil(moves.length / 2) }, (_, index) => {
    const entry = document.createElement('li');
    for (const value of [index + 1, moves[index * 2], moves[index * 2 + 1] ?? '']) {
      const cell = document.createElement('span');
      cell.textContent = value;
      entry.append(cell);
    }
    return entry;
  }));
  tick();
}

function tick() {
  const turn = state?.fen.split(' ')[1];
  for (const [color, field] of [['w', 'white-clock'], ['b', 'black-clock']]) {
    const elapsed = state?.active && color === turn ? performance.now() - receivedAt : 0;
    const ms = Math.max(0, (state?.remaining[color] ?? 600000) - elapsed);
    const seconds = Math.ceil(ms / 1000);
    const clock = find(field);
    clock.parentElement.classList.toggle('active', Boolean(state?.active && color === turn));
    clock.parentElement.classList.toggle('low-time', Boolean(state?.active && ms < 10000));
    clock.textContent = ms < 20000 && state?.active ? (Math.ceil(ms / 100) / 10).toFixed(1) :
      Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
}

async function update(action, body) {
  if (pending) return;
  pending = true;
  try {
    const next = await gameRequest(id, action, body);
    const changed = !state || next.ply !== state.ply || next.active !== state.active ||
      next.offer !== state.offer || Boolean(next.result) !== Boolean(state.result);
    if (!id) {
      find('rated-lobby').hidden = true;
      find('open-account').hidden = true;
      id = next.id;
      url.searchParams.set('game', id);
      history.replaceState(null, '', url);
    }
    state = next;
    receivedAt = performance.now();
    find('game-error').textContent = '';
    return changed || body !== undefined;
  } catch (error) {
    find(id ? 'game-error' : 'invite-error').textContent = error.message;
    return true;
  } finally {
    pending = false;
  }
}

async function refresh(action, body) {
  if (await update(action, body)) render();
  if (state?.result) location.replace(find('review').href);
}

function play(move) {
  selected = null;
  find('promotion').hidden = true;
  void refresh('move', { ply: state.ply, move: { from: move.from, to: move.to, promotion: move.promotion } });
}
find('create').onclick = () => refresh(undefined, {});
find('join').onclick = () => refresh('join', {});
find('draw').onclick = () => refresh('draw', {});
find('resign').onclick = () => {
  if (confirm('Resign this game?')) void refresh('resign', {});
};
render();
const canResume = () => id && (url.searchParams.has('rated') || seatToken(id));
if (canResume()) void refresh();
if (!id) {
  const opening = new Chess();
  opening.loadPgn('1. e4 e5 2. Nf3 Nc6 3. Bb5');
  renderBoard(find('feature-board'), { board: opening, legal: [], flipped: false, decorative: true });
  setupLobby();
}
setInterval(() => { if (canResume() && !state?.result) void refresh(); }, 850);
setInterval(tick, 200);
