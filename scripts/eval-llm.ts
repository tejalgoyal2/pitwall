// Evaluate the deployed LLM race engineer on a stratified sample of held-out
// decision points, and score the other strategists on the *same* sample.
//
//   npx tsx scripts/eval-llm.ts [n=80] [model=@cf/meta/llama-3.1-8b-instruct-fast] [base=https://pitwall.tgoyal.me]
//
// The site allows 12 engineer requests a minute per visitor, so this paces itself.
// Free-tier friendly: Workers AI gives 10k neurons/day, so n stays small.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import type { RacePack } from "../src/shared/types";
import { liveTyreModel } from "../src/shared/tyre";
import { engineDecider, gbmDecider, hybridDecider } from "../src/shared/deciders";
import type { GbmModel } from "../src/shared/gbm";

const n = Number(process.argv[2] ?? 80);
const prefer = process.argv[3] ?? "@cf/meta/llama-3.1-8b-instruct-fast";
const base = process.argv[4] ?? "https://pitwall.tgoyal.me";
const out = process.argv[5] ?? "data/ml/llm_eval.json";

let seed = 20261027;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

const packs: RacePack[] = readdirSync("public/data/races").map((f) => JSON.parse(readFileSync(`public/data/races/${f}`, "utf8"))).filter((p) => p.year === 2026);
const pos: { pack: RacePack; ci: number; lap: number }[] = [], neg: typeof pos = [];
for (const pack of packs) pack.cars.forEach((car, ci) => {
  const last = car.x.findLastIndex((x) => x != null) + 1;
  for (let L = 3; L <= Math.min(last - 2, pack.laps - 3); L++) {
    if (car.pit[L] === 1) pos.push({ pack, ci, lap: L });
    else if (car.pit[L - 1] !== 1 && car.pit[L + 1] !== 1 && car.pit[L] === 0) neg.push({ pack, ci, lap: L });
  }
});
const pick = <T,>(a: T[], k: number) => { const c = [...a]; const o: T[] = []; while (o.length < k && c.length) o.push(c.splice(Math.floor(rnd() * c.length), 1)[0]); return o; };
const nPos = Math.round(n * 0.4);
const sample = [...pick(pos, nPos).map((x) => ({ ...x, y: 1 })), ...pick(neg, n - nPos).map((x) => ({ ...x, y: 0 }))];

const gbm = JSON.parse(readFileSync("public/data/model/gbm.json", "utf8")) as GbmModel;
const local = { gbm: gbmDecider(gbm), engine: engineDecider(), hybrid: hybridDecider(gbm) };

interface Row { race: number; code: string; lap: number; y: number; llm: string | null; cmp: string | null; truthCmp: string | null; source?: string; model?: string; ms?: number; tools?: number; radio?: string; gbm: boolean; engine: boolean; hybrid: boolean; err?: string }
const rows: Row[] = [];

async function one(s: (typeof sample)[number]) {
  const car = s.pack.cars[s.ci];
  const m = liveTyreModel(s.pack, s.lap);
  const r: Row = {
    race: s.pack.id, code: car.code, lap: s.lap, y: s.y, llm: null, cmp: null, truthCmp: s.y ? (car.cmp[s.lap + 1] ?? null) : null,
    gbm: local.gbm.call(s.pack, s.lap, s.ci, m).box, engine: local.engine.call(s.pack, s.lap, s.ci, m).box, hybrid: local.hybrid.call(s.pack, s.lap, s.ci, m).box,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const t = Date.now();
      const res = await fetch(`${base}/api/engineer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race_id: s.pack.id, lap: s.lap, driver: car.code, prefer }) });
      const j: any = await res.json();
      if (!res.ok) throw new Error(j.error ?? res.status);
      Object.assign(r, { llm: j.call, cmp: j.compound, source: j.source, model: j.model, ms: Date.now() - t, tools: (j.trace ?? []).filter((x: any) => x.kind === "tool").length - 1, radio: j.radio });
      break;
    } catch (e) { r.err = String(e); }
  }
  rows.push(r);
  process.stdout.write(r.llm ? (r.llm === "BOX" ? (r.y ? "#" : "b") : r.y ? "x" : ".") : "!");
}

const queue = [...sample];
await Promise.all([0, 1].map(async () => { while (queue.length) { const slot = new Promise((r) => setTimeout(r, 11_000)); await one(queue.shift()!); await slot; } }));
console.log();

const ok = rows.filter((r) => r.llm);
const f1 = (pred: (r: Row) => boolean, set = ok) => {
  const tp = set.filter((r) => pred(r) && r.y).length, fp = set.filter((r) => pred(r) && !r.y).length, fn = set.filter((r) => !pred(r) && r.y).length;
  const p = tp + fp ? tp / (tp + fp) : 0, rc = tp + fn ? tp / (tp + fn) : 0;
  return { precision: p, recall: rc, f1: p + rc ? (2 * p * rc) / (p + rc) : 0 };
};
const llmAgg = f1((r) => r.llm === "BOX");
const ms = ok.map((r) => r.ms!).sort((a, b) => a - b);
const models: Record<string, number> = {};
ok.forEach((r) => { const k = r.source === "llm" ? r.model ?? "?" : "fallback"; models[k] = (models[k] ?? 0) + 1; });
const matched = ok.filter((r) => r.y && r.llm === "BOX" && r.cmp && r.truthCmp);
const result = {
  generated: new Date().toISOString(), n: ok.length, positives: ok.filter((r) => r.y).length, prefer, base,
  ...llmAgg,
  gbmF1: f1((r) => r.gbm).f1, engineF1: f1((r) => r.engine).f1, hybridF1: f1((r) => r.hybrid).f1,
  gbm: f1((r) => r.gbm), engine: f1((r) => r.engine), hybrid: f1((r) => r.hybrid),
  agreeGbm: ok.filter((r) => (r.llm === "BOX") === r.gbm).length / Math.max(1, ok.length),
  agreeEngine: ok.filter((r) => (r.llm === "BOX") === r.engine).length / Math.max(1, ok.length),
  compoundAcc: matched.length ? matched.filter((r) => r.cmp === r.truthCmp).length / matched.length : null,
  medianMs: ms[Math.floor(ms.length / 2)] ?? null, p90Ms: ms[Math.floor(ms.length * 0.9)] ?? null,
  meanTools: ok.reduce((a, r) => a + Math.max(0, r.tools ?? 0), 0) / Math.max(1, ok.length),
  fallbacks: ok.filter((r) => r.source !== "llm").length, errors: rows.length - ok.length, models,
  note: "Label: the team boxed at the end of the next lap (sampled 40% positives, so precision here is not comparable to the full-season table).",
  rows,
};
const prev = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null;
writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify({ ...result, rows: undefined }, null, 1));
if (prev) console.log("(overwrote previous run from", prev.generated, ")");
