import { lessons, savePosition, saveReview, studyPlan, submitAttempt, trainingData } from './training.js';
import { Chess } from 'chess.js';
import { button } from './board.js';
import { addMove, parseLine, positionCommand, uci } from './game.js';

export function createEngine() {
  return new Worker(new URL(import.meta.env.BASE_URL + 'engine/stockfish-18-lite-single.js', document.baseURI));
}

function reviewEngine(engine = createEngine(), signal) {
  let receive;
  let reject;
  engine.onmessage = ({ data }) => receive?.(data);
  engine.onerror = () => reject?.(new Error('Stockfish could not load.'));
  const abort = () => reject?.(new Error('Engine analysis is paused during your rated game.'));
  signal?.addEventListener('abort', abort, { once: true });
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
      if (signal?.aborted) abort();
      else commands.forEach(command => engine.postMessage(command));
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
  return { ready, search, close() {
    signal?.removeEventListener('abort', abort);
    engine.terminate();
  } };
}

export async function reviewGame(game, color, progress, createWorker = createEngine, onEvaluation = () => {}, signal) {
  const positions = game.mainline.filter(entry => entry.move.color === color);
  const findings = [];
  if (!positions.length) return findings;
  const engine = reviewEngine(createWorker(), signal);
  try {
    await engine.ready();
    for (const [index, entry] of positions.entries()) {
      progress(index + 1, positions.length);
      const position = entry.parent;
      const best = await engine.search(position);
      onEvaluation(best, position);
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

export function recordReview(id, findings, control) {
  const positions = findings.map(({ position, best, topic }) => practiceRecord(position, best, topic));
  saveReview(id, positions, control);
}

function practiceRecord(position, best, topic) {
  return { fen: position.fen, best: best.moves.slice(0, 2).map(uci), topic };
}

export function showFindings(container, findings, go, analyze, requestAnalysis) {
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
      let engine;
      let request;
      try {
        request = await requestAnalysis();
        engine = reviewEngine(undefined, request.signal);
        await engine.ready();
        const line = await engine.search(position, move);
        alternative.textContent = describe(line) + ' ';
        alternative.append(button('Play candidate line', () => open(line)));
      } catch (error) {
        alternative.textContent = error.message;
      } finally {
        engine?.close();
        request?.finish();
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
      savePosition(practiceRecord(position, best, topic));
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
    const matched = correct && (!record.best[1] || reply?.value === record.best[1]);
    feedback.textContent = matched ? 'You found the line. ' + san :
      (record.lesson ? 'The lesson move is ' : 'Stockfish preferred ') + san + '. Other moves may also be playable.';
    first.select.disabled = true;
    if (reply) reply.disabled = true;
    check.disabled = true;
    reveal(matched);
  });
  check.disabled = true;
  first.select.onchange = () => {
    const next = new Chess(record.fen);
    replySlot.replaceChildren();
    feedback.textContent = '';
    reply = null;
    check.disabled = true;
    if (!first.select.value) return;
    if (!record.best[1]) {
      check.disabled = false;
      return;
    }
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
  const data = trainingData();
  const plan = studyPlan(data, container.filter);
  container.hidden = false;
  const heading = document.createElement('h2');
  heading.textContent = 'Your study plan';
  const filter = document.createElement('select');
  filter.setAttribute('aria-label', 'Use reviewed games from');
  for (const [label, value] of [['All reviewed games', ''], ['Rapid · 10+5', 'Rapid · 10+5'], ['Blitz · 3+2', 'Blitz · 3+2']]) {
    filter.add(new Option(label, value));
  }
  filter.value = container.filter ?? '';
  filter.onchange = () => {
    container.filter = filter.value;
    showPractice(container);
    container.querySelector('select').focus();
  };
  const focus = document.createElement('p');
  const { title, guide, habit } = lessons[plan.focus];
  const count = plan.counts[plan.focus];
  focus.textContent = count ? `${plan.focus} appeared in ${count} of your last ${plan.games} reviewed ${plan.games === 1 ? 'game' : 'games'}.` :
    'Play and review a game to personalize your study plan.';
  const trend = document.createElement('p');
  trend.className = 'muted';
  trend.hidden = plan.earlier.games < 4;
  trend.textContent = `In the previous ${plan.earlier.games} reviewed games, this theme appeared in ${plan.earlier.count}.`;
  const lesson = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = title;
  const explanation = document.createElement('p');
  explanation.textContent = guide;
  const goal = document.createElement('p');
  goal.textContent = habit;
  lesson.append(summary, explanation, goal);
  const progress = document.createElement('p');
  progress.className = 'muted';
  function updateProgress(current) {
    const { attempts, correct } = current.totals;
    progress.textContent = `${current.drills.length} ready to practice · ${correct} of ${attempts} attempts matched the answer`;
  }
  updateProgress(plan);
  const practice = document.createElement('div');
  const controls = document.createElement('div');
  controls.className = 'controls';
  const next = button('Practice next position', () => {
    const current = studyPlan(trainingData(), container.filter);
    if (current.drills.length) open(current.drills[0]);
  });
  next.disabled = !plan.drills.length;
  function open(record) {
    openPosition(record.fen);
    const title = document.createElement('p');
    title.textContent = (record.lesson ? 'Lesson position' : 'From your games') + ' · ' + record.topic;
    practice.replaceChildren(title);
    replay(practice, record, correct => {
      submitAttempt(record, correct);
      const current = studyPlan(trainingData(), container.filter);
      updateProgress(current);
      next.disabled = !current.drills.length;
    });
    practice.querySelector('select').focus();
  }
  controls.append(next);
  for (const [topic, lesson] of Object.entries(lessons)) {
    controls.append(button(lesson.title, () => open({ ...lesson.drill, topic, lesson: true })));
  }
  const saved = document.createElement('details');
  const savedTitle = document.createElement('summary');
  savedTitle.textContent = `Saved positions (${data.saved.length})`;
  saved.append(savedTitle);
  for (const [index, record] of data.saved.entries()) {
    saved.append(button(`${record.topic} · ${index + 1}`, () => open(record)));
  }
  container.replaceChildren(heading, filter, focus, trend, lesson, progress, controls, saved, practice);
}
