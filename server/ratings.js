import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

export const controls = {
  rapid: { label: 'Rapid · 10+5', initial: 600000, increment: 5000 },
  blitz: { label: 'Blitz · 3+2', initial: 180000, increment: 2000 },
};

export const startingRating = 1200;
export const opposite = color => color === 'w' ? 'b' : 'w';
export const digest = value => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('hex');
const derive = promisify(scrypt);

export async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

export async function verifyPassword(password, saved) {
  const hash = await passwordHash(password, saved?.split(':')[0]);
  return Boolean(saved) && timingSafeEqual(Buffer.from(hash), Buffer.from(saved));
}

export function settleRatings(game, accounts, time) {
  if (!game.rated || game.rating) return;
  const white = accounts.get(game.players.w);
  const black = accounts.get(game.players.b);
  const beforeW = white.ratings[game.control] ?? startingRating;
  const beforeB = black.ratings[game.control] ?? startingRating;
  const expected = 1 / (1 + 10 ** ((beforeB - beforeW) / 400));
  const result = game.result.winner === 'w' ? 1 : game.result.winner === 'b' ? 0 : 0.5;
  const change = Math.round(32 * (result - expected));
  game.rating = {
    w: { before: beforeW, after: beforeW + change },
    b: { before: beforeB, after: beforeB - change },
  };
  for (const [color, account] of [['w', white], ['b', black]]) {
    account.ratings[game.control] = game.rating[color].after;
    account.active = null;
    account.history.push({
      id: game.id, control: game.control, time,
      result: game.result.winner === null ? 'draw' : game.result.winner === color ? 'win' : 'loss',
      ...game.rating[color],
    });
  }
}
