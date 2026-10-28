// Tiny evaluator for the LightGBM ensemble exported by pipeline/train.py.
// Node layout: [feature, threshold, left, right, leafValue, defaultLeft]; feature -1 = leaf.

export interface GbmModel {
  name: string; features: string[]; threshold: number; trees: number[][][];
  trained_on?: string; iterations?: number;
}

export function predictRaw(m: GbmModel, x: number[]): number {
  let s = 0;
  for (const t of m.trees) {
    let i = 0;
    for (;;) {
      const n = t[i];
      if (n[0] < 0) { s += n[4]; break; }
      const v = x[n[0]];
      i = v == null || Number.isNaN(v) ? (n[5] ? n[2] : n[3]) : v <= n[1] ? n[2] : n[3];
    }
  }
  return s;
}

export function predict(m: GbmModel, x: number[]): number {
  return 1 / (1 + Math.exp(-predictRaw(m, x)));
}

/** Map a full feature vector (in FEATURES order) onto the model's own feature list. */
export function project(m: GbmModel, all: readonly string[], x: number[]): number[] {
  return m.features.map((f) => x[all.indexOf(f)]);
}
