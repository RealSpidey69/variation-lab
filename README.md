# Variation Lab

An original chess analysis app. The first milestone runs locally in the browser with chess.js for move legality and Stockfish 18 Lite for engine analysis.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Use `npm run build` for a static build in `dist/` and `npm run preview` to serve that build locally. Run `npm test` for game model and engine output checks.

## Phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1. Analysis board | PGN mainline import, legal moves, navigable variations, and three Stockfish candidate lines per position | Implemented |
| 2. Coaching | Batch review of completed games, recurring tactical weaknesses, study material, and follow-up practice | Planned |
| 3. Engine comparison | Add Lc0 via a separate worker service and compare preferred lines with Stockfish | Planned |
| 4. Online play and rating | Accounts, matchmaking, server-authoritative moves and clocks, per-time-control ratings, and progress reports | Planned |

## How analysis works

Import a PGN or replay the sample. Click a move or use the board to explore another branch, then select **Analyze position**. Each engine line can be opened on the board. Every legal move can be played from the Legal moves panel, including underpromotions. Deeper branches are generated on demand. The engine evaluates three candidate moves at the selected depth. It receives the starting position and move history so repetition can be considered.

The MVP starts with a browser worker and keeps the game in memory during the session. For batch coaching and Lc0, add a queue and separate workers while keeping interactive analysis responsive. Store completed games, verified review findings, and training progress in PostgreSQL. Keep the baseline review engine and budget consistent when measuring change over time.

Stockfish is GPLv3. The build copies the license alongside the engine. Corresponding source and browser port information are available from the [Stockfish.js project](https://github.com/nmrugg/stockfish.js/tree/v18.0.0).
