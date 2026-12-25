// Three real decisions, playable in a few seconds. Every number here is from the
// race data, the simulator or BOX-1; test/calls.test.ts re-derives them.
import type { Compound } from "../shared/types";

export interface HomeCall {
  race: number; code: string; n: number; team: string; driver: string; year: number; place: string; lap: number; laps: number;
  /** the tyre on the car, and the one a stop would fit */ on: Compound; age: number; fit: Compound;
  /** what's going on, in a sentence or two */ ask: string;
  /** where the car stands, in a few words */ place_now: [label: string, value: string];
  /** seconds a stop costs now, and on a normal lap */ cost: number; usual: number;
  /** what each button gets you */ if_pit: string; if_stay: string;
  right: "pit" | "stay"; team_did: "pit" | "stay";
  /** BOX-1's answer, computed live on the page and checked in the test */ box1: "pit" | "stay";
  win: string; miss: string; story: string;
}

export const CALLS: HomeCall[] = [
  {
    race: 11377, code: "RUS", n: 63, team: "Mercedes", driver: "George Russell", year: 2026, place: "Baku", lap: 31, laps: 51, on: "M", age: 32, fit: "S",
    ask: "You're running George Russell's race in Baku. He's leading comfortably, and then the safety car comes out.",
    place_now: ["Lead", "11 seconds"], cost: 10, usual: 19, if_pit: "New tyres, lose 10 seconds", if_stay: "Keep the lead on old tyres",
    right: "pit", team_did: "pit", box1: "pit",
    win: "Same call as Mercedes", miss: "Everyone behind you now has new tyres",
    story: "Mercedes brought him in and the next five cars followed. They all changed tyres once more before the restart, and Russell won by 0.2 seconds. Not comfortable at all, in the end.",
  },
  {
    race: 9850, code: "PIA", n: 81, team: "McLaren", driver: "Oscar Piastri", year: 2025, place: "Qatar", lap: 7, laps: 57, on: "M", age: 6, fit: "M",
    ask: "You're running Oscar Piastri's race in Qatar. He's leading, it's lap seven, and the safety car is already out.",
    place_now: ["Lead", "2.6 seconds"], cost: 14, usual: 26, if_pit: "Get it done, lose 14 seconds", if_stay: "Keep the lead, stop later",
    right: "pit", team_did: "stay", box1: "stay",
    win: "You'd have won it for McLaren", miss: "McLaren did this too. It cost them the win.",
    story: "16 of the 19 cars pitted. McLaren stayed out, and so did BOX-1, so you're in good company or you've just beaten both. Verstappen stopped, and won by 8.0 seconds. Replay it with a stop here and Piastri gets home 10.2 seconds sooner and wins.",
  },
  {
    race: 9590, code: "LEC", n: 16, team: "Ferrari", driver: "Charles Leclerc", year: 2024, place: "Monza", lap: 39, laps: 53, on: "H", age: 23, fit: "H",
    ask: "You're running Charles Leclerc's race at Monza, in a Ferrari, in front of that crowd. Piastri has just stopped for new tyres and he's coming for you.",
    place_now: ["Place", "1st, for now"], cost: 25, usual: 25, if_pit: "New tyres, lose 25 seconds", if_stay: "Hold on for 15 more laps",
    right: "stay", team_did: "stay", box1: "stay",
    win: "Forza Ferrari", miss: "You just gave away Monza. In a Ferrari.",
    story: "They left him out, the tyres just about lasted, and he won by 2.7 seconds. Replay it with him copying Piastri's stop and he's 6.4 seconds worse off and doesn't win.",
  },
];
