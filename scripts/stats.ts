// Corpus statistics for the case-study page, computed from the shipped race packs.
import { readFileSync, writeFileSync } from "node:fs";
import type { RaceIndexEntry, RacePack } from "../src/shared/types";

const idx: RaceIndexEntry[] = JSON.parse(readFileSync("public/data/index.json", "utf8"));
let carLaps = 0, stops = 0, redFlagChanges = 0, penaltyPasses = 0, scLaps = 0, vscLaps = 0, redLaps = 0, wetRaces = 0, rcMessages = 0, bytes = 0;
const drivers = new Set<string>();
for (const r of idx) {
  const raw = readFileSync(`public/data/races/${r.id}.json`, "utf8");
  bytes += raw.length;
  const p: RacePack = JSON.parse(raw);
  for (const c of p.cars) {
    drivers.add(c.code);
    carLaps += c.x.filter((v) => v != null).length;
    for (const k of c.pit) { if (k === 1) stops++; else if (k === 2) redFlagChanges++; else if (k === 3) penaltyPasses++; }
  }
  for (const s of p.status) { if (s === "S") scLaps++; else if (s === "V") vscLaps++; else if (s === "R") redLaps++; }
  if (r.wet) wetRaces++;
  rcMessages += p.rc.length;
}
const years = [...new Set(idx.map((r) => r.year))].sort();
const out = { races: idx.length, years, carLaps, stops, redFlagChanges, penaltyPasses, scLaps, vscLaps, redLaps, wetRaces, rcMessages, drivers: drivers.size, avgPackKB: Math.round(bytes / idx.length / 1024) };
writeFileSync("public/data/stats.json", JSON.stringify(out));
console.log(out);
