export interface Team { team: string; short: string; slug: string; drivers: { code: string; n: number; name: string }[] }
const d = (code: string, n: number, name: string) => ({ code, n, name });
/** The 2026 grid. */
export const TEAMS: Team[] = [
  { team: "McLaren", short: "McLaren", slug: "mclaren", drivers: [d("NOR", 1, "Lando Norris"), d("PIA", 81, "Oscar Piastri")] },
  { team: "Ferrari", short: "Ferrari", slug: "ferrari", drivers: [d("LEC", 16, "Charles Leclerc"), d("HAM", 44, "Lewis Hamilton")] },
  { team: "Mercedes", short: "Mercedes", slug: "mercedes", drivers: [d("ANT", 12, "Kimi Antonelli"), d("RUS", 63, "George Russell")] },
  { team: "Red Bull Racing", short: "Red Bull", slug: "red-bull", drivers: [d("VER", 3, "Max Verstappen"), d("HAD", 6, "Isack Hadjar")] },
  { team: "Audi", short: "Audi", slug: "audi", drivers: [d("BOR", 5, "Gabriel Bortoleto"), d("HUL", 27, "Nico Hülkenberg")] },
  { team: "Aston Martin", short: "Aston Martin", slug: "aston-martin", drivers: [d("ALO", 14, "Fernando Alonso"), d("STR", 18, "Lance Stroll")] },
  { team: "Racing Bulls", short: "Racing Bulls", slug: "racing-bulls", drivers: [d("LAW", 30, "Liam Lawson"), d("LIN", 41, "Arvid Lindblad")] },
  { team: "Cadillac", short: "Cadillac", slug: "cadillac", drivers: [d("PER", 11, "Sergio Pérez"), d("BOT", 77, "Valtteri Bottas")] },
  { team: "Williams", short: "Williams", slug: "williams", drivers: [d("ALB", 23, "Alexander Albon"), d("SAI", 55, "Carlos Sainz")] },
  { team: "Haas F1 Team", short: "Haas", slug: "haas", drivers: [d("OCO", 31, "Esteban Ocon"), d("BEA", 87, "Oliver Bearman")] },
  { team: "Alpine", short: "Alpine", slug: "alpine", drivers: [d("GAS", 10, "Pierre Gasly"), d("COL", 43, "Franco Colapinto")] },
];
export const shortTeam = (t: string) => t.replace(" F1 Team", "").replace(" Racing", "");
