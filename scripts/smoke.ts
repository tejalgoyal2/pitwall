import { readFileSync } from "node:fs";
import type { RacePack } from "../src/shared/types";
import { liveTyreModel } from "../src/shared/tyre";
import { decide } from "../src/shared/strategy";
import { simulate, realStrategy } from "../src/shared/sim";
const id = process.argv[2] ?? "11234";
const pack: RacePack = JSON.parse(readFileSync(`public/data/races/${id}.json`, "utf8"));
const codes = (process.argv[3] ?? "NOR,RUS,VER").split(",");
console.log(pack.name, pack.laps, "loss", pack.pitLoss, pack.status);
const t0 = Date.now();
for (const code of codes) {
  const ci = pack.cars.findIndex((c) => c.code === code);
  const car = pack.cars[ci];
  const real = realStrategy(pack, ci);
  let line = "";
  for (let L = 1; L < pack.laps - 1; L++) {
    const m = liveTyreModel(pack, L);
    const d = decide(pack, L, ci, m);
    const act = car.pit[L] ? "P" : ".";
    line += d.call === "BOX" ? (act === "P" ? "#" : "b") : act === "P" ? "P" : "·";
  }
  console.log(code.padEnd(4), line, JSON.stringify(real.stops), "res", car.result.pos);
  const sim = simulate(pack, ci, real);
  console.log("  sim(real) delta", sim.delta.toFixed(2), "pos", sim.finishPos);
}
const m = liveTyreModel(pack, 30);
console.log("live@30", JSON.stringify(m.compounds));
console.log("judge", JSON.stringify(pack.judge?.compounds));
console.log("prior", JSON.stringify(pack.prior));
console.log("ms", Date.now() - t0);
