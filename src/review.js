import { Chess } from 'chess.js';
import { button } from './board.js';
import { addMove, parseLine, positionCommand, uci } from './game.js';

export function createEngine() {
  return new Worker(new URL(import.meta.env.BASE_URL + 'engine/stockfish-18-lite-single.js', document.baseURI));
}

function reviewEngine(engine = createEngine()) {
  let receive;
  let reject;
  engine.onmessage = ({ data }) => receive?.(data);
  engine.onerror = () => reject?.(new Error('Stockfish could not load.'));
  function run(commands, done, onLine = () => {}) {
    return new Promise((resolve, fail) => {
      const timer = setTimeout(() => fail(new Error('Stockfish took too long to respond.')), 30000);
      reject = error => { clearTimeout(timer); fail(error); };
      receive = message => {
        if (done(message)) {
          clearTimeout(timer);
          resolve();
        } else onLine(message);
      };
      commands.forEach(command => engine.postMessage(command));
    });
  }
  async function search(position, move = '') {
    let best;
    await run([positionCommand(position), 'go depth 12' + (move ? ' searchmoves ' + move : '')],
      message => message.startsWith('bestmove'), message => {
        best = parseLine(message, position.fen) ?? best;
      });
    if (!best) throw new Error('Stockfish returned no candidate line.');
    return best;
  }
  async function ready() {
    await run(['uci'], message => message === 'uciok');
    await run(['isready'], message => message === 'readyok');
  }
  return { ready, search, close: () => engine.terminate() };
}

export async function reviewGame(game, color, progress, createWorker = createEngine) {
  const positions = game.mainline.filter(entry => entry.move.color === color);
  const findings = [];
  if (!positions.length) return findings;
  const engine = reviewEngine(createWorker());
  try {
    await engine.ready();
    for (const [index, entry] of positions.entries()) {
      progress(index + 1, positions.length);
      const position = entry.parent;
      const best = await engine.search(position);
      if (uci(best.moves[0]) === uci(entry.move)) continue;
      const played = await engine.search(position, uci(entry.move));
      const loss = value(best) - value(played);
      if (loss >= 80) {
        const topic = played.type === 'mate' && played.score < 0 ? 'King safety' :
          played.moves[1]?.captured ? 'Capture threats' : 'Forcing replies';
        findings.push({ position, entry, best, played, loss, topic });
      }
    }
    return findings.sort((a, b) => b.loss - a.loss).slice(0, 3);
  } finally {
    engine.close();
  }
}

function value(line) {
  return line.type === 'mate' ? Math.sign(line.score) * (10000 - Math.abs(line.score)) : line.score;
}

const instructions = {
  'King safety': 'Study mate-in-one and mate-in-two puzzles from the defending side. Check every opposing check before committing to your move.',
  'Capture threats': 'Practice hanging-piece and defended-piece puzzles. After choosing a move, list the opponent’s captures and calculate recaptures.',
  'Forcing replies': 'Practice calculating checks, captures, and direct threats. Predict the strongest reply before revealing the solution.',
};
const storageKey = 'variation-lab-practice';

function savedPositions() {
  try { return JSON.parse(localStorage.getItem(storageKey)) ?? []; } catch { return []; }
}

export function recordReview(id, findings) {
  const reviews = readStorage('variation-lab-reviews', {});
  reviews[id] = findings.map(({ position, best, topic }) => practiceRecord(position, best, topic));
  localStorage.setItem('variation-lab-reviews', JSON.stringify(reviews));
}

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function practiceRecord(position, best, topic) {
  return { fen: position.fen, best: best.moves.slice(0, 2).map(uci), topic };
}

export function showFindings(container, findings, go, analyze) {
  container.replaceChildren();
  for (const finding of findings) {
    const { position, entry, best, played, topic } = finding;
    const item = document.createElement('article');
    item.className = 'review-item';
    const heading = document.createElement('h3');
    const number = position.fen.split(' ')[5];
    heading.textContent = `${number}${entry.move.color === 'w' ? '.' : '…'} ${entry.move.san} · ${topic}`;
    function open(line) {
      let end = position;
      let first;
      for (const move of line.moves) {
        end = addMove(end, move);
        first ??= end;
      }
      go(first ?? position);
    }
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Compare engine lines';
    const choices = document.createElement('p');
    choices.textContent = `Played: ${describe(played)}. Engine: ${describe(best)}.`;
    const comparison = moveSelect(new Chess(position.fen).moves({ verbose: true }), 'Another candidate');
    const alternative = document.createElement('p');
    const examine = button('Compare candidate', async () => {
      const move = comparison.select.value;
      if (!move) return;
      examine.disabled = true;
      comparison.select.disabled = true;
      alternative.textContent = 'Analyzing candidate…';
      const engine = reviewEngine();
      try {
        await engine.ready();
        const line = await engine.search(position, move);
        alternative.textContent = describe(line) + ' ';
        alternative.append(button('Play candidate line', () => open(line)));
      } catch (error) {
        alternative.textContent = error.message;
      } finally {
        engine.close();
        examine.disabled = false;
        comparison.select.disabled = false;
      }
    });
    details.append(summary, choices, button('Play original line', () => open(played)), button('Play engine line', () => open(best)), comparison.wrapper, examine, alternative);
    item.append(heading, details, button('Analyze this position', () => analyze(position)), button('Replay decision', () => {
      details.open = false;
      go(position);
      replay(item, practiceRecord(position, best, topic), () => { details.open = true; });
    }), button('Save for practice', () => {
      const saved = savedPositions();
      if (!saved.some(record => record.fen === position.fen)) {
        saved.unshift(practiceRecord(position, best, topic));
        localStorage.setItem(storageKey, JSON.stringify(saved));
      }
      showPractice(document.getElementById('practice'));
    }));
    container.append(item);
  }
}

function describe(line) {
  const score = line.type === 'mate' ? 'mate ' + line.score : (line.score / 100).toFixed(2);
  return line.moves.slice(0, 5).map(move => move.san).join(' ') + ' (' + score + ')';
}

function moveSelect(moves, label) {
  const wrapper = document.createElement('label');
  wrapper.className = 'review-select';
  wrapper.textContent = label + ' ';
  const select = document.createElement('select');
  select.add(new Option('Choose a move', ''));
  for (const move of moves) select.add(new Option(move.san, uci(move)));
  wrapper.append(select);
  return { wrapper, select };
}

function replay(container, record, reveal = () => {}) {
  container.querySelector('.replay')?.remove();
  const exercise = document.createElement('div');
  exercise.className = 'replay';
  const board = new Chess(record.fen);
  const first = moveSelect(board.moves({ verbose: true }), 'Your move');
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'status');
  const replySlot = document.createElement('div');
  let reply;
  const check = button('Reveal answer', () => {
    const correct = first.select.value === record.best[0];
    const answer = new Chess(record.fen);
    const san = record.best.map(move => answer.move(move).san).join(' ');
    feedback.textContent = correct && (!record.best[1] || reply?.value === record.best[1]) ?
      'You found the engine line. ' + san :
      'Stockfish preferred ' + san + '. Other moves may also be playable.';
    reveal();
  });
  check.disabled = true;
  first.select.onchange = () => {
    const next = new Chess(record.fen);
    replySlot.replaceChildren();
    feedback.textContent = '';
    reply = null;
    check.disabled = true;
    if (!first.select.value) return;
    next.move(first.select.value);
    const moves = next.moves({ verbose: true });
    if (!moves.length) {
      check.disabled = false;
      return;
    }
    const prediction = moveSelect(moves, 'Expected reply');
    reply = prediction.select;
    reply.onchange = () => { check.disabled = !reply.value; };
    replySlot.append(prediction.wrapper);
  };
  exercise.append(first.wrapper, replySlot, check, feedback);
  container.append(exercise);
}

export function showPractice(container, openPosition = container.openPosition) {
  container.openPosition = openPosition;
  const saved = savedPositions();
  const reviews = Object.values(readStorage('variation-lab-reviews', {}));
  const counts = new Map();
  for (const review of reviews) {
    for (const topic of new Set(review.map(record => record.topic))) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  const [topic, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  container.hidden = !saved.length && !topic;
  if (container.hidden) return;
  const heading = document.createElement('h2');
  heading.textContent = 'Practice';
  const focus = document.createElement('p');
  if (topic) focus.textContent = `${topic} came up in ${count} reviewed ${count === 1 ? 'game' : 'games'}. ${instructions[topic]}`;
  const fresh = reviews.flat().find(record => record.topic === topic && !saved.some(item => item.fen === record.fen));
  const entries = saved.map((record, index) => button(`Saved ${index + 1} · ${record.topic}`, () => {
    openPosition(record.fen);
    replay(container, record);
  }));
  container.replaceChildren(heading, focus, ...entries);
  if (fresh) container.append(button('Try another position on this theme', () => {
    openPosition(fresh.fen);
    replay(container, fresh);
  }));
}
