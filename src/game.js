import { Chess } from 'chess.js';

function node(board, parent = null, move = null) {
  return { fen: board.fen(), parent, move, children: [] };
}

export function loadGame(pgn = '') {
  const parsed = new Chess();
  if (pgn.trim()) parsed.loadPgn(pgn);
  const moves = parsed.history({ verbose: true });
  const board = new Chess(moves[0]?.before ?? parsed.fen());
  const root = node(board);
  const mainline = [];
  let current = root;
  for (const move of moves) {
    current = addMove(current, move);
    mainline.push(current);
  }
  return { root, mainline };
}

export function uci(move) {
  return move.from + move.to + (move.promotion ?? '');
}

export function addMove(parent, move) {
  const board = new Chess(parent.fen);
  const played = board.move(move);
  const existing = parent.children.find(child => uci(child.move) === uci(played));
  if (existing) return existing;
  const child = node(board, parent, played);
  parent.children.push(child);
  return child;
}

export function pathTo(position) {
  const path = [];
  for (let current = position; current.parent; current = current.parent) path.push(current);
  return path.reverse();
}

export function positionCommand(position) {
  const path = pathTo(position);
  const root = path[0]?.parent ?? position;
  const moves = path.map(entry => uci(entry.move));
  return `position fen ${root.fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`;
}

export function parseLine(message, fen) {
  if (!message.startsWith('info ') || /\b(?:string|lowerbound|upperbound)\b/.test(message)) return null;
  const pv = /\spv (.+)$/.exec(message)?.[1];
  const fields = message.split(' pv ')[0];
  const depth = /\sdepth (\d+)\b/.exec(fields)?.[1];
  const rank = /\smultipv (\d+)\b/.exec(fields)?.[1] ?? '1';
  const scoreField = /\sscore (cp|mate) (-?\d+)\b/.exec(fields);
  if (!pv || !depth || !scoreField) return null;
  const [, type, score] = scoreField;
  const board = new Chess(fen);
  const moves = [];
  try {
    for (const token of pv.trim().split(/\s+/)) moves.push(board.move(token));
  } catch {
    return null;
  }
  return { depth: Number(depth), rank: Number(rank), type, score: Number(score), moves };
}
