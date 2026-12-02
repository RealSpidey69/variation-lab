import { createEngine, recordReview, reviewGame, showFindings, showPractice } from './review.js';
import { gameRequest } from './match-api.js';
import { button, renderBoard } from './board.js';
import { Chess } from 'chess.js';
import { addMove, loadGame, parseLine, pathTo, positionCommand, uci } from './game.js';
import './style.css';

const sample = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3';
const find = id => document.getElementById(id);
let game = loadGame(sample);
let current = game.root;
let flipped = false;
let selected = null;
const preferredContinuations = new WeakMap();
let worker = null;
let rows = new Map();
let comparison = null;
let lc0Lines = [];
let stockfishComplete = false;
let lc0Available = false;
const engineApi = import.meta.env.BASE_URL + 'api/engines';

async function loadEngineStatus() {
  try {
    const response = await fetch(engineApi);
    if (!response.ok) return;
    lc0Available = Boolean((await response.json()).lc0);
    find('lc0-toggle').hidden = !lc0Available;
  } catch {
    // The standalone study board also works on static hosting.
  }
}

function render() {
  const board = new Chess(current.fen);
  const legal = board.moves({ verbose: true });
  const element = find('board');
  renderBoard(element, { board, legal, flipped, selected, last: current.move, onSquare(square, piece) {
    const options = legal.filter(move => move.from === selected && move.to === square);
    if (options.length === 1) {
      go(addMove(current, options[0]));
      return;
    }
    selected = piece?.color === board.turn() ? square : null;
    render();
    element.querySelector(`[data-square="${square}"]`).focus();
  } });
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
  comparison?.abort();
  comparison = null;
  resetComparison();
  current = position;
  selected = null;
  rows = new Map();
  find('lines').replaceChildren();
  find('analyze').textContent = 'Analyze position';
  find('engine-status').textContent = 'Choose a position and run analysis.';
  render();
}

function renderLines(entries = [...rows.values()].sort((a, b) => a.rank - b.rank), target = find('lines')) {
  target.replaceChildren(...entries.map(line => {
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
        const next = addMove(entry, move);
        preferredContinuations.set(entry, next);
        entry = next;
        first ??= entry;
      }
      if (first) go(first);
    }));
    return row;
  }));
}

function updateAgreement() {
  const text = find('engine-agreement');
  const stockfish = rows.get(1)?.moves[0];
  const lc0 = lc0Lines.find(line => line.rank === 1)?.moves[0];
  text.hidden = !(stockfishComplete && stockfish && lc0);
  if (text.hidden) return;
  text.textContent = uci(stockfish) === uci(lc0)
    ? `Both engines prefer ${stockfish.san}. Their replies may differ.`
    : `Different first moves · Stockfish prefers ${stockfish.san}, Lc0 prefers ${lc0.san}.`;
}

function resetComparison() {
  lc0Lines = [];
  stockfishComplete = false;
  find('lc0-column').hidden = true;
  find('engine-grid').classList.remove('comparing');
  find('lc0-lines').replaceChildren();
  updateAgreement();
}

function updateAnalyzeButton() {
  find('analyze').textContent = worker || comparison ? 'Stop' : 'Analyze position';
}

async function compareWithLc0(position) {
  const controller = new AbortController();
  comparison = controller;
  const path = pathTo(position);
  const root = path[0]?.parent ?? position;
  const status = find('lc0-status');
  find('lc0-column').hidden = false;
  find('engine-grid').classList.add('comparing');
  find('lc0-name').textContent = 'Lc0';
  status.textContent = 'Analyzing with Lc0…';
  try {
    const response = await fetch(engineApi + '/lc0', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: root.fen, moves: path.map(entry => uci(entry.move)) }),
      signal: controller.signal,
    });
    const result = await response.json();
    if (comparison !== controller) return;
    if (!response.ok) throw new Error(result.error);
    lc0Lines = result.lines;
    find('lc0-name').textContent = result.name;
    status.textContent = `${result.budget.toLocaleString()}-node budget · positive scores favor White`;
    renderLines(lc0Lines, find('lc0-lines'));
    updateAgreement();
  } catch (error) {
    if (comparison === controller) status.textContent = error.message;
  } finally {
    if (comparison === controller) {
      comparison = null;
      updateAnalyzeButton();
    }
  }
}

find('analyze').onclick = () => {
  const status = find('engine-status');
  if (worker || comparison) {
    if (worker) {
      worker.terminate();
      worker = null;
      status.textContent = 'Stockfish stopped.';
    }
    if (comparison) {
      comparison.abort();
      comparison = null;
      find('lc0-status').textContent = 'Lc0 stopped.';
    }
    updateAnalyzeButton();
    return;
  }
  resetComparison();
  if (lc0Available && find('include-lc0').checked) void compareWithLc0(current);
  const depth = Number(find('depth').value);
  const engine = createEngine();
  worker = engine;
  rows = new Map();
  renderLines();
  status.textContent = 'Loading engine…';
  find('analyze').textContent = 'Stop';
  engine.onerror = () => {
    if (worker !== engine) return;
    engine.terminate();
    worker = null;
    updateAnalyzeButton();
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
      stockfishComplete = true;
      updateAgreement();
      updateAnalyzeButton();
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
find('next').onclick = () => {
  const next = preferredContinuations.get(current) ?? current.children[0];
  if (next) go(next);
};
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
void loadEngineStatus();

function openPractice(fen) {
  game = loadGame(`[SetUp "1"]
[FEN "${fen}"]

*`);
  flipped = game.root.fen.split(' ')[1] === 'b';
  go(game.root);
}
showPractice(find('practice'), openPractice);

const reviewId = new URL(location.href).searchParams.get('review');
if (reviewId) void openReview(reviewId);

async function openReview(id) {
  const panel = find('review-panel');
  const status = find('review-status');
  panel.hidden = false;
  status.textContent = 'Loading your game…';
  try {
    const match = await gameRequest(id);
    if (!match.result) {
      status.textContent = 'Review is available after the game ends.';
      return;
    }
    const finished = loadGame(match.pgn);
    game = finished;
    flipped = match.color === 'b';
    go(finished.mainline.at(-1) ?? finished.root);
    document.querySelector('h1').textContent = 'Game review';
    const result = match.result.winner ? (match.result.winner === 'w' ? 'White wins' : 'Black wins') : 'Draw';
    const ratingChange = match.rating ? match.rating.after - match.rating.before : 0;
    const rating = match.rating ? ` · ${match.control} · Rating ${match.rating.after} (${ratingChange > 0 ? '+' : ''}${ratingChange})` : '';
    document.querySelector('.intro p').textContent = `${result} · ${match.result.reason}${rating}`;
    const findings = await reviewGame(finished, match.color, (checked, total) => {
      status.textContent = `Reviewing your decisions · ${checked} of ${total}`;
    });
    status.textContent = findings.length ? 'Stockfish found decisions worth revisiting. Scores are from your side’s perspective.' :
      'No major evaluation drops were found at this search depth.';
    recordReview(id, findings, match.rated ? match.control : '');
    showPractice(find('practice'));
    showFindings(find('findings'), findings, position => {
      game = finished;
      go(position);
    }, position => {
      game = finished;
      go(position);
      find('analyze').click();
      find('analyze').focus();
    });
  } catch (error) {
    status.textContent = error.message;
  }
}
