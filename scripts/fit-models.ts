// Re-fit every pack's tyre models with the TS estimator, in date order:
//   prior = last visit to this circuit (hindsight fit), else median of the last 12 races
//   judge = hindsight fit of this race with a weak prior
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { Compound, RacePack, TyreModel } from "../src/shared/types";
import { fitTyreModel } from "../src/shared/fit";

const GLOBAL: TyreModel = { fuel: -0.06, compounds: {
  S: { off: 0, lin: 0.09, quad: 0.002 }, M: { off: 0.35, lin: 0.06, quad: 0.001 }, H: { off: 0.7, lin: 0.04, quad: 0.0005 },
  I: { off: 0, lin: 0.05, quad: 0.001 }, W: { off: 3, lin: 0.05, quad: 0.001 } } };
const dir = "public/data/races";
const packs: RacePack[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
packs.sort((a, b) => a.date.localeCompare(b.date));
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
packs.forEach((pack, i) => {
  const earlier = packs.slice(0, i);
  const same = earlier.filter((p) => p.circuit === pack.circuit && p.judge).at(-1);
  const pool = earlier.slice(-12).filter((p) => p.judge);
  const comp: TyreModel["compounds"] = {};
  let source = "global";
  for (const c of ["S", "M", "H", "I", "W"] as Compound[]) {
    const vals = pool.map((p) => p.judge!.compounds[c]).filter((v) => v && (v.n ?? 0) >= 30);
    const fromSame = same?.judge?.compounds[c];
    if (fromSame && (fromSame.n ?? 0) >= 30) { comp[c] = { off: fromSame.off, lin: fromSame.lin, quad: fromSame.quad }; source = `${same!.year} ${same!.name}`; }
    else if (vals.length >= 3) { comp[c] = { off: med(vals.map((v) => v!.off)), lin: med(vals.map((v) => v!.lin)), quad: med(vals.map((v) => v!.quad)) }; if (source === "global") source = "recent races"; }
    else comp[c] = { ...GLOBAL.compounds[c]! };
  }
  pack.prior = { fuel: GLOBAL.fuel, compounds: comp, ...( { source } as object) } as TyreModel;
  const j = fitTyreModel(pack, pack.prior, { strength: 0.15 });
  pack.judge = { fuel: j.fuel, compounds: j.compounds, resid_sd: j.resid_sd };
  writeFileSync(`${dir}/${pack.id}.json`, JSON.stringify(pack));
  const f = (c: Compound) => { const v = j.compounds[c]!; return `${c}:${v.off.toFixed(2)}/${v.lin.toFixed(3)}/${(v.quad * 1000).toFixed(2)}(${v.n})`; };
  console.log(pack.id, pack.year, pack.name.padEnd(26), f("S"), f("M"), f("H"), "sd", j.resid_sd, "rows", j.rows, "prior:", source);
});
