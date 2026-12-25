// LightGBM on BOX-1 v2's inputs, as a strategist: the fairest thing to compare it with. Not used on the site.
import type { Decider } from "../src/shared/deciders";
import { CAR_FEATURES, type Grid, gridAt } from "../src/shared/grid";
import { type GbmModel, predict } from "../src/shared/gbm";
import type { RacePack } from "../src/shared/types";

export function gridTrees(m: GbmModel): Decider {
  const memo = new WeakMap<RacePack, Map<number, Grid>>(), F = CAR_FEATURES.length, wrong = CAR_FEATURES.indexOf("wrong_tyre"), must = CAR_FEATURES.indexOf("must_change");
  return {
    id: "trees-v2", label: "Decision trees with BOX-1 v2's inputs", kind: "ml",
    call(pack, lap, ci, tyres, virt) {
      let r = memo.get(pack); if (!r) memo.set(pack, (r = new Map()));
      let g = virt ? undefined : r.get(lap); if (!g) { g = gridAt(pack, lap, tyres, virt); if (!virt) r.set(lap, g); }
      const i = g.ci.indexOf(ci); if (i < 0) return { box: false, compound: "M", p: 0 };
      const x = Array.from(g.x.subarray(i * F, (i + 1) * F)), p = predict(m, x), left = pack.laps - lap;
      return { box: p >= m.threshold || (x[wrong] > 0.4 && left > 1) || (!!x[must] && left <= 3), compound: "H", p };
    },
  };
}
