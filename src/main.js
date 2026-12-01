import { Chess } from 'chess.js';
import { addMove, loadGame, parseLine, pathTo, positionCommand } from './game.js';
import './style.css';

const sample = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3';
const pieces = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const find = id => document.getElementById(id);
let game = loadGame(sample);
let current = game.root;
let flipped = false;
let selected = null;
let worker = null;
let rows = new Map();

function button(label, action) {
  const element = document.createElement('button');
  element.textContent = label;
  element.onclick = action;
  return element;
}

function render() {
  const board = new Chess(current.fen);
  const legal = board.moves({ verbose: true });
  const grid = board.board();
  const order = Array.from({ length: 64 }, (_, index) => flipped ? 63 - index : index);
  const targets = new Set(legal.filter(move => move.from === selected).map(move => move.to));
  const squares = order.map((index, displayIndex) => {
    const file = index % 8;
    const rank = Math.floor(index / 8);
    const square = 'abcdefgh'[file] + (8 - rank);
    const piece = grid[rank][file];
    const cell = button(piece ? pieces[piece.type] : '', () => {
      const options = legal.filter(move => move.from === selected && move.to === square);
      if (options.length === 1) {
        go(addMove(current, options[0]));
        return;
      }
      selected = piece?.color === board.turn() ? square : null;
      render();
      find('board').querySelector(`[data-square="${square}"]`).focus();
    });
    cell.dataset.square = square;
    cell.className = `square ${(rank + file) % 2 ? 'dark' : 'light'} ${piece?.color === 'w' ? 'white-piece' : 'black-piece'}`;
    cell.classList.toggle('selected', selected === square);
    cell.classList.toggle('target', targets.has(square));
    cell.classList.toggle('last', current.move?.from === square || current.move?.to === square);
    cell.setAttribute('aria-label', piece ? `${square}, ${piece.color === 'w' ? 'white' : 'black'} ${names[piece.type]}` : square);
    const coordinate = document.createElement('small');
    coordinate.textContent = (displayIndex % 8 === 0 ? square[1] : '') + (displayIndex >= 56 ? square[0] : '');
    cell.append(coordinate);
    return cell;
  });
  find('board').replaceChildren(...squares);
  const moves = selected ? legal.filter(move => move.from === selected) : legal;
  find('move-count').textContent = String(moves.length);
  find('legal-moves').replaceChildren(...moves.map(move => button(move.san, () => go(addMove(current, move)))));
  const ordered = [...game.mainline];
  const branch = pathTo(current).filter(entry => !game.mainline.includes(entry));
  const moveButton = entry => {
    const number = entry.move.before.split(' ')[5];
    const prefix = entry.move.color === 'w' ? '.' : '…';
    const element = button(`${number}${prefix} ${entry.move.san}`, () => go(entry));
    if (entry === current) element.setAttribute('aria-current', 'step');
    return element;
  };
  const moveList = find('game-moves');
  moveList.replaceChildren(...ordered.map(moveButton));
  if (ordered.length === 0) moveList.textContent = 'Play a move on the board to start exploring.';
  if (branch.length) {
    const variation = document.createElement('div');
    variation.className = 'variation';
    variation.append('Current branch', ...branch.map(moveButton));
    moveList.append(variation);
  }
  find('start').disabled = !current.parent;
  find('back').disabled = !current.parent;
  find('next').disabled = !current.children.length;
  find('analyze').disabled = !legal.length;
  find('position').textContent = board.isCheckmate() ? 'Checkmate' : !legal.length ? 'Stalemate' :
    `${board.turn() === 'w' ? 'White' : 'Black'} to move${board.isCheck() ? ' · Check' : ''}`;
}

function go(position) {
  worker?.terminate();
  worker = null;
  current = position;
  selected = null;
  rows = new Map();
  find('lines').replaceChildren();
  find('analyze').textContent = 'Analyze position';
  find('engine-status').textContent = 'Choose a position and run analysis.';
  render();
}

function renderLines() {
  const entries = [...rows.values()].sort((a, b) => a.rank - b.rank);
  find('lines').replaceChildren(...entries.map(line => {
    const root = current;
    const turn = new Chess(root.fen).turn();
    const score = (turn === 'w' ? 1 : -1) * line.score;
    const label = line.type === 'mate' ? `${score < 0 ? '−' : '+'}M${Math.abs(score)}` : `${score >= 0 ? '+' : ''}${(score / 100).toFixed(2)}`;
    const row = document.createElement('div');
    row.className = 'line';
    const value = document.createElement('strong');
    value.textContent = label;
    value.title = 'Evaluation from White’s perspective';
    row.append(value, button(line.moves.map(move => move.san).join(' '), () => {
      let entry = root;
      let first;
      for (const move of line.moves) {
        entry = addMove(entry, move);
        first ??= entry;
      }
      if (first) go(first);
    }));
    return row;
  }));
}

find('analyze').onclick = () => {
  const status = find('engine-status');
  if (worker) {
    worker.terminate();
    worker = null;
    status.textContent = 'Analysis stopped';
    find('analyze').textContent = 'Analyze position';
    return;
  }
  const depth = Number(find('depth').value);
  const engine = new Worker(new URL(import.meta.env.BASE_URL + 'engine/stockfish-18-lite-single.js', document.baseURI));
  worker = engine;
  rows = new Map();
  renderLines();
  status.textContent = 'Loading engine…';
  find('analyze').textContent = 'Stop';
  engine.onerror = () => {
    if (worker !== engine) return;
    engine.terminate();
    worker = null;
    find('analyze').textContent = 'Analyze position';
    status.textContent = 'Engine failed to load. Try running analysis again.';
  };
  engine.onmessage = ({ data }) => {
    if (worker !== engine || typeof data !== 'string') return;
    if (data === 'uciok') {
      engine.postMessage('setoption name MultiPV value 3');
      engine.postMessage('isready');
    } else if (data === 'readyok') {
      engine.postMessage(positionCommand(current));
      engine.postMessage(`go depth ${depth}`);
      status.textContent = 'Analyzing · positive scores favor White';
    } else if (data.startsWith('bestmove')) {
      status.textContent = `Search complete · depth ${depth} · positive scores favor White`;
      engine.terminate();
      worker = null;
      find('analyze').textContent = 'Analyze position';
    } else {
      const line = parseLine(data, current.fen);
      if (line) {
        rows.set(line.rank, line);
        renderLines();
      }
    }
  };
  engine.postMessage('uci');
};

find('start').onclick = () => go(game.root);
find('back').onclick = () => { if (current.parent) go(current.parent); };
find('next').onclick = () => { if (current.children.length) go(current.children[0]); };
find('flip').onclick = () => { flipped = !flipped; render(); };
find('sample').onclick = () => { game = loadGame(sample); go(game.root); };
find('import-open').onclick = () => find('import-dialog').showModal();
find('cancel').onclick = () => find('import-dialog').close();
find('import-form').onsubmit = event => {
  event.preventDefault();
  const error = find('import-error');
  try {
    const pgn = find('pgn').value.trim();
    if (!pgn) throw new Error('Empty PGN');
    game = loadGame(pgn);
    go(game.root);
    error.textContent = '';
    find('import-dialog').close();
  } catch {
    error.textContent = 'Could not read the game. Check the PGN and try again.';
  }
};
render();
