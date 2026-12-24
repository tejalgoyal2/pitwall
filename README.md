# Pit Wall

**[pitwall.tgoyal.me](https://pitwall.tgoyal.me)** · [how it works](https://pitwall.tgoyal.me/story) · [results and caveats](https://pitwall.tgoyal.me/lab)

Formula 1 teams have seconds to decide whether to pit. **BOX-1** is an AI that makes that call in microseconds. Pit Wall rebuilds real races from timing data, lets BOX-1 run a car through them, and lets you try to beat it, alone or against a friend.

BOX-1 is a small neural network, written and trained from scratch. The idea comes from TypeSafe's Jev, a model that answers fixed questions with probabilities instead of writing text. The model, code and training data here are our own.

| Page | What's there |
|---|---|
| `/` | Three real pit calls to make yourself, in 3D at the pit entry. Then every decision BOX-1 makes in a race, drawn on one wall as it runs in your browser |
| `/play` | A whole race, from 0.25x to 8x. It stops when there's a call to make, and you can skip to the next one. BOX-1 runs the same car |
| `/play/room/CODE` | The same, live with up to eight friends on one clock, with radio, series score and rematches |
| `/watch/:id` | Any of 88 races, with BOX-1's chance of a stop on every lap and an LLM engineer you can ask why |
| `/garage` | The car in 3D, in every 2026 team's colours, with a pit stop you can trigger |
| `/story` | How it works, starting with the network itself, live, for any lap of a race |
| `/lab` | Every result, with ranges, baselines and what not to conclude |
| `POST /api/decide` | BOX-1 as an API: typed questions in, one choice and its probabilities out |
| `POST /mcp` | Nine strategy tools for other AI agents |

## Results

Test set: the whole 2026 season, 18 races and 547 real pit stops, never used for training. On every lap, for every car, each strategist says pit or stay out before the team acts. A call counts if a real stop follows within two laps.

| Strategist | Precision | Recall | Event F1 | 95% range |
|---|---|---|---|---|
| Tyre-age rule | 17% | 11% | 0.134 | 0.079 to 0.204 |
| Race simulator | 22% | 16% | 0.184 | 0.131 to 0.244 |
| Decision trees (LightGBM) | 36% | 25% | 0.295 | 0.238 to 0.344 |
| **BOX-1** (used on the site) | 39% | 24% | **0.296** | 0.235 to 0.353 |
| Trees and simulator | 34% | 30% | 0.318 | 0.271 to 0.358 |

Ranges come from resampling the 18 races 4,000 times.

- **BOX-1 beats the tyre-age rule** by 0.10 to 0.22, and the simulator by 0.07 to 0.15.
- **It is level with the trees.** The best row is 0.02 higher, and the range on that difference includes zero. BOX-1 ships because it is one 10 KB model that decides both when and what.
- **Tyre choice** at all 547 real stops: BOX-1 59%, always saying Hard 50%, the simulator 39%. A plain tyre-life rule also gets 59%, so there's nothing to boast about yet.
- **Calibration:** the average gap is 0.50%. Temperature scaling, fitted on 2025, made 2026 slightly worse (0.28% without it). Above 20% it is overconfident, on 177 laps.
- **Speed:** about 3 µs for the network, 0.29 ms including reading the race.
- **Whole races:** run from lap 1 and scored by a tyre model fitted afterwards, BOX-1 lands 0.05 s from the real team at the median. The simulator "gains" 6.3 s, which mostly shows that the scorer shares its blind spot (no traffic).
- **An LLM did no better.** On 24 matched decisions, Llama 3.3 70B with the same tools scored the same as the trees and took 9.4 s a call. That was measured in October 2026 against the previous models.

Not fully blind: BOX-1 and "trees and simulator" both hand rain decisions to the simulator, a rule added after seeing the trees miss all 16 rain stops in 2026.

## How it fits together

```
OpenF1 ─▶ pipeline/ingest.py ─▶ build_packs.py ─▶ public/data/races/<id>.json  (about 54 KB each)
            scripts/fit-models.ts       tyre model for each race
            scripts/export-features.ts  the same features() the site uses
            pipeline/train.py           LightGBM, exported as plain arrays
            pipeline/train_box1.py      BOX-1, in numpy
            scripts/backtest.ts ─▶ make-eval.ts ─▶ public/data/eval.json

One Cloudflare Worker, free plan
  static files       the site, races and models. BOX-1 runs in the browser
  Durable Objects    one per friend room: owns the clock, checks calls, scores
  D1                 leaderboard, cached engineer answers, logs
  Workers AI, Groq   the engineer, with fallbacks
```

`src/shared/` is one strategy core used by the browser, the Worker, the rooms and the training scripts.

### Decisions worth explaining

- **One source of time.** Positions and gaps all come from when each car crossed the line, so they can't disagree.
- **Labels before models.** Two data bugs mattered more than any model change. Red-flag tyre changes were counted as stops, which made the AI look 40 s a race better than real teams. Later, seven races turned out to have no pit records at all; `build_packs.py` now rebuilds them from the slow laps out of the pits.
- **Tyre wear without fuel.** Cars get lighter as tyres age, so a plain fit says tyres improve. A two-way fixed-effects regression compares cars on the same lap instead.
- **No look-ahead.** Decisions use completed laps only, and a test erases the rest of the race to check nothing changes. Two per-circuit constants (cost of a stop, typical lap time) do come from the whole race.
- **BOX-1's shape.** 30 inputs, 48 and 24 hidden units, two heads: pit (every lap) and tyre (real stops only). 2,814 parameters. Trained on 2023 and 2024, tuned on 2025, refitted on all three.
- **The LLM explains, it doesn't decide.** It only runs when someone asks, and its tools are locked to the current lap on the server.
- **Friend rooms don't trust the browser.** The room stamps each call with its own clock and scores the race itself. Players are identified by a hash, so the public room state never contains anyone's key.

### Design

- **Colour** comes from the place: tarmac, white paint and pit-board yellow. Yellow is you, ink is BOX-1 (white on dark), amber is a safety car. Any other colour belongs to a team or a circuit.
- **The mark** is the decision: the track runs straight on, the pit lane breaks away and comes back. Together they make a P.
- **The front page** is the logo's fork in the road, built in three.js: one road, three circuits, three times of day (`src/client/three/approach.ts`). It draws in about 150 calls.
- **The car and pit crew** are modelled in Blender by script (`scripts/blender/`) to the 2026 rules, exported, and painted in the browser on a canvas (`src/client/three/livery.ts`).
- **The circuits** are built from the cars' GPS traces (`src/client/three/circuit.ts`).
- **Type** is Special Gothic: the expanded cut for headlines, the text cut for everything else.

## Run it

```bash
npm install
npm run dev       # the site and Worker, locally
npm test          # strategy rules, no look-ahead, and every claim on the home page
npm run deploy
npm run car       # rebuild the 3D car and crew (macOS, Blender 5)
```

Rebuilding data and models (Python 3.12 with numpy, pandas, scikit-learn, lightgbm in `pipeline/.venv`):

```bash
python3 pipeline/ingest.py 2026 2025 2024 2023
pipeline/.venv/bin/python pipeline/build_packs.py
npx tsx scripts/fit-models.ts
npx tsx scripts/export-features.ts
pipeline/.venv/bin/python pipeline/train.py 2026
pipeline/.venv/bin/python pipeline/train_box1.py 2026
npx tsx scripts/backtest.ts 2026
npx tsx scripts/make-eval.ts && npx tsx scripts/stats.ts
```

If data or models change, also change `DATA` in `src/worker/index.ts` so cached engineer answers expire. The engineer works with no keys, on Workers AI. To add capacity, set any of `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY` or `OPENROUTER_API_KEY` with `wrangler secret put`; each falls back to the next.

Use the tools from Claude Code:

```bash
claude mcp add --transport http pitwall https://pitwall.tgoyal.me/mcp
```

## Known limits

- The scorer ignores traffic, tyre sets already used, and how a safety car closes gaps.
- One test season. It separates BOX-1 from a rule of thumb, not from other good models.
- Cars are placed along the circuit by lap time, not live GPS.
- The simulator's settings and the LLM sample predate the last data fix.

Data: [OpenF1](https://openf1.org) (CC BY-NC-SA 4.0). An unofficial, non-commercial fan project, not associated with Formula 1, the teams or their sponsors.
