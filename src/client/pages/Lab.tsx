import { Link, loadEval, useAsync } from "../lib";
import { Info, Loading } from "../components";

const pct = (x: number | null | undefined, d = 0) => (x == null ? "—" : `${(x * 100).toFixed(d)}%`);
const CAT_LABEL: Record<string, string> = {
  planned: "Planned (tyre life)", reactive: "Reactive (undercut / cover)", "safety-car": "Safety car / VSC", weather: "Weather crossover", damage: "Early / damage", late: "Last laps",
};
const KIND_COLOR: Record<string, string> = { baseline: "var(--dim)", engine: "#b48a00", ml: "var(--ai)", llm: "var(--purple)", "decision-model": "var(--you)" };

function Bars({ items, max = 1, fmt = (v: number) => pct(v) }: { items: { label: string; v: number | null; color: string; sub?: string }[]; max?: number; fmt?: (v: number) => string }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {items.map((it) => (
        <div key={it.label} style={{ display: "grid", gridTemplateColumns: "190px 1fr 56px", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 14.5 }} className="muted">{it.label}{it.sub && <span className="dim" style={{ fontSize: 12.5 }}> {it.sub}</span>}</span>
          <div style={{ height: 10, background: "var(--s3)", overflow: "hidden" }}>
            <div style={{ width: `${Math.max(0, Math.min(1, (it.v ?? 0) / max)) * 100}%`, height: "100%", background: it.color }} />
          </div>
          <span className="num" style={{ fontSize: 16, textAlign: "right" }}>{it.v == null ? "—" : fmt(it.v)}</span>
        </div>
      ))}
    </div>
  );
}

function Reliability({ bins, color = "var(--ai)" }: { bins: [number | null, number | null, number][]; color?: string }) {
  const pts = bins.filter((b) => b[0] != null && b[2] >= 15) as [number, number, number][];
  const max = Math.max(0.6, ...pts.map((b) => Math.max(b[0], b[1])));
  const s = (v: number) => 200 - (v / max) * 190;
  const x = (v: number) => 10 + (v / max) * 190;
  return (
    <svg viewBox="0 0 210 210" style={{ width: "100%", maxWidth: 280 }}>
      <rect x={10} y={10} width={190} height={190} fill="none" stroke="var(--line)" />
      <line x1={x(0)} y1={s(0)} x2={x(max)} y2={s(max)} stroke="var(--dim)" strokeDasharray="3 3" />
      <polyline points={pts.map((b) => `${x(b[0])},${s(b[1])}`).join(" ")} fill="none" stroke={color} strokeWidth={2} />
      {pts.map((b, i) => <circle key={i} cx={x(b[0])} cy={s(b[1])} r={2 + Math.log10(b[2])} fill={color}><title>{`predicted ${pct(b[0], 1)} · observed ${pct(b[1], 1)} · n=${b[2]}`}</title></circle>)}
      <text x={12} y={206} fontSize={8} fill="var(--dim)" fontFamily="Saira">predicted →</text>
      <text x={14} y={20} fontSize={8} fill="var(--dim)" fontFamily="Saira">observed</text>
    </svg>
  );
}

function Box1Section({ e }: { e: any }) {
  const b = e.box1, sh = e.shadow, cl = e.closedLoop ?? {};
  const g = e.train?.variants?.gbm;
  const req = `POST /api/decide
{ "state": { "race_id": 9189, "lap": 20, "driver": "LEC" },
  "questions": { "pit_call": {}, "compound": {} } }`;
  const res = `{ "model": "box-1@1",
  "answers": {
    "pit_call": { "choice": "box",
                  "probabilities": { "box": 0.31, "stay": 0.69 } },
    "compound": { "choice": "hard",
                  "probabilities": { "hard": 0.52, "medium": 0.35, "soft": 0.13 } } } }`;
  return (
    <section id="box1" className="b1lab">
      <div className="b1lab-h">
        <h2 className="h2" style={{ margin: 0 }}>BOX-1, our own decision model</h2>
        <p className="lead">TypeSafe's Jev answers typed questions with calibrated probabilities instead of text. It's paid, so we built one: same contract, trained on our data, small enough to run in a browser.</p>
      </div>
      <div className="b1lab-grid">
        <div className="panel">
          <div className="panel-h">The contract</div>
          <div className="panel-b" style={{ display: "grid", gap: 10 }}>
            <pre className="code">{req}</pre>
            <pre className="code">{res}</pre>
            <div className="muted" style={{ fontSize: 14.5 }}>Unsupported questions are rejected, not guessed at. The same model is an MCP tool (<code className="inline">box1_decide</code>), so other AI agents can ask it too.</div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">The model</div>
          <div className="panel-b">
            <div className="arch">
              <span>30 race features<small>the same <code className="inline">features()</code> as every other model</small></span><i>→</i>
              <span>48 → 24<small>shared layers, ReLU</small></span><i>→</i>
              <span className="two"><b>pit_call</b><small>sigmoid, every lap</small><b>compound</b><small>softmax, real stops only</small></span>
            </div>
            <table className="t" style={{ marginTop: 14 }}>
              <tbody>
                <tr><td>Parameters</td><td className="n"><b>{b.params.toLocaleString()}</b></td></tr>
                <tr><td>Shipped size</td><td className="n">10 KB gzipped <span className="dim">(trees: 34 KB)</span></td></tr>
                <tr><td>Inference</td><td className="n">2.5 µs per decision, in the browser</td></tr>
                <tr><td>Training</td><td className="n">plain numpy, {b.epochs} epochs, early-stopped on 2025</td></tr>
                <tr><td>Calibration <Info title="Temperature scaling">After training, each head's logits are divided by one number (its temperature), fitted on 2025 to minimise log loss. ECE is the average gap between predicted and observed rates, in 10 bins.</Info></td><td className="n">ECE <b>{(b.test_ece * 100).toFixed(2)}%</b> <span className="dim">(raw {(b.test_ece_uncalibrated * 100).toFixed(2)}%)</span></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">Calibration on {e.testYear}</div>
          <div className="panel-b" style={{ display: "grid", justifyItems: "center" }}>
            <Reliability bins={b.reliability} color="var(--you)" />
            <div className="dim" style={{ fontSize: 14, textAlign: "center" }}>On the laps where most decisions live it is spot on (it says {pct(b.reliability[0][0], 1)}, teams box {pct(b.reliability[0][1], 1)}). Above 25% it is overconfident, on only {b.reliability.slice(3).reduce((a: number, r: any) => a + r[2], 0)} laps.</div>
          </div>
        </div>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-h">What it's good at, and where it loses</div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th></th><th className="n">BOX-1</th><th className="n">Trees (GBM)</th><th className="n">Hybrid</th><th>Read</th></tr></thead>
            <tbody>
              <tr><td>Ranks pit laps (ROC-AUC)</td><td className="n">{b.test_auc_roc.toFixed(3)}</td><td className="n"><b>{g?.test_auc_roc?.toFixed(3)}</b></td><td className="n">—</td><td className="muted">Trees beat a small network on tabular data, as they usually do.</td></tr>
              <tr><td>Calls real stops (event F1)</td><td className="n"><b>{sh["box-1"]?.event.f1.toFixed(3)}</b></td><td className="n">{sh.gbm?.event.f1.toFixed(3)}</td><td className="n">{sh.hybrid?.event.f1.toFixed(3)}</td><td className="muted">A tie: its calibrated threshold makes up for the weaker ranking.</td></tr>
              <tr><td>Picks the team's tyre</td><td className="n"><b>{pct(sh["box-1"]?.event.compoundAcc)}</b></td><td className="n">{pct(sh.gbm?.event.compoundAcc)}</td><td className="n">{pct(sh.hybrid?.event.compoundAcc)} → {pct(sh["hybrid-box1"]?.event.compoundAcc)}</td><td className="muted">The clear win. The others take the simulator's tyre; BOX-1 learned what teams fit. Swapping it into the hybrid lifts tyre agreement from {pct(sh.hybrid?.event.compoundAcc)} to {pct(sh["hybrid-box1"]?.event.compoundAcc)}.</td></tr>
              <tr><td>Closed-loop time vs the team</td><td className="n">{cl["box-1"] ? `${cl["box-1"].medianGain >= 0 ? "+" : ""}${cl["box-1"].medianGain.toFixed(1)}s` : "—"}</td><td className="n">{cl.gbm ? `${cl.gbm.medianGain >= 0 ? "+" : ""}${cl.gbm.medianGain.toFixed(1)}s` : "—"}</td><td className="n">{cl.hybrid ? `+${cl.hybrid.medianGain.toFixed(1)}s` : "—"} → {cl["hybrid-box1"] ? `${cl["hybrid-box1"].medianGain.toFixed(1)}s` : "—"}</td><td className="muted">Where it loses, and why it's interesting: the hindsight judge scores lap time only, with the same kind of tyre model the simulator uses, so it prefers the simulator's tyres. Teams pick tyres for things the judge can't see (sets left, traffic, risk). Matching the team and pleasing the judge pull in different directions.</td></tr>
            </tbody>
          </table>
        </div>
        <div className="panel-b dim" style={{ fontSize: 13.5, borderTop: "1px solid var(--line)" }}>Hyperparameters were chosen on 2025 validation loss only, never on 2026. The game's AI still uses the original hybrid, so the numbers elsewhere on the site don't move; BOX-1 shows up as a second opinion in every replay.</div>
      </div>
    </section>
  );
}

export default function Lab() {
  const ev = useAsync(loadEval, []);
  if (ev.data === null && !ev.error) return <Loading label="Loading evaluation" />;
  const e = ev.data;
  if (!e) return <div className="wrap" style={{ padding: 60 }}><h1 className="h2">Evaluation not generated yet</h1></div>;
  const ids = Object.keys(e.shadow);
  const sh = e.shadow;
  const cl = e.closedLoop ?? {};
  const train = e.train;
  const llm = e.llm;
  const cats = Object.keys(sh.gbm?.byCategory ?? sh.engine?.byCategory ?? {});

  return (
    <div className="wrap" style={{ paddingTop: 52, paddingBottom: 40 }}>
      <h1 className="h1" style={{ fontSize: "clamp(56px, 7vw, 100px)" }}>The Lab</h1>
      <p className="lead" style={{ marginTop: 16 }}>Every strategist is tested on the <b style={{ color: "var(--text)" }}>{e.testYear} season</b>: {e.testRaces.length} races none of them trained on or was tuned against. Training used {train?.split?.train ?? "2023–2024"}, with {train?.split?.val ?? "2025"} for picking thresholds. Generated {new Date(e.generated).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.</p>

      <dl className="lab-defs">
        <div><dt>Shadow mode <Info>On every lap of every car, each strategist calls box or stay from the race state <b>before</b> the team acts. A call is a hit if a real stop follows within two laps. This measures agreement with real F1 strategists, who are good but not always right.</Info></dt><dd>Does it call the stops real teams made?</dd></div>
        <div><dt>Closed loop <Info>The strategist runs one car's whole race with its own tyres and stops. A hindsight tyre model of that race scores the finishing time against the team's real strategy. The judge is a model too, so read the caveats.</Info></dt><dd>If it ran the race, would the car finish higher?</dd></div>
        <div><dt>No look-ahead <Info>Live strategists only see laps already completed. The tyre model is refitted every lap on the laps so far, shrunk toward last year's model of the circuit. One shared feature function is used in training and in production.</Info></dt><dd>Nothing after the current lap, ever.</dd></div>
      </dl>
      <style>{LAB_CSS}</style>

      <div className="panel" style={{ marginTop: 22 }}>
        <div className="panel-h">Strategists on {e.testYear} · {sh[ids[0]]?.event?.stops ?? "—"} real pit stops</div>
        <div className="scroll">
          <table className="t">
            <thead><tr>
              <th>Strategist</th><th className="n">Precision</th><th className="n">Recall</th><th className="n">Event F1</th><th className="n">Timing (laps)</th><th className="n">Tyre choice</th><th className="n">Per-lap F1</th><th className="n">Latency</th><th className="n">Closed-loop median</th><th className="n">Beats team</th>
            </tr></thead>
            <tbody>
              {ids.map((id) => {
                const s = sh[id], c = cl[id];
                return (
                  <tr key={id} className={id === "box-1" || id === "hybrid-box1" ? "hl" : ""}>
                    <td><span style={{ display: "inline-block", width: 8, height: 8, background: KIND_COLOR[s.kind], marginRight: 8 }} />{s.label}</td>
                    <td className="n">{pct(s.event.precision)}</td>
                    <td className="n">{pct(s.event.recall)}</td>
                    <td className="n"><b>{s.event.f1.toFixed(3)}</b></td>
                    <td className="n">{s.event.meanTiming == null ? "—" : s.event.meanTiming.toFixed(2)}</td>
                    <td className="n">{pct(s.event.compoundAcc)}</td>
                    <td className="n">{s.lap.f1.toFixed(3)}</td>
                    <td className="n">{s.msPerCall < 1 ? `${(s.msPerCall * 1000).toFixed(0)}µs` : `${s.msPerCall.toFixed(1)}ms`}</td>
                    <td className="n">{c ? `${c.medianGain >= 0 ? "+" : ""}${c.medianGain.toFixed(1)}s` : "—"}</td>
                    <td className="n">{c ? pct(c.beatRate) : "—"}</td>
                  </tr>
                );
              })}
              {(e.llmVariants ?? (llm ? [llm] : [])).map((v: any) => (
                <tr key={v.prefer}>
                  <td><span style={{ display: "inline-block", width: 8, height: 8, background: KIND_COLOR.llm, marginRight: 8 }} />LLM agent · {v.label ?? "LLM"} <span className="dim mono" style={{ fontSize: 13 }}>(sample n={v.n})</span></td>
                  <td className="n">{pct(v.precision)}</td><td className="n">{pct(v.recall)}</td><td className="n"><b>{v.f1?.toFixed(3) ?? "—"}</b></td><td className="n">—</td><td className="n">{pct(v.compoundAcc)}</td><td className="n">—</td>
                  <td className="n">{v.medianMs ? `${(v.medianMs / 1000).toFixed(1)}s` : "—"}</td><td className="n">—</td><td className="n">—</td>
                </tr>
              ))}
              <tr>
                <td><span style={{ display: "inline-block", width: 8, height: 8, background: "var(--dim)", marginRight: 8 }} />TypeSafe Jev (paid decision model)</td>
                <td className="n dim" colSpan={9} style={{ textAlign: "left", fontFamily: "var(--ui)" }}>Not run: Jev has no free tier. <a href="#box1" style={{ textDecoration: "underline" }}>BOX-1</a> is our own model built to the same idea, and its row is above.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="panel-b dim" style={{ fontSize: 12, borderTop: "1px solid var(--line)" }}>
          Precision = BOX calls that matched a real stop within ±2 laps. Recall = real stops the strategist called in the 2 laps before (or the lap of) the stop. Timing = called lap − real lap (negative = earlier). Tyre choice = compound matched the team's, on matched calls. "Never box" is there to show why accuracy is meaningless here: it is right on {pct(1 - (train?.pos_rate ?? 0.025), 1)} of laps. LLM rows are scored on a smaller stratified sample (40% stop laps), so their precision isn't comparable with the full-season rows — see the like-for-like table below.
        </div>
      </div>

      {e.box1 && <Box1Section e={e} />}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", marginTop: 18 }}>
        <div className="panel">
          <div className="panel-h">Error analysis · recall by why the team stopped</div>
          <div className="panel-b" style={{ display: "grid", gap: 16 }}>
            {cats.map((c) => (
              <div key={c}>
                <div className="display" style={{ fontSize: 17, marginBottom: 6 }}>{CAT_LABEL[c] ?? c} <span className="dim">· n={sh.gbm?.byCategory?.[c]?.n ?? sh.engine.byCategory[c]?.n}</span></div>
                <Bars items={ids.filter((id) => id !== "never").map((id) => ({ label: sh[id].label, v: sh[id].byCategory?.[c]?.recall ?? null, color: KIND_COLOR[sh[id].kind] }))} />
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          {train?.variants?.gbm && (
            <div className="panel">
              <div className="panel-h">Learned model · calibration on {e.testYear}</div>
              <div className="panel-b" style={{ display: "grid", gridTemplateColumns: "minmax(0,280px) 1fr", gap: 16, alignItems: "center" }}>
                <Reliability bins={train.variants.gbm.reliability} />
                <div style={{ fontSize: 15, display: "grid", gap: 6 }}>
                  <div>ROC-AUC <b>{train.variants.gbm.test_auc_roc?.toFixed(3)}</b></div>
                  <div>PR-AUC <b>{train.variants.gbm.test_auc_pr?.toFixed(3)}</b> <span className="dim">(base rate {pct(train.pos_rate, 1)})</span></div>
                  <div>Brier <b>{train.variants.gbm.test_brier?.toFixed(4)}</b></div>
                  <div>{train.variants.gbm.iterations} trees · threshold {train.variants.gbm.threshold.toFixed(2)}</div>
                  {train.variants["gbm-pure"] && <div className="dim">without engine features: PR-AUC {train.variants["gbm-pure"].test_auc_pr?.toFixed(3)}</div>}
                </div>
              </div>
            </div>
          )}
          {train?.variants?.gbm && (
            <div className="panel">
              <div className="panel-h">What the learned model looks at · gain importance</div>
              <div className="panel-b">
                <Bars items={train.variants.gbm.importance.slice(0, 10).map(([f, v]: [string, number]) => ({ label: f.replace(/_/g, " "), v, color: "var(--ai)" }))} max={train.variants.gbm.importance[0][1]} fmt={(v) => (v / train.variants.gbm.importance.reduce((a: number, b: any) => a + b[1], 0) * 100).toFixed(0) + "%"} />
              </div>
            </div>
          )}
        </div>
      </div>

      {(e.llmVariants ?? []).length > 0 && (
        <div className="panel" style={{ marginTop: 18 }}>
          <div className="panel-h">LLM race engineer · same decision points, every strategist</div>
          <div className="scroll">
            <table className="t">
              <thead><tr><th>Sample</th><th className="n">LLM F1</th><th className="n">Learned model F1</th><th className="n">Engine F1</th><th className="n">Hybrid F1</th><th className="n">Agrees w/ learned</th><th className="n">Tools / call</th><th className="n">Median</th><th className="n">p90</th><th className="n">Fallbacks</th></tr></thead>
              <tbody>{e.llmVariants.map((v: any) => (
                <tr key={v.prefer}><td>{v.label} · n={v.n} ({v.positives} stops)</td><td className="n"><b>{v.f1.toFixed(3)}</b></td><td className="n">{v.gbmF1.toFixed(3)}</td><td className="n">{v.engineF1.toFixed(3)}</td><td className="n">{v.hybridF1?.toFixed(3)}</td><td className="n">{pct(v.agreeGbm)}</td><td className="n">{v.meanTools.toFixed(1)}</td><td className="n">{(v.medianMs / 1000).toFixed(1)}s</td><td className="n">{(v.p90Ms / 1000).toFixed(1)}s</td><td className="n">{v.fallbacks}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <div className="panel-b prose" style={{ maxWidth: "none", fontSize: 14 }}>
            <p>Each decision point (40% are laps right before a real stop, 60% random laps without one) was sent to the deployed agent with the cache off; the other strategists were scored on exactly the same points. <b>Read:</b> on these samples the LLM agent is roughly as accurate as the specialised models — not better — while being ~10,000× slower (seconds vs. sub-millisecond). It mostly follows its tools. Its value is the radio call and the reasoning, which is why the per-lap decisions in the product come from the learned model, and the LLM speaks on big moments. Samples are small: treat differences under ~0.1 F1 as noise.</p>
          </div>
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", marginTop: 18 }}>
        <div className="panel">
          <div className="panel-h">Misses & false alarms · open them in the replay</div>
          <div className="panel-b scroll" style={{ maxHeight: 360, display: "grid", gap: 4 }}>
            {(e.examples?.gbm ?? []).slice(0, 60).map((x: any, i: number) => (
              <Link key={i} to={`/watch/${x.race}?driver=${x.code}&lap=${x.lap}`} style={{ fontSize: 14.5, display: "flex", gap: 10, color: "var(--muted)", alignItems: "center" }}>
                <span className={`tag ${x.kind === "miss" ? "red" : "amber"}`} style={{ height: 18 }}>{x.kind === "miss" ? "MISSED" : "FALSE"}</span>
                <span>{e.testRaces.find((r: any) => r.id === x.race)?.name ?? x.race}</span><span style={{ color: "var(--text)" }}>{x.code}</span><span>lap {x.lap}</span>{x.cat && <span className="dim">{x.cat}</span>}
              </Link>
            ))}
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">Caveats — read before quoting a number</div>
          <div className="panel-b prose" style={{ fontSize: 14 }}>
            <p><b>Teams aren't ground truth.</b> A "false alarm" can be a better call than the team made; a "miss" can be a stop forced by damage or a penalty the data can't see. Shadow-mode numbers measure agreement.</p>
            <p><b>The judge is a model.</b> Closed-loop gains come from a hindsight tyre model (two-way fixed effects, fitted on that race) that ignores traffic, tyre allocation and safety-car gap compression, so it is optimistic about strategies that differ from reality. Treat ± a few seconds as noise. The real team's strategy scores 0 by construction.</p>
            <p><b>Labels are messy.</b> OpenF1 stints contain artefacts (one-lap "stints", red-flag tyre changes); the pipeline only counts tyre changes backed by a pit-lane record and treats red-flag changes as free.</p>
            <p><b>Small test set.</b> One season. Confidence intervals are wide; differences of a few points of F1 aren't significant.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const LAB_CSS = `
.lab-defs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 30px 0 0; border-top: 3px solid var(--text); }
.lab-defs > div { padding: 14px 18px 14px 0; }
.lab-defs > div + div { padding-left: 18px; border-left: 1px solid var(--line-2); }
.lab-defs dt { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 22px; display: flex; gap: 8px; align-items: center; }
.lab-defs dd { margin: 2px 0 0; color: var(--muted); }
.b1lab { margin-top: 56px; scroll-margin-top: 80px; }
.b1lab-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; align-items: end; margin-bottom: 22px; }
.b1lab-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
.arch { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.arch > span { display: grid; padding: 8px 10px; border: 1.5px solid var(--text); font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 18px; line-height: 1.1; }
.arch > span small { font-family: var(--ui); font-weight: 400; font-size: 12.5px; color: var(--muted); }
.arch > span.two { background: var(--board); color: var(--board-ink); border-color: var(--board); }
.arch > span.two small { color: #aab0ba; margin-bottom: 4px; }
.arch i { font-style: normal; font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 20px; }
@media (max-width: 1100px) { .b1lab-grid { grid-template-columns: 1fr 1fr; } }
@media (max-width: 760px) { .lab-defs, .b1lab-h, .b1lab-grid { grid-template-columns: 1fr; } .lab-defs > div + div { padding-left: 0; border-left: 0; border-top: 1px solid var(--line-2); } }
`;
