// Race pack schema — produced by pipeline/build_packs.py, consumed everywhere.

export type Compound = "S" | "M" | "H" | "I" | "W" | "U";
export type TrackStatus = "G" | "S" | "V" | "R";

export interface TyreCoef { off: number; lin: number; quad: number; n?: number }
export interface TyreModel {
  fuel: number;
  base?: number;
  compounds: Partial<Record<Compound, TyreCoef>>;
  resid_sd?: number;
}

export interface CarResult {
  pos: number | null; laps: number | null; dnf: boolean; dns: boolean; dsq: boolean;
  time: number | null; gap: number | string | null; pts: number | null;
}

export interface Car {
  n: number; code: string; name: string; team: string; color: string; img?: string | null;
  grid?: number | null;
  /** seconds since race start at the end of each lap (index = lap-1) */
  x: (number | null)[];
  lt: (number | null)[];
  pos: (number | null)[];
  cmp: (Compound | null)[];
  age: (number | null)[];
  stint: (number | null)[];
  /** in-lap marker: 1 strategic stop, 2 free red-flag tyre change, 3 pit pass without tyres (penalty) */
  pit: number[];
  pits: { lap: number; lane: number | null; stop: number | null }[];
  result: CarResult;
}

export interface RcMsg { t: number; lap: number | null; cat: string; flag: string | null; msg: string; d: number | null }

export interface RacePack {
  v: number; id: number; year: number; round: number; name: string; official?: string;
  circuit: string; location: string; country: string; cc: string; date: string;
  laps: number;
  status: string;
  weather: [number | null, number | null, number][];
  lead: number[];
  medLap: number;
  pitLoss: number;
  pitLossSC: number;
  judge: TyreModel | null;
  /** pre-race knowledge only: last season's model at this circuit, else season priors */
  prior: TyreModel;
  cars: Car[];
  rc: RcMsg[];
  track: [number, number][];
}

export interface RaceIndexEntry {
  id: number; year: number; round: number; name: string; circuit: string; country: string; cc: string;
  date: string; laps: number; winner: { code: string; team: string; color: string } | null;
  sc: number; vsc: number; red: boolean; wet: boolean; stops: number | null; pitLoss: number;
  track: [number, number][];
}

export const DRY: Compound[] = ["S", "M", "H"];
export const COMPOUND_NAME: Record<Compound, string> = {
  S: "Soft", M: "Medium", H: "Hard", I: "Intermediate", W: "Wet", U: "Unknown",
};
export const COMPOUND_COLOR: Record<Compound, string> = {
  S: "#FF3B3B", M: "#FFD12E", H: "#F2F2F2", I: "#39D353", W: "#3B8BFF", U: "#7A808A",
};
