import { readFileSync } from 'node:fs';

const state = JSON.parse(readFileSync(process.env.GAMES_FILE ?? 'data/games.json', 'utf8'));
const games = Array.isArray(state) ? state : state.games;
const reports = games.flatMap(([, game]) => Object.entries(game.reports ?? {}).map(([color, report]) => ({
  game: game.id, reporter: game.players[color], ...report,
}))).sort((a, b) => b.time - a.time);
console.log(JSON.stringify(reports, null, 2));
