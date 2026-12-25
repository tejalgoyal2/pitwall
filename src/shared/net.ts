// The one kind of network layer everything here uses, with no dependencies.
//
// Raw numbers go in badly: "tyres 24 laps old" should mean something different
// from 12, not just twice as much. So each input is also cut into a few ranges
// at the quantiles seen in training, and each range gets its own slope. That
// makes the first layer a sum of bent lines, one per input, which can be read
// from a table.

/** First layer over raw inputs, then plain dense layers. ReLU between, none at the end. */
export interface Dense { mu: number[]; sd: number[]; knots: (number[] | null)[]; W0: number[][]; b0: number[]; layers: { W: number[][]; b: number[] }[] }

interface Compiled {
  h: number; f: number; k: (Float64Array | null)[]; /** per input and range: value at its start, slope */ at: Float64Array[]; slope: Float64Array[];
  lo: Float64Array; hi: Float64Array; b0: Float64Array; layers: { W: Float64Array; b: Float64Array; i: number; o: number }[]; buf: Float64Array[];
}
const cache = new WeakMap<Dense, Compiled>();

function compile(m: Dense): Compiled {
  let c = cache.get(m);
  if (c) return c;
  const f = m.mu.length, h = m.b0.length, b0 = Float64Array.from(m.b0), k: Compiled["k"] = [], at: Float64Array[] = [], slope: Float64Array[] = [], lo = new Float64Array(f), hi = new Float64Array(f);
  let row = f; // W0 holds one row per raw input, then one per range
  for (let i = 0; i < f; i++) {
    lo[i] = m.mu[i] - 6 * m.sd[i]; hi[i] = m.mu[i] + 6 * m.sd[i];
    const kn = m.knots[i], raw = m.W0[i], scale = (kn || m.knots.some(Boolean) ? 0.5 : 1) / m.sd[i];
    // breakpoints: the clip limits and the knots between them
    const pts = [lo[i], ...(kn ?? []).filter((v) => v > lo[i] && v < hi[i]), hi[i]], P = pts.length - 1, a = new Float64Array(P * h), s = new Float64Array(P * h), r = row;
    const value = (x: number, j: number) => { let v = (x - m.mu[i]) * scale * raw[j]; if (kn) for (let q = 0; q + 1 < kn.length; q++) v += (Math.max(0, Math.min(1, (x - kn[q]) / (kn[q + 1] - kn[q]))) - 0.5) * m.W0[r + q][j]; return v; };
    for (let q = 0; q < P; q++) for (let j = 0; j < h; j++) { const u = value(pts[q], j), w = value(pts[q + 1], j); s[q * h + j] = (w - u) / (pts[q + 1] - pts[q]); a[q * h + j] = u; }
    k.push(Float64Array.from(pts)); at.push(a); slope.push(s);
    if (kn) row += kn.length - 1;
  }
  const layers = m.layers.map((l) => ({ W: Float64Array.from(l.W.flat()), b: Float64Array.from(l.b), i: l.W.length, o: l.b.length }));
  c = { h, f, k, at, slope, lo, hi, b0, layers, buf: [new Float64Array(h), ...m.layers.map((l) => new Float64Array(l.b.length))] };
  cache.set(m, c);
  return c;
}

/** First layer only, before the ReLU. `x` may start at an offset, so a whole grid can live in one array. */
export function embed(m: Dense, x: Float64Array, off: number, out: Float64Array, to = 0) {
  const c = compile(m), h = c.h;
  for (let j = 0; j < h; j++) out[to + j] = c.b0[j];
  for (let i = 0; i < c.f; i++) {
    let v = x[off + i]; v = v < c.lo[i] ? c.lo[i] : v > c.hi[i] ? c.hi[i] : v;
    const k = c.k[i]!; let q = 0; while (q < k.length - 2 && v >= k[q + 1]) q++;
    const d = v - k[q], a = c.at[i], s = c.slope[i], o = q * h;
    for (let j = 0; j < h; j++) out[to + j] += a[o + j] + d * s[o + j];
  }
}

/** The first layer again, with each input's share kept apart: out[group[i]] collects input i. For explanations. */
export function embedParts(m: Dense, x: Float64Array, off: number, group: number[], out: Float64Array) {
  const c = compile(m), h = c.h;
  for (let i = 0; i < c.f; i++) {
    let v = x[off + i]; v = v < c.lo[i] ? c.lo[i] : v > c.hi[i] ? c.hi[i] : v;
    const k = c.k[i]!; let q = 0; while (q < k.length - 2 && v >= k[q + 1]) q++;
    const d = v - k[q], o = q * h, g = group[i] * h;
    for (let j = 0; j < h; j++) out[g + j] += c.at[i][o + j] + d * c.slope[i][o + j];
  }
}

/** Dense layers after the first, on a vector that has already been through ReLU. */
export function tail(m: Dense, h: Float64Array, out: Float64Array) {
  const c = compile(m); let a = h;
  c.layers.forEach((l, n) => {
    const z = n === c.layers.length - 1 ? out : c.buf[n + 1], O = l.o;
    for (let j = 0; j < O; j++) z[j] = l.b[j];
    for (let i = 0; i < l.i; i++) { const v = a[i]; if (v === 0) continue; const r = i * O; for (let j = 0; j < O; j++) z[j] += v * l.W[r + j]; }
    if (n < c.layers.length - 1) for (let j = 0; j < O; j++) if (z[j] < 0) z[j] = 0;
    a = z;
  });
}

/** The whole network on one row of raw inputs. */
export function evalNet(m: Dense, x: Float64Array, out: Float64Array, off = 0) {
  const h = compile(m).buf[0];
  embed(m, x, off, h);
  for (let j = 0; j < h.length; j++) if (h[j] < 0) h[j] = 0;
  tail(m, h, out);
}

export const params = (m: Dense) => m.b0.length + m.W0.length * m.b0.length + m.layers.reduce((s, l) => s + l.b.length * (l.W.length + 1), 0);
