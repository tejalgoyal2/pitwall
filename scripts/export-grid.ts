// Training data for BOX-1 v2: every lap of every race as one picture of the grid,
// built by the same gridAt() the site runs. Writes flat float32 files plus an index.
//   npx tsx scripts/export-grid.ts
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { Compound, RacePack } from "../src/shared/types";
import { CAR_FEATURES, type Grid, gridAt, PAIR_FEATURES, trackNow } from "../src/shared/grid";
import { liveTyreModel } from "../src/shared/tyre";
import { finalPlaces, nextStop } from "../src/shared/eval";
import { lastLapOf } from "../src/shared/state";

const dir = "public/data/races", MAX = 22, K = 12, CMP = "SMHIW";
const packs: RacePack[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
packs.sort((a, b) => a.date.localeCompare(b.date));
const F = CAR_FEATURES.length, G = PAIR_FEATURES.length;
// per car: car index, laps until the next real stop (0 = none seen), laps we could have seen one in, tyre fitted then, finishing order (0 = out of the reckoning), retired?, laps done in total
const LABELS = ["ci", "stop_in", "seen_for", "next_tyre", "finish", "dnf", "last_lap"];
const newSet = () => ({ x: [] as Float32Array[], pair: [] as Float32Array[], seen: [] as Uint8Array[], y: [] as Int16Array[] });
// `late` holds the same laps asked again when a safety car came out before the pit entry
const main = newSet(), late = newSet(), lateLaps: { race: number; lap: number }[] = [];
const meta: { id: number; first: number; rows: number }[] = [];
let rows = 0;
packs.forEach((pack, pi) => {
  const fin = finalPlaces(pack);
  const add = (to: ReturnType<typeof newSet>, g: Grid, L: number) => {
    const x = new Float32Array(MAX * F), p = new Float32Array(MAX * MAX * G), s = new Uint8Array(MAX * MAX), y = new Int16Array(MAX * LABELS.length).fill(-1);
    for (let i = 0; i < g.n; i++) {
      x.set(g.x.subarray(i * F, (i + 1) * F), i * F);
      p.set(g.pair.subarray(i * g.n * G, (i + 1) * g.n * G), i * MAX * G);
      s.set(g.seen.subarray(i * g.n, (i + 1) * g.n), i * MAX);
      const ci = g.ci[i], { result } = pack.cars[ci], { stop, seen, tyre } = nextStop(pack, ci, L, K);
      y.set([ci, stop, seen, tyre ? CMP.indexOf(tyre) : -1, fin[ci], +(result.dnf || !result.pos), lastLapOf(pack, ci)], i * LABELS.length);
    }
    to.x.push(x); to.pair.push(p); to.seen.push(s); to.y.push(y);
  };
  const first = rows;
  for (let L = 1; L <= pack.laps - 1; L++) {
    const tyres = liveTyreModel(pack, L), g = gridAt(pack, L, tyres);
    add(main, g, L); rows++;
    const t = g.state[0]?.x ?? 0, a = trackNow(pack, t, L), b = trackNow(pack, t, L, Infinity);
    if ((b.state === "S" || b.state === "V") && a.state !== b.state) { add(late, gridAt(pack, L, tyres, null, Infinity), L); lateLaps.push({ race: pi, lap: L }); }
  }
  meta.push({ id: pack.id, year: pack.year, name: pack.name, circuit: pack.circuit, date: pack.date, laps: pack.laps, first, rows: rows - first, cars: pack.cars.map((c) => c.code) } as (typeof meta)[number]);
});
mkdirSync("data/ml/grid", { recursive: true });
const put = (name: string, a: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }[]) => writeFileSync(`data/ml/grid/${name}.bin`, Buffer.concat(a.map((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength))));
for (const [n, d] of [["", main], ["late_", late]] as const) { put(`${n}x`, d.x); put(`${n}pair`, d.pair); put(`${n}seen`, d.seen); put(`${n}y`, d.y); }
// the live tyre model after every lap, for pipeline/fit_race.py
writeFileSync("data/ml/grid/tyres.json", JSON.stringify(Object.fromEntries(packs.map((p) => [p.id, Array.from({ length: p.laps }, (_, i) => { const m = liveTyreModel(p, i + 1); return ["S", "M", "H"].map((c) => { const k = m.compounds[c as Compound]!; return [k.off, k.lin, k.quad]; }); })]))));
writeFileSync("data/ml/grid/index.json", JSON.stringify({ rows, max: MAX, horizon: K, features: CAR_FEATURES, pair: PAIR_FEATURES, labels: LABELS, compounds: [...CMP], races: meta, late: lateLaps }));
console.log(`${packs.length} races, ${rows} laps, ${lateLaps.length} asked again under a new safety car, ${F} car features, ${G} pair features`);
