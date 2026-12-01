# Variation Lab

An original chess analysis app. Play private invite games and review your decisions afterward. Chess.js validates moves on the server, and Stockfish 18 Lite analyzes games in the browser.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite, select **Play a friend**, and create an invite. To test both seats on one computer, open the invite in a separate browser profile or private window. For someone on a different network, both players need a shared URL for the same running Node instance. A localhost URL works only on the computer running it.

Use `npm run build` to build the frontend and `npm run preview` to test the built app with the game API. Static hosting alone serves the study board but cannot host live matches. The current Node server is intended for development and private testing. Game state is stored in `.games.json`, or in the file specified by `GAMES_FILE`. Run one server instance per data file. Seat credentials are stored in the browser profile. Keep the invite link within the intended pair.

Run `npm test` for game rules, engine output, and two-seat API tests.

## Phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1. Analysis board | PGN mainline import, legal moves, navigable variations, and three Stockfish candidate lines per position | Implemented |
| 2. Private play and review | 10+5 invite games, automatic turning-point review, candidate comparisons, decision replay, and practice themes | Implemented |
| 3. Engine comparison | Compare Stockfish and optional Lc0 on the study board and at post-game turning points | Implemented |
| 4. Matchmaking and rating | Accounts, public matchmaking, per-time-control ratings, and progress reports | Planned |

## How analysis works

Import a PGN or replay the sample. Click a move or use the board to explore another branch, then select **Analyze position**. Each engine line can be opened on the board. Every legal move can be played from the Legal moves panel, including underpromotions. Deeper branches are generated on demand. The engine evaluates three candidate moves at the selected depth. It receives the starting position and move history so repetition can be considered.

The MVP starts with a browser worker and keeps the game in memory during the session. For batch coaching and Lc0, add a queue and separate workers while keeping interactive analysis responsive. Store completed games, verified review findings, and training progress in PostgreSQL. Keep the baseline review engine and budget consistent when measuring change over time.

Stockfish is GPLv3. The build copies the license alongside the engine. Corresponding source and browser port information are available from the [Stockfish.js project](https://github.com/nmrugg/stockfish.js/tree/v18.0.0).

## Post-game review

On game completion, each seat automatically opens a review of its own decisions. Stockfish compares the played move and its preferred move at depth 12 and shows up to three significant evaluation drops. The game screen exposes the PGN only after the server records the result. The standalone analysis board remains available for study.

Compare either line with another legal candidate, or replay the decision by predicting a move and the opponent’s reply before revealing the engine line. Saved exercises and game-level theme counts are stored in the current browser. Practice recommendations use broad themes from the review and can reuse another matching position from your reviews when available. These counts describe reviewed findings at the current depth, with no rating prediction.

## Phase 3 engine comparison

1. Run Lc0 as a bounded UCI process on the same server as the game API, with one active request per instance. It receives the starting board and validated move history.
2. Show both engines’ playable variations, identify whether their preferred first moves agree, and print each search budget. Scores favor White when positive. Each engine uses its own scoring model.
3. Make comparison available from each completed-game turning point. The automatic post-game review continues to use Stockfish for consistent coaching.

### Enable Leela Chess Zero

Install [Lc0](https://lczero.org/play/download/) and download a [network](https://lczero.org/play/networks/bestnets/) that works with your chosen CPU or GPU backend. Stockfish comes with the app. The host supplies the Lc0 executable and network.

On macOS or Linux:

```sh
LC0_PATH=/absolute/path/to/lc0 LC0_WEIGHTS=/absolute/path/to/network.pb.gz npm run dev
```

On Windows PowerShell:

```powershell
$env:LC0_PATH = "C:\path\to\lc0.exe"
$env:LC0_WEIGHTS = "C:\path\to\network.pb.gz"
npm run dev
```

Set `LC0_BACKEND` if your Lc0 installation needs a specific backend. The same environment variables work with `npm run preview`. Each Lc0 request searches up to 1,600 nodes and has a 12-second wall-clock limit. Choose a smaller compatible network if local CPU searches exceed the limit. With `LC0_PATH` set, leave **Include Lc0** checked and select **Analyze position**. Stockfish also works independently when Lc0 is unavailable.
