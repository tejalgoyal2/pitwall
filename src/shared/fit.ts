// Tyre-model estimator: two-way fixed effects ridge regression.
//
//   lapTime[d, L] = driver_d + lap_L + off[c] + lin[c]*age + quad[c]*age^2 + ε
//
// The lap fixed effect soaks up fuel burn, track evolution and conditions, so
// degradation is identified from cars on *different tyre ages on the same lap*
// (staggered stops), not from a car slowing over its stint — which is
// hopelessly confounded with fuel. Tyre terms are shrunk towards a prior
// (ridge with a non-zero target); the same estimator is used live (laps so far,
// strong prior) and in hindsight for the judge (whole race, weak prior).
import type { Compound, RacePack, TyreCoef, TyreModel } from "./types";
import { isClean } from "./tyre";

const COMPS: Compound[] = ["S", "M", "H", "I", "W"];

export interface FitOpts { upTo?: number; strength?: number }

function solve(A: Float64Array, b: Float64Array, n: number): Float64Array {
  // Cholesky would do; Gaussian elimination with partial pivoting is plenty here.
  const M = A.slice(), x = b.slice();
  for (let k = 0; k < n; k++) {
    let p = k, mx = Math.abs(M[k * n + k]);
    for (let i = k + 1; i < n; i++) { const v = Math.abs(M[i * n + k]); if (v > mx) { mx = v; p = i; } }
    if (mx < 1e-12) continue;
    if (p !== k) {
      for (let j = 0; j < n; j++) { const t = M[k * n + j]; M[k * n + j] = M[p * n + j]; M[p * n + j] = t; }
      const t = x[k]; x[k] = x[p]; x[p] = t;
    }
    const d = M[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = M[i * n + k] / d;
      if (f === 0) continue;
      for (let j = k; j < n; j++) M[i * n + j] -= f * M[k * n + j];
      x[i] -= f * x[k];
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    let s = x[k];
    for (let j = k + 1; j < n; j++) s -= M[k * n + j] * x[j];
    x[k] = Math.abs(M[k * n + k]) < 1e-12 ? 0 : s / M[k * n + k];
  }
  return x;
}

export function fitTyreModel(pack: RacePack, prior: TyreModel, opts: FitOpts = {}): TyreModel & { rows: number } {
  const upTo = opts.upTo ?? pack.laps;
  const k = opts.strength ?? 1;
  type Row = { d: number; L: number; c: Compound; a: number; y: number };
  const rows: Row[] = [];
  pack.cars.forEach((car, ci) => {
    for (let L = 2; L <= upTo; L++) {
      if (!isClean(pack, ci, L)) continue;
      const c = car.cmp[L - 1], a = car.age[L - 1];
      if (!c || c === "U" || a == null) continue;
      rows.push({ d: ci, L, c, a, y: car.lt[L - 1] as number });
    }
  });
  const pc = (c: Compound): TyreCoef => prior.compounds[c] ?? { off: 0.4, lin: 0.06, quad: 0.001 };
  const present = COMPS.filter((c) => rows.some((r) => r.c === c));
  if (rows.length < 40 || !present.length) {
    return { fuel: prior.fuel, compounds: Object.fromEntries(COMPS.map((c) => [c, { ...pc(c), n: 0 }])), rows: rows.length };
  }
  // ---- remove driver and lap effects with a few alternating passes, then ridge on tyre terms.
  // Equivalent to the full FE regression (Frisch–Waugh) but tiny and stable.
  const nd = pack.cars.length;
  const dEff = new Float64Array(nd), lEff = new Float64Array(upTo + 2);
  const ref = present[0];
  const nc = present.length;
  // tyre params: off (nc, ref fixed 0), lin (nc), quad (nc)
  const P = 3 * nc;
  let beta = new Float64Array(P);
  present.forEach((c, i) => { beta[i] = pc(c).off - pc(ref).off; beta[nc + i] = pc(c).lin; beta[2 * nc + i] = pc(c).quad * 100; });
  const ci = (c: Compound) => present.indexOf(c);
  const tyre = (r: Row) => { const i = ci(r.c); return beta[i] + beta[nc + i] * r.a + beta[2 * nc + i] * r.a * r.a / 100; };
  const feat = (r: Row) => { const v = new Float64Array(P); const i = ci(r.c); v[i] = 1; v[nc + i] = r.a; v[2 * nc + i] = r.a * r.a / 100; return v; };
  const X = rows.map(feat);
  const lam = [k * 30, k * 2500, k * 10000];
  for (let it = 0; it < 8; it++) {
    // 1) within-lap demeaning removes the lap effect exactly (Frisch–Waugh)
    const lapAcc: Map<number, { n: number; y: number; v: Float64Array }> = new Map();
    rows.forEach((r, j) => {
      const m = lapAcc.get(r.L) ?? { n: 0, y: 0, v: new Float64Array(P) };
      m.n++; m.y += r.y - dEff[r.d];
      for (let q = 0; q < P; q++) m.v[q] += X[j][q];
      lapAcc.set(r.L, m);
    });
    const A = new Float64Array(P * P), b = new Float64Array(P);
    rows.forEach((r, j) => {
      const m = lapAcc.get(r.L)!;
      if (m.n < 2) return;
      const yc = r.y - dEff[r.d] - m.y / m.n;
      const v = X[j].map((x, q) => x - m.v[q] / m.n);
      for (let p = 0; p < P; p++) { if (!v[p]) continue; b[p] += v[p] * yc; for (let q = 0; q < P; q++) A[p * P + q] += v[p] * v[q]; }
    });
    // 2) ridge towards the prior on the tyre terms
    for (let i = 0; i < nc; i++) {
      const c = present[i];
      const tgt = [pc(c).off - pc(ref).off, pc(c).lin, pc(c).quad * 100];
      for (let g = 0; g < 3; g++) {
        const j = g * nc + i;
        if (g === 0 && i === 0) { A[j * P + j] += 1e9; continue; } // reference compound offset = 0
        A[j * P + j] += lam[g];
        b[j] += lam[g] * tgt[g];
      }
    }
    beta = solve(A, b, P);
    for (let i = 0; i < nc; i++) {
      beta[nc + i] = Math.max(0, Math.min(0.5, beta[nc + i]));
      beta[2 * nc + i] = Math.max(0, Math.min(1.5, beta[2 * nc + i]));
    }
    // 3) lap effects, then driver effects, given the tyre terms
    const sl = new Float64Array(upTo + 2), nl = new Float64Array(upTo + 2);
    for (const r of rows) { sl[r.L] += r.y - dEff[r.d] - tyre(r); nl[r.L]++; }
    for (let L = 0; L < sl.length; L++) lEff[L] = nl[L] ? sl[L] / nl[L] : 0;
    const sd = new Float64Array(nd), nd_ = new Float64Array(nd);
    for (const r of rows) { sd[r.d] += r.y - lEff[r.L] - tyre(r); nd_[r.d]++; }
    for (let d = 0; d < nd; d++) dEff[d] = nd_[d] ? sd[d] / nd_[d] : 0;
    // keep driver effects mean-zero so the lap effect carries the level
    let mz = 0, cz = 0; for (let d = 0; d < nd; d++) if (nd_[d]) { mz += dEff[d]; cz++; }
    for (let d = 0; d < nd; d++) if (nd_[d]) dEff[d] -= mz / cz;
  }
  const out: TyreModel = { fuel: prior.fuel, compounds: {} };
  for (const c of COMPS) {
    const i = ci(c);
    if (i < 0) { out.compounds[c] = { ...pc(c), n: 0 }; continue; }
    out.compounds[c] = {
      off: +beta[i].toFixed(3), lin: +beta[nc + i].toFixed(4), quad: +(beta[2 * nc + i] / 100).toFixed(5),
      n: rows.filter((r) => r.c === c).length,
    };
  }
  // compounds not run in this race keep their prior gap to the reference compound
  for (const c of COMPS) if (!present.includes(c)) out.compounds[c] = { ...pc(c), off: +(pc(c).off - pc(ref).off + (out.compounds[ref]!.off)).toFixed(3), n: 0 };
  const mo = Math.min(...DRY_OFFS(out));
  for (const c of COMPS) out.compounds[c]!.off = +(out.compounds[c]!.off - mo).toFixed(3);
  // residual sd
  let ss = 0;
  for (const r of rows) { const e = r.y - dEff[r.d] - lEff[r.L] - tyre(r); ss += e * e; }
  out.resid_sd = +Math.sqrt(ss / rows.length).toFixed(3);
  return { ...out, rows: rows.length };
}

function DRY_OFFS(m: TyreModel): number[] {
  return (["S", "M", "H"] as Compound[]).map((c) => m.compounds[c]?.off ?? 0);
}
