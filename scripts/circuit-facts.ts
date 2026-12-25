// Facts for the Circuits page: npx tsx scripts/circuit-facts.ts
// Height comes from the circuit models, stops and safety cars from the races,
// overtaking from the race simulator's own fit. Lengths are the official ones.
import { readFileSync, writeFileSync } from "node:fs";
import type { RaceIndexEntry } from "../src/shared/types";
import { SITES, siteFor } from "../src/client/three/circuits/sites";

const json = <T,>(f: string) => JSON.parse(readFileSync(f, "utf8")) as T, mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const KM: Record<string, number> = { melbourne: 5.278, shanghai: 5.451, suzuka: 5.807, miami: 5.412, montreal: 4.361, monaco: 3.337, catalunya: 4.657, madrid: 5.414, spielberg: 4.318, silverstone: 5.891, spa: 7.004, hungaroring: 4.381, zandvoort: 4.259, monza: 5.793, baku: 6.003, singapore: 4.94, austin: 5.513, mexico: 4.304, interlagos: 4.309, vegas: 6.201, lusail: 5.419, yas: 5.281, sakhir: 5.412, jeddah: 6.174, sepang: 5.543, imola: 4.909 };
const idx = json<RaceIndexEntry[]>("public/data/index.json"), passing = json<{ circuits: Record<string, [number, number]> }>("public/data/model/race.json").circuits, by = new Map<string, RaceIndexEntry[]>();
for (const r of idx) by.set(r.circuit, [...(by.get(r.circuit) ?? []), r]);
const out = [...by].map(([circuit, races]) => {
  const s = siteFor(circuit), f = json<{ alt: number[] }>(`public/data/circuits/${s.key}.json`), alt = f.alt.map((v) => v / 20), lo = Math.min(...alt), N = 120, p = passing[circuit], last = [...races].sort((a, b) => b.date.localeCompare(a.date))[0];
  return {
    key: s.key, circuit, title: s.title, country: last.country, night: s.mood === "night" || s.mood === "dusk", km: KM[s.key], climb: Math.round(Math.max(...alt) - lo), alt: Array.from({ length: N }, (_, i) => +(alt[Math.round((i / N) * alt.length)] - lo).toFixed(1)),
    race: last.id, year: last.year, round: last.round, laps: last.laps, winner: last.winner, races: races.length, safety: races.filter((r) => r.sc > 0 || r.red).length, stops: +mean(races.map((r) => r.stops)).toFixed(1), pit: +mean(races.map((r) => r.pitLoss)).toFixed(1), passing: p ? +(p[0] / p[1]).toFixed(2) : null,
  };
}).sort((a, b) => b.year - a.year || a.round - b.round);
if (out.length !== SITES.length || out.some((c) => !c.km)) throw new Error("a circuit is missing");
writeFileSync("public/data/circuits.json", JSON.stringify(out)); console.log(out.length, "circuits"); console.table(out.map(({ alt, winner, ...c }) => ({ ...c, title: c.title.slice(0, 22), winner: winner?.code })));
