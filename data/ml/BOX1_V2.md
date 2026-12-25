# BOX-1 v2

BOX-1 v1 looked at one car at a time and answered two questions: pit next lap, and which tyre. Version 2 looks at the whole grid at once and says more: when each car is likely to stop over the next 12 laps, which tyre it would take, who is likely to win or reach the podium, and why.

It is three small networks, 17,542 numbers in all (145 KB, 46 KB zipped). One answer for every car on a lap takes about 0.6 ms in Node on a laptop, a third of a millisecond of that in the networks.

| Network | Question | How it looks |
|---|---|---|
| when | Will this car stop at the end of each of the next 12 laps? | One car at a time, with its rivals already described in its inputs |
| tyre | Which tyre would it take? | Attention: every car looks at every other car |
| finish | Who finishes where? | Attention: every car looks at every other car |

## How it was tested

- Trained on 2023 to 2025, 70 races. Every choice was made by predicting half a season at a time in 2024 and 2025, using only earlier races, with five random starts.
- The full test was rehearsed on 2025 with models trained on 2023 and 2024.
- 2026 (18 races, 547 stops, 20,141 decisions) was run once, after the model was frozen.
- Ranges are 95%, from redrawing whole races. "Difference" is v2 minus the other model on the same races.

Two things to know. The home page has a call from Baku 2026, and v2's answer to it was printed while the code was being written; nothing was chosen from it. And 2026 had been used to test earlier models, so the rule that sends cars in when they are on the wrong tyre for the weather came from a lesson learned there. It does also help on 2024 and 2025 (0.413 against 0.399).

## Results on 2026

**Calling stops** (event F1: a call is right if a real stop follows within two laps)

| Strategist | Score | 95% range | v2's difference |
|---|---|---|---|
| Tyre-age rule | 0.134 | 0.079 to 0.204 | +0.139 to +0.303 |
| Strategy engine | 0.184 | 0.131 to 0.244 | +0.104 to +0.236 |
| Decision trees | 0.295 | 0.238 to 0.344 | +0.009 to +0.124 |
| BOX-1 v1 | 0.296 | 0.235 to 0.353 | +0.004 to +0.112 |
| Trees and engine together | 0.318 | 0.271 to 0.358 | -0.002 to +0.083 |
| Trees given v2's inputs | 0.334 | 0.274 to 0.391 | -0.012 to +0.059 |
| **BOX-1 v2** | **0.356** | 0.310 to 0.406 | |

v2 beats v1, though the low end of that range is close to zero. It is level with trees given the same inputs, so most of the gain comes from better inputs, not from the network. Four other random starts scored 0.346 to 0.356.

**The chances behind the calls** (log loss: lower is better)

| Question | v2 | Simple comparison | Difference |
|---|---|---|---|
| Stop next lap | 0.104 | v1: 0.113 | -0.015 to -0.004 |
| | | how long tyres usually last: 0.117 | -0.017 to -0.008 |
| Stop within 5 laps | 0.325 | v1's chance held steady: 0.374 | -0.079 to -0.024 |
| | | how long tyres usually last: 0.360 | -0.056 to -0.011 |
| Stop within 12 laps | 0.489 | how long tyres usually last: 0.540 | -0.089 to -0.006 |
| Who wins | 0.69 | place, gap and laps left: 0.94 | -0.38 to -0.11 |
| | | the order holds: 1.05 | -0.51 to -0.23 |
| Who reaches the podium | 0.153 | place, gap and laps left: 0.169 | -0.032 to 0.000 |
| | | the order holds: 0.169 | -0.031 to +0.001 |

- **Tyre choice** at all 547 stops: v2 67%, v1 59%, a tyre-life rule 58%, always Hard 50%. v2 beats the rule by 2 to 19 points.
- **Finishing place:** wrong by 1.92 places on average, against 2.02 if the order holds.
- **Win odds** mean roughly what they say. When it said about 95%, 94% won. Around 75% it was too sure: 64% won.
- **Podium odds** are a gain on average, but the range only just reaches zero, so call that one likely, not proven.

## What got worse than v1

- **Rain.** v1 caught all 16 rain stops, v2 caught 10. v1 borrowed a rule from the strategy engine that acts as soon as it rains and a few cars change; v2 waits until 40% of the cars around are on the other kind of tyre.
- **Precision.** 37% of its calls were right, against 39%. It makes more calls (537 against 346) and catches more stops (35% against 24%).
- **Calibration of the next-lap chance.** The average gap is 0.8 points, against 0.6. When it says 12%, about 8% happen.
- **The last quarter of a race.** "The order holds" is better at exact finishing places (0.82 places off, against 0.96).

## What was tried, and what didn't work

Scores in this section are on 2024 and 2025.

- **Attention for pit timing lost.** With it the score is 0.385; one car at a time gives 0.417. The reason: the inputs already count which rivals have stopped, how old their tyres are and where a stop would drop the car. Feeding in how likely each rival was to stop added nothing. Attention does learn some of this by itself when those inputs are removed (precision-recall area 0.16, against 0.14 without it), but counting is better than learning to count.
- **Attention for the other two questions won.** Tyre choice went from 65% to 69%, and win log loss from 0.70 to 0.67. Here, what matters is spread across the field.
- **One shared network for everything lost.** The finishing-order task took over and pit timing got much worse, so each question has its own network.
- **Giving each input several slopes** (tyres 24 laps old aren't simply twice 12) closed the gap to decision trees.
- **How earlier seasons ran at each circuit** didn't help and was dropped. Each driver's recent form helped a little (1.73 places off against 1.77) and was dropped too, so every answer comes from the race itself.
- **Admitting that cars retire** improved podium log loss from 0.156 to 0.143. One fixed chance per lap is enough.

Not tried: pretraining on lap times, and a network trained on simulated what-ifs.

## The race simulator

`src/shared/race.ts` plays the rest of the race out a few hundred times, with traffic, safety cars and retirements. Every part was fitted to real laps. Two findings along the way: only 60% of the tyre difference our live tyre model predicts turns out to be real, and passing in Monaco happens at an eighth of the usual rate.

- **As a source of odds it lost** to the finish network, so the odds don't use it.
- **Pit duels** ("if I stop now and they stop in three laps, who comes out ahead?"). On 704 real duels in 2024 and 2025 it picked the right car 79% of the time. A simple model of gap and timing got 75%, and assuming no change got 68%. In 2026, on 227 duels: 75%, 74% and 71%. The advantage has the same sign but isn't proven there.
- **What if I stop now, or in three laps?** Weak evidence. In 2024 and 2025, about half of the gain it predicted from a different stop lap showed up in results (range 0.24 to 0.88), so the answer shows only half. On 2025 alone and on 2026 the range includes zero, and adding it doesn't measurably improve the odds. Differences between options are small, often a point or two. It can't be trusted on "never stop again", so that isn't offered.

## Asking again under a safety car

BOX-1 normally hears race control only up to the moment a car crosses the line. If a safety car comes out later that lap, it can be asked again. Over 24 of those moments in 2026, the share of real stops it caught rose from 50% to 78%, while the share of calls that were right went from 41% to 36%.

## Why it says what it says

Inputs are grouped into nine plain reasons. Each reason's effect is its exact Shapley value: swap groups between this car and an average one in all 512 combinations and average what changes. The effects add up exactly to the answer, and a test checks it. A second tool takes one rival off the track and asks again, which shows who really mattered. Attention weights show where the tyre and finish networks looked, which isn't the same as why.

## Limits

- It copies teams. A stop no team would make looks wrong to it, even when it's right.
- One test season.
- Cars less than 85% of a lap behind count as known, because they cross the line before the pit entry. So a car can learn of a safety car from rivals stopping behind it, a few seconds before the screen shows it.
- The usual cost of a stop and a typical lap time come from the whole race. Nothing else does: a test wipes the rest of the race and checks that no answer changes.
- v1, the engine and the trees have one small leak v2 doesn't: they know from the start whether a race will ever be wet. That can only flatter them.

## Rebuild it

```bash
npx tsx scripts/export-grid.ts                          # every lap as one picture of the grid
pipeline/.venv/bin/python pipeline/train_box2.py cv     # scores on 2024-25, picks the threshold
pipeline/.venv/bin/python pipeline/train_box2.py fit    # writes public/data/model/box2.json
pipeline/.venv/bin/python pipeline/fit_race.py          # writes public/data/model/race.json
pipeline/.venv/bin/python pipeline/baselines_box2.py    # the simple comparisons
npx tsx scripts/backtest.ts 2026 && npx tsx scripts/backtest-box2.ts 2026 && npx tsx scripts/make-eval.ts
```
