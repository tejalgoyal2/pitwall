// BOX-1: Pit Wall's own decision-only model (trained by pipeline/train_box1.py).
// Same idea as TypeSafe's Jev: typed multiple-choice answers with calibrated
// probabilities, no text. Two heads on one small MLP:
//   pit_call  box | stay           compound  S | M | H | I | W
// ~2.8k parameters, so it runs in the browser in microseconds.
import type { Compound } from "./types";

export interface Box1Model {
  name: string; version: number; trained_on: string; features: string[]; compounds: Compound[];
  fill: number[]; mu: number[]; sd: number[];
  W1: number[][]; b1: number[]; W2: number[][]; b2: number[];
  Wp: number[]; bp: number; Wc: number[][]; bc: number[];
  Tp: number; Tc: number; threshold: number;
}

export interface Box1Answer { pBox: number; box: boolean; compound: Record<Compound, number>; best: Compound }

function dense(x: number[], W: number[][], b: number[]): number[] {
  const out = b.slice();
  for (let i = 0; i < x.length; i++) {
    const xi = x[i], row = W[i];
    if (xi) for (let j = 0; j < out.length; j++) out[j] += xi * row[j];
  }
  for (let j = 0; j < out.length; j++) if (out[j] < 0) out[j] = 0;
  return out;
}

/** `x` is a full feature vector in FEATURES order; `allowed` masks compounds that are not legal or not sensible. */
export function box1(m: Box1Model, all: readonly string[], x: number[], allowed?: Compound[]): Box1Answer {
  const z = m.features.map((f, i) => {
    let v = x[all.indexOf(f)];
    if (v == null || Number.isNaN(v)) v = m.fill[i];
    return Math.max(-6, Math.min(6, (v - m.mu[i]) / m.sd[i]));
  });
  const h = dense(dense(z, m.W1, m.b1), m.W2, m.b2);
  let zp = m.bp;
  for (let j = 0; j < h.length; j++) zp += h[j] * m.Wp[j];
  const pBox = 1 / (1 + Math.exp(-zp / m.Tp));
  const zc = m.bc.map((b, k) => h.reduce((s, hj, j) => s + hj * m.Wc[j][k], b) / m.Tc);
  const ok = m.compounds.map((c) => !allowed || allowed.includes(c));
  const mx = Math.max(...zc.filter((_, k) => ok[k]));
  const e = zc.map((v, k) => (ok[k] ? Math.exp(v - mx) : 0));
  const sum = e.reduce((a, b) => a + b, 0) || 1;
  const compound = Object.fromEntries(m.compounds.map((c, k) => [c, e[k] / sum])) as Record<Compound, number>;
  const best = m.compounds.reduce((a, c) => (compound[c] > compound[a] ? c : a), m.compounds.find((_, k) => ok[k]) ?? "M");
  return { pBox, box: pBox >= m.threshold, compound, best };
}

/** The same forward pass, keeping every layer: what the "inside BOX-1" drawing shows. */
export function box1Trace(m: Box1Model, all: readonly string[], x: number[], allowed?: Compound[]) {
  const z = m.features.map((f, i) => { let v = x[all.indexOf(f)]; if (v == null || Number.isNaN(v)) v = m.fill[i]; return Math.max(-6, Math.min(6, (v - m.mu[i]) / m.sd[i])); });
  const h1 = dense(z, m.W1, m.b1), h2 = dense(h1, m.W2, m.b2);
  return { z, h1, h2, answer: box1(m, all, x, allowed) };
}
