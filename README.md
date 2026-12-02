# Gambit

An original chess analysis app. Play private invite games and review your decisions afterward. Chess.js validates moves on the server, and Stockfish 18 Lite analyzes games in the browser.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite, choose **Play a friend** to create an invite, or select a rated time control to find a match. To test both seats on one computer, open the invite in a separate browser profile or private window. For someone on a different network, both players need a shared URL for the same running Node instance. A localhost URL works only on the computer running it.

Use `npm run build` to build the frontend and `npm run preview` to test the built app with the game API. Static hosting alone serves the study board but cannot host live matches. The current Node server is intended for development and private testing. Game state is stored in `.games.json`, or in the file specified by `GAMES_FILE`. Run one server instance per data file. Seat credentials are stored in the browser profile. Keep the invite link within the intended pair.

Run `npm test` for game rules, engine output, and two-seat API tests.

## Phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1. Analysis board | PGN mainline import, legal moves, navigable variations, and three Stockfish candidate lines per position | Implemented |
| 2. Private play and review | 10+5 invite games, automatic turning-point review, candidate comparisons, decision replay, and practice themes | Implemented |
| 3. Engine comparison | Compare Stockfish and optional Lc0 on the study board and at post-game turning points | Implemented |
| 4. Matchmaking and ratings | Accounts, rated Rapid and Blitz queues, rating history, and links back to completed-game review | Implemented |
| 5. Personalized training | A study plan from reviewed games, short lessons, scheduled practice, and progress by theme | Implemented |
| 6. Launch readiness | Gambit dashboard, live game, and analysis UI, persistent server package, browser testing, password changes, and fair-play reports | Implemented |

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

## Phase 4 rated play

1. Create a pseudonymous account with a username and password. The server stores a salted password hash and signs the player in with an expiring session cookie.
2. Choose **Rapid · 10+5** or **Blitz · 3+2**. Matchmaking starts with nearby ratings and widens the range over time. Players can cancel before matching, or resume an active game from the same account.
3. Start each rating at 1200. The two pools use independent Elo ratings (K=32). Both updates and the result are saved together. Invite games stay unrated.
4. Track rating, peak, and record for each pool. The lobby shows the last 25 rated results and links each one to its Stockfish review. Review also shows the rating change for the game.

Test from two different browser profiles with separate accounts and the same time control. The account and match records live on the server that hosted the game. The queue resets on restart, while accounts, active matches, and results persist. Older invite games still load from the original data format.

Use a single Node server with a persistent data file for private testing. Never put `GAMES_FILE` inside `public/` or `dist/`. The built assets by themselves cannot serve matchmaking or accounts.

## Phase 5 training

1. Choose **Training** on the study board. The plan looks at up to 12 recent reviewed games and chooses a focus from themes that appeared across those games. The Rapid and Blitz filters use reviews tagged with that rated time control. Older reviews and unrated games remain available under **All reviewed games**.
2. Read the short lesson, then practice a move and, where available, predict the reply. The queue combines original lesson positions, reviewed positions, and positions you saved manually.
3. Correct answers schedule the position for 1, 3, 7, then 14 days later. Misses come back after 10 minutes. The dashboard reports answer accuracy and, when enough reviewed games are available, compares theme frequency with the previous batch.

Training and review records currently stay in the browser. Frequency is based on flagged turning points from reviewed games, so it is a study signal rather than a rating forecast.

## Phase 6 production and testing

The attached Gambit design is applied to the pairing dashboard, live game, and analysis board. The dashboard uses the app’s actual time controls and rating results. The analysis chart plots evaluations from your reviewed decisions. During rated play the signed-in account’s analysis controls pause, and the Lc0 endpoint rejects requests from that account. Players can report a completed rated match from its review. An operator can inspect the reports with `npm run reports`. Reports do not automatically penalize players.

Use Node.js 24 LTS for the production server:

```sh
npm ci
npm run build
npm start
```

The dashboard opens at `http://localhost:3000/`. The server keeps the game file at `data/games.json` by default. Set `GAMES_FILE` to reuse an existing data file (including the development server’s `.games.json`) or to place it on persistent storage. Keep it outside the public files. Back up the file and restrict access to it. Run one server instance per data file. The health check is at `/healthz`.

The Docker image can use a named volume for the same data:

```sh
docker build -t gambit .
docker run --rm -p 3000:3000 -v gambit-data:/app/data gambit
```

Place internet-facing instances behind HTTPS. Set `SECURE_COOKIES=1` when the site is served over HTTPS. Enable `TRUST_PROXY=1` only when the app is reachable exclusively through a proxy that replaces incoming `X-Forwarded-For` headers. Configure Lc0 separately on the host if needed.

To exercise the shipped UI against the production server:

```sh
npm run build
npx playwright install chromium
npm run test:browser
```

With an existing Chromium installation, set `CHROMIUM_PATH` to its executable instead. Browser tests use separate player sessions and isolated data. They cover playing to checkmate, real post-game engine output, rated pairing and reports, the mobile dashboard, password changes, and training.
