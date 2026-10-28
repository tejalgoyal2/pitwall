// Export (features, label) rows for every car on every lap of every race pack.
// Uses the exact same `features()` as production — no train/serve skew.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import type { RacePack } from "../src/shared/types";
import { liveTyreModel } from "../src/shared/tyre";
import { features, label, FEATURES } from "../src/shared/features";
import { snapshot } from "../src/shared/state";
import { stopCategory } from "../src/shared/eval";

const dir = "public/data/races";
const out: string[] = [["race", "year", "lap", "car", "code", "y", "cat", ...FEATURES].join(",")];
let n = 0;
for (const f of readdirSync(dir).sort()) {
  const pack: RacePack = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  for (let L = 1; L <= pack.laps - 2; L++) {
    const m = liveTyreModel(pack, L);
    const snap = snapshot(pack, L);
    pack.cars.forEach((car, ci) => {
      const r = features(pack, L, ci, m, null, snap);
      if (!r) return;
      const y = label(pack, L, ci);
      // drop stops that are really retirements
      const last = car.x.findLastIndex((x) => x != null) + 1;
      if (y && car.result.dnf && last <= L + 2) return;
      const cat = y ? stopCategory(pack, ci, L + 1) : "";
      out.push([pack.id, pack.year, L, car.n, car.code, y, cat, ...r.x.map((v) => +v.toFixed(4))].join(","));
      n++;
    });
  }
  process.stdout.write(`${pack.id} `);
}
mkdirSync("data/ml", { recursive: true });
writeFileSync("data/ml/features.csv", out.join("\n"));
console.log(`\n${n} rows`);
