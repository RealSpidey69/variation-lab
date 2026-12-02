export const lessons = {
  'King safety': {
    title: 'Respond to checks',
    guide: 'When you’re in check, look for a safe capture of the attacker, then a block or a king move. Calculate the reply before choosing.',
    habit: 'Before each move in your next game, ask which checks it gives your opponent.',
    drill: { fen: '7k/6pp/8/8/8/4q3/4R1PP/6K1 w - - 0 1', best: ['e2e3'] },
  },
  'Capture threats': {
    title: 'Count attackers and defenders',
    guide: 'Identify the most valuable piece you can capture. Look for a recapture, then check whether one of the defenders is pinned or overloaded.',
    habit: 'Before your next capture, count attackers and defenders on the destination square.',
    drill: { fen: '6k1/5ppp/8/3q4/8/3R4/5PPP/6K1 w - - 0 1', best: ['d3d5'] },
  },
  'Forcing replies': {
    title: 'Calculate forcing moves',
    guide: 'Look at checks, captures, and threats. For each serious candidate, picture the opponent’s strongest reply before committing.',
    habit: 'Before playing a forcing move in your next game, name the reply you expect.',
    drill: { fen: '7k/6pp/8/8/8/8/6PP/4R1K1 w - - 0 1', best: ['e1e8'] },
  },
};

const day = 24 * 60 * 60 * 1000;
const intervals = [day, 3 * day, 7 * day, 14 * day];
const practiceKey = 'variation-lab-practice';
const reviewsKey = 'variation-lab-reviews';
const progressKey = 'variation-lab-training';
const positionsLimit = 250;

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

export function saveReview(id, positions, control = '', time = Date.now()) {
  const reviews = read(reviewsKey, {});
  const existing = reviews[id];
  reviews[id] = { positions, control, time: existing?.time ?? time };
  localStorage.setItem(reviewsKey, JSON.stringify(reviews));
}

export function trainingData() {
  return { reviews: read(reviewsKey, {}), saved: read(practiceKey, []), progress: read(progressKey, {}) };
}

export function positionKey(position) {
  return position.fen.split(' ').slice(0, 4).join(' ');
}

export function savePosition(position) {
  const { saved } = trainingData();
  if (saved.some(record => positionKey(record) === positionKey(position))) return;
  localStorage.setItem(practiceKey, JSON.stringify([position, ...saved].slice(0, positionsLimit)));
}

export function recordAttempt(previous, correct, now) {
  const streak = correct ? (previous?.streak ?? 0) + 1 : 0;
  return {
    streak,
    attempts: (previous?.attempts ?? 0) + 1,
    correct: (previous?.correct ?? 0) + Number(correct),
    due: now + (correct ? intervals[Math.min(streak, intervals.length) - 1] : 10 * 60 * 1000),
  };
}

export function submitAttempt(position, correct) {
  const { progress } = trainingData();
  const key = positionKey(position);
  progress[key] = recordAttempt(progress[key], correct, Date.now());
  localStorage.setItem(progressKey, JSON.stringify(progress));
}

export function studyPlan({ reviews, saved, progress }, filter = '', now = Date.now()) {
  const reviewed = Object.values(reviews)
    .map(review => Array.isArray(review) ? { positions: review, time: 0, control: '' } : review)
    .filter(review => !filter || review.control === filter)
    .sort((a, b) => b.time - a.time);
  const recent = reviewed.slice(0, 12);
  const previous = reviewed.slice(12, 24);
  const counts = Object.fromEntries(Object.keys(lessons).map(topic => [topic, 0]));
  for (const review of recent) {
    for (const topic of new Set(review.positions.map(record => record.topic))) {
      if (Object.hasOwn(counts, topic)) counts[topic]++;
    }
  }
  const focus = Object.keys(counts).reduce((best, topic) => counts[topic] > counts[best] ? topic : best, 'Forcing replies');
  const positions = new Map();
  const fromGames = recent.flatMap(review => review.positions);
  for (const record of [...fromGames, ...saved]) {
    if (Object.hasOwn(lessons, record.topic)) positions.set(positionKey(record), record);
  }
  for (const [topic, lesson] of Object.entries(lessons)) {
    const drill = { ...lesson.drill, topic, lesson: true };
    if (!positions.has(positionKey(drill))) positions.set(positionKey(drill), drill);
  }
  const entries = [...positions.values()].map(record => ({ ...record, progress: progress[positionKey(record)] }));
  const due = entries.filter(record => !record.progress || record.progress.due <= now);
  const drills = due.sort((a, b) => {
    const priority = Number(b.topic === focus) - Number(a.topic === focus);
    return priority || (a.progress?.due ?? now) - (b.progress?.due ?? now);
  });
  const totals = entries.reduce((total, record) => ({
    attempts: total.attempts + (record.progress?.attempts ?? 0),
    correct: total.correct + (record.progress?.correct ?? 0),
  }), { attempts: 0, correct: 0 });
  const earlierCount = previous.filter(review => review.positions.some(record => record.topic === focus)).length;
  return { games: recent.length, focus, counts, drills, totals, earlier: { count: earlierCount, games: previous.length } };
}
