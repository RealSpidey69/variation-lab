import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { lessons, positionKey, recordAttempt, studyPlan } from '../src/training.js';

const day = 86400000;
const king = { ...lessons['King safety'].drill, topic: 'King safety' };
const captures = { ...lessons['Capture threats'].drill, topic: 'Capture threats' };

test('study plan accepts old reviews and filters new reviews by rated pool', () => {
  const data = {
    reviews: {
      legacy: [king, king],
      rapid: { positions: [king], control: 'Rapid · 10+5', time: 1000 },
      blitz: { positions: [captures], control: 'Blitz · 3+2', time: 2000 },
    },
    saved: [king],
    progress: {},
  };
  const plan = studyPlan(data);
  assert.equal(plan.focus, 'King safety');
  assert.equal(plan.counts['King safety'], 2);
  assert.equal(plan.drills.filter(item => item.topic === 'King safety').length, 1);
  const blitz = studyPlan(data, 'Blitz · 3+2');
  assert.equal(blitz.focus, 'Capture threats');
  assert.equal(blitz.games, 1);
});

test('practice advances due dates on success and resets after a miss', () => {
  const now = 50000;
  const first = recordAttempt(undefined, true, now);
  const second = recordAttempt(first, true, now + day);
  const missed = recordAttempt(second, false, now + day * 4);
  assert.equal(first.due, now + day);
  assert.equal(second.due, now + day * 4);
  assert.deepEqual(missed, { streak: 0, attempts: 3, correct: 2, due: now + day * 4 + 600000 });
  const data = { reviews: {}, saved: [king], progress: { [positionKey(king)]: first } };
  const plan = studyPlan(data, '', now);
  assert.equal(plan.drills.some(item => item.topic === king.topic), false);
  assert.deepEqual(plan.totals, { attempts: 1, correct: 1 });
  assert.equal(studyPlan(data, '', first.due).drills.some(item => item.topic === king.topic), true);
});

test('all lesson moves are legal and illustrate their theme', () => {
  const [kingMove, capture, forcing] = Object.values(lessons).map(({ drill }) => {
    const board = new Chess(drill.fen);
    return board.move(drill.best[0]);
  });
  assert.equal(kingMove.san, 'Rxe3');
  assert.equal(capture.captured, 'q');
  assert.equal(forcing.san, 'Re8#');
});
