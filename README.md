# Pit Wall

[![Pit, or stay out? George Russell's Mercedes arrives at the pit entry in Baku.](public/og.jpg)](https://pitwall.tgoyal.me)

**[pitwall.tgoyal.me](https://pitwall.tgoyal.me)** · [how it works](https://pitwall.tgoyal.me/story) · [the circuits](https://pitwall.tgoyal.me/circuits) · [the numbers](https://pitwall.tgoyal.me/lab)

Every F1 fan is a race strategist for about ninety minutes on a Sunday. Pit Wall lets you find out if you're any good. It rebuilds 88 real races from timing data and hands you one car. You make the pit stops, everybody else drives the race they really drove, and **BOX-1**, an AI I trained, gets the same car and tries to beat you. You can also do it against your friends, at your own risk.

BOX-1 is three small neural networks, 17,542 numbers in all. It makes the call for the whole grid in about a thousandth of a second, in your browser, and says why. The idea comes from TypeSafe's Jev, a model that answers fixed questions with probabilities instead of writing text. The model, the code and the training data here are mine.

| Page | What's there |
|---|---|
| `/` | Three real pit calls to make yourself, in 3D at the pit entry. Then every decision BOX-1 makes in a race, drawn on one wall as it runs in your browser |
| `/play` | A whole race, from 0.25x to 8x. It stops when there's a call to make, and you can skip to the next one. BOX-1 runs the same car |
| `/play/room/CODE` | The same, live with up to eight friends on one clock, with radio, series score and rematches |
| `/watch/:id` | Any of 88 races on a model of the real circuit: BOX-1's forecast for the next 12 laps, its reasons, its odds, the rivals on its mind, and an LLM engineer to question |
| `/circuits` | All 26 circuits as 3D models you can turn, with what each one does to strategy, and a ride round a lap behind the last winner |
| `/garage` | All 11 cars of 2026 in their teams' garages, with a full pit crew that will change the tyres |
| `/story` | How it works, starting with the network itself, live, for any lap of a race |
| `/lab` | Every result, with ranges, baselines and what not to conclude |
| `POST /api/decide` | BOX-1 as an API: typed questions in, one choice and its probabilities out |
| `POST /mcp` | Nine strategy tools for other AI agents |

![Nine of the eleven 2026 cars, each in its own team's garage](docs/media/garages.jpg)

![Nine of the 26 circuits: Monza, Monaco, Silverstone, Spa, Singapore, Suzuka, Lusail, Las Vegas and Zandvoort](docs/media/circuits.jpg)

<sub>Circuit models contain data © OpenStreetMap contributors.</sub>

## Results

Test set: the whole 2026 season, 18 races and 547 real pit stops, never used for training. The final model was run on it once. On every lap, for every car, each strategist says pit or stay out before the team acts. A call counts if a real stop follows within two laps.

| Strategist | Precision | Recall | Event F1 | 95% range |
|---|---|---|---|---|
| Tyre-age rule | 17% | 11% | 0.134 | 0.079 to 0.204 |
| Race simulator | 22% | 16% | 0.184 | 0.131 to 0.244 |
| Decision trees (LightGBM) | 36% | 25% | 0.295 | 0.238 to 0.344 |
| BOX-1, first version | 39% | 24% | 0.296 | 0.235 to 0.353 |
| Decision trees, given BOX-1's inputs | 39% | 29% | 0.334 | 0.274 to 0.391 |
| **BOX-1** | 37% | 35% | **0.356** | 0.310 to 0.406 |

Ranges come from resampling the 18 races 4,000 times.

- **It beats its first version** by 0.004 to 0.112, the old trees by 0.009 to 0.124 and the tyre-age rule by 0.14 to 0.30.
- **It is level with trees given the same inputs.** Most of the gain came from better inputs, not from the network.
- **Tyre choice** at all 547 stops: 67%, against 59% for the first version and 58% for a tyre-life rule.
- **Who wins:** log loss 0.69, against 0.94 for a forecast from position, gap and laps left. Podium odds are probably better too, but the range touches zero.
- **"Stop now, or in three laps?"** The simulator behind that answer isn't proven on 2026, and the site says so.
- **What got worse:** it catches 10 of 16 rain stops, where the first version's hand-written rule caught all 16, and its next-lap chances are slightly too high (it says 12% when 8% happen).
- **An LLM did no better.** On 24 matched decisions, Llama 3.3 70B with the same tools scored the same as the old trees and took 9.4 s a call. That was measured in October 2026.

The full write-up, including what was tried and dropped, is in [data/ml/BOX1_V2.md](data/ml/BOX1_V2.md).

## How it fits together

```
OpenF1 ─▶ pipeline/ingest.py ─▶ build_packs.py ─▶ public/data/races/<id>.json  (about 54 KB each)
            scripts/fit-models.ts       tyre model for each race
            scripts/export-features.ts  the same features() the site uses
            pipeline/train.py           LightGBM, exported as plain arrays
            scripts/export-grid.ts      every lap as one picture of the grid
            pipeline/train_box2.py      BOX-1, in PyTorch, exported as plain JSON
            pipeline/fit_race.py        the race simulator behind "what if"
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
- **BOX-1's shape.** Three networks, 17,542 parameters, 46 KB zipped. *When* looks at one car's 56 inputs and forecasts the next 12 laps. *Which tyre* and *who finishes where* use attention across the whole grid. Attention lost on *when*, and one shared network lost on everything, so neither is used there. Design choices were made on 2024 and 2025 only.
- **Reasons that add up.** Each reason's effect is its exact Shapley value over nine groups of inputs (512 combinations, under a millisecond). To find which rival mattered, that car is taken off the track and the question asked again.
- **The LLM explains, it doesn't decide.** It only runs when someone asks, and its tools are locked to the current lap on the server.
- **Friend rooms don't trust the browser.** The room stamps each call with its own clock and scores the race itself. Players are identified by a hash, so the public room state never contains anyone's key.

### Design

- **Colour** comes from the place: tarmac, white paint and one pit-board yellow. Yellow is you, black is BOX-1 (white on dark), amber is a safety car. Any other colour belongs to a team or a circuit.
- **The mark** is the decision: the track runs straight on, the pit lane breaks away and comes back. Together they make a P.
- **The front page and the garage** are film sets. Python builds each one in Blender (`scripts/blender/scenes/`), its light is path-traced once and baked to textures, and three.js draws it (`src/client/three/set.ts`). Only the car, the crew, the crowd and their shadows are live. A frame takes about 3.5 ms at 2490 × 1420 on an M4 Pro.
- **The cars** are one Blender model with 11 liveries and 22 helmets painted on canvases in the browser, checked against photos of the real 2026 cars.
- **The pit crew** is 19 people in one draw call. Their hands and feet are solved every frame so they stay on the tools (`src/client/three/people/`).
- **The circuits** are built from the cars' GPS traces, OpenStreetMap and open elevation data (`pipeline/build_circuits.py`): all 26, buildings included.
- **Type** is Special Gothic: the expanded cut for headlines, the text cut for everything else.

## Run it

```bash
npm install
npm run dev       # the site and Worker, locally
npm test          # strategy rules, no look-ahead, and every claim on the home page
npm run deploy
npm run car       # rebuild the 3D car (macOS, Blender 5)
```

Rebuilding data and models (Python 3.12 in `pipeline/.venv`, packages in `pipeline/pyproject.toml`):

```bash
python3 pipeline/ingest.py 2026 2025 2024 2023
pipeline/.venv/bin/python pipeline/build_packs.py
npx tsx scripts/fit-models.ts
npx tsx scripts/export-features.ts
pipeline/.venv/bin/python pipeline/train.py 2026
pipeline/.venv/bin/python pipeline/train_box1.py 2026
npx tsx scripts/export-grid.ts
pipeline/.venv/bin/python pipeline/train_box2.py cv && pipeline/.venv/bin/python pipeline/train_box2.py fit
pipeline/.venv/bin/python pipeline/fit_race.py && pipeline/.venv/bin/python pipeline/baselines_box2.py
npx tsx scripts/backtest.ts 2026 && npx tsx scripts/backtest-box2.ts 2026
npx tsx scripts/make-eval.ts && npx tsx scripts/stats.ts
```

If data or models change, also change `DATA` in `src/worker/index.ts` so cached engineer answers expire. The engineer works with no keys, on Workers AI. To add capacity, set any of `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY` or `OPENROUTER_API_KEY` with `wrangler secret put`; each falls back to the next.

Use the tools from Claude Code:

```bash
claude mcp add --transport http pitwall https://pitwall.tgoyal.me/mcp
```

## Known limits

- The scorer ignores traffic, tyre sets already used, and how a safety car closes gaps.
- One test season. It separates BOX-1 from a rule of thumb and from its first version, not from trees that know the same things.
- BOX-1 copies teams. A stop no team would make looks wrong to it, even when it's right.
- All 11 cars share one body shape; the real ones differ in their noses, sidepods and airboxes.
- Cars are placed along the circuit by lap time, not live GPS.
- The simulator's settings and the LLM sample predate the last data fix.

## Credits

- Timing data: [OpenF1](https://openf1.org) (CC BY-NC-SA 4.0).
- Maps: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). The files in `public/data/circuits/` are under the same licence.
- 3D assets, logos and elevation data are listed with their licences in [docs/credits](docs/credits).

An unofficial, non-commercial fan project, not associated with Formula 1, the teams or their sponsors. Team, sponsor and event names and logos belong to their owners.
