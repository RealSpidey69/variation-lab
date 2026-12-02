import { createEngine, recordReview, reviewGame, showFindings, showPractice } from './review.js';
import { showChart } from './charts.js';
import { gameRequest, playRequest } from './match-api.js';
import { button, renderBoard } from './board.js';
import { Chess } from 'chess.js';
import { addMove, loadGame, parseLine, pathTo, positionCommand, uci } from './game.js';
import './style.css';

const sample = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3';
const find = id => document.getElementById(id);
let game = loadGame(sample);
const openingPreview = new URLSearchParams(location.search).get('position') === 'opening';
let current = openingPreview ? game.mainline[4] : game.root;
let flipped = false;
let selected = null;
const preferredContinuations = new WeakMap();
let worker = null;
let rows = new Map();
let comparison = null;
let lc0Lines = [];
let stockfishComplete = false;
let lc0Available = false;
let fairPlayActive = false;
const reviewRequests = new Set();

async function refreshFairPlay() {
  try {
    const { active } = await playRequest('fair-play');
    if (active !== fairPlayActive) {
      fairPlayActive = active;
      if (active) {
        if (worker || comparison) stopAnalysis();
        for (const request of reviewRequests) request.abort();
      }
      find('engine-status').textContent = active ? 'Engine analysis is paused during your rated game.' : 'Choose a position and run analysis.';
      render();
    }
  } catch {
    // Static study mode can run without the game API.
  }
  return !fairPlayActive;
}

async function requestAnalysis() {
  if (!await refreshFairPlay()) throw new Error('Engine analysis is paused during your rated game.');
  const controller = new AbortController();
  reviewRequests.add(controller);
  return { signal: controller.signal, finish: () => reviewRequests.delete(controller) };
}

function updateMeter(line) {
  const meter = find('evaluation-fill');
  const output = find('evaluation-score');
  const raw = line ? (current.fen.split(' ')[1] === 'w' ? 1 : -1) * line.score : 0;
  const ratio = line?.type === 'mate' ? Math.sign(raw) : Math.tanh(raw / 350);
  const height = 50 + 48 * ratio;
  meter.setAttribute('y', String(100 - height));
  meter.setAttribute('height', String(height));
  output.value = line ? (raw >= 0 ? '+' : '−') + (line.type === 'mate' ? 'M' + Math.abs(raw) : (Math.abs(raw) / 100).toFixed(1)) : '–';
}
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
  find('analyze').disabled = !legal.length || fairPlayActive;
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
  updateMeter();
  pointToMove();
  selected = null;
  rows = new Map();
  find('lines').replaceChildren();
  find('analyze').textContent = 'Analyze position';
  find('engine-status').textContent = fairPlayActive ? 'Engine analysis is paused during your rated game.' : 'Choose a position and run analysis.';
  render();
}

function pointToMove(move) {
  const overlay = find('engine-arrow');
  overlay.hidden = !move;
  if (!move) return;
  const line = overlay.querySelector('line');
  for (const [index, square] of [move.from, move.to].entries()) {
    const file = square.charCodeAt(0) - 97;
    const rank = 8 - Number(square[1]);
    line.setAttribute('x' + (index + 1), String((flipped ? 7 - file : file) + 0.5));
    line.setAttribute('y' + (index + 1), String((flipped ? 7 - rank : rank) + 0.5));
  }
}

function renderLines(entries = [...rows.values()].sort((a, b) => a.rank - b.rank), target = find('lines')) {
  if (target === find('lines')) updateMeter(entries[0]);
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
    const lineButton = button(line.moves.map(move => move.san).join(' '), () => {
      let entry = root;
      let first;
      for (const move of line.moves) {
        const next = addMove(entry, move);
        preferredContinuations.set(entry, next);
        entry = next;
        first ??= entry;
      }
      if (first) go(first);
    });
    lineButton.onpointerenter = lineButton.onfocus = () => pointToMove(line.moves[0]);
    lineButton.onpointerleave = lineButton.onblur = () => pointToMove();
    row.append(value, lineButton);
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

function stopAnalysis() {
  if (worker) {
    worker.terminate();
    worker = null;
    find('engine-status').textContent = 'Stockfish stopped.';
  }
  if (comparison) {
    comparison.abort();
    comparison = null;
    find('lc0-status').textContent = 'Lc0 stopped.';
  }
  updateAnalyzeButton();
}

find('analyze').onclick = async () => {
  if (worker || comparison) {
    stopAnalysis();
    return;
  }
  const position = current;
  if (!await refreshFairPlay() || current !== position || worker || comparison) return;
  const status = find('engine-status');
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
find('flip').onclick = () => { flipped = !flipped; pointToMove(); render(); };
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
void refreshFairPlay();
setInterval(() => { if (worker || comparison || reviewRequests.size || fairPlayActive) void refreshFairPlay(); }, 2500);
window.addEventListener('focus', () => { void refreshFairPlay(); });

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
  let request;
  try {
    const match = await gameRequest(id);
    if (!match.result || !await refreshFairPlay()) {
      status.textContent = fairPlayActive ? 'Finish your active rated game before opening this review.' : 'Review is available after the game ends.';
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
    request = await requestAnalysis();
    const evaluations = [];
    const findings = await reviewGame(finished, match.color, (checked, total) => {
      status.textContent = `Reviewing your decisions · ${checked} of ${total}`;
    }, undefined, line => {
      const score = line.type === 'mate' ? Math.sign(line.score) * 800 : Math.max(-800, Math.min(800, line.score));
      evaluations.push((match.color === 'w' ? 1 : -1) * score);
    }, request.signal);
    if (evaluations.length > 1) {
      const chart = find('review-chart');
      chart.hidden = false;
      showChart(find('review-graph'), evaluations, 'Stockfish evaluation before your moves, from White’s perspective', -800, 800);
    }
    if (match.rated) {
      const form = find('report-form');
      form.hidden = false;
      const status = find('report-status');
      const submit = form.querySelector('button');
      submit.disabled = match.reported;
      if (match.reported) status.textContent = 'Report submitted.';
      form.onsubmit = async event => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await gameRequest(id, 'report', { reason: new FormData(form).get('reason') });
          status.textContent = 'Report submitted.';
        } catch (error) {
          submit.disabled = false;
          status.textContent = error.message;
        }
      };
    }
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
    }, requestAnalysis);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    request?.finish();
  }
}
