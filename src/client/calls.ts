// Three real decisions, playable in a few seconds. Every number here is from the
// race data, the simulator or BOX-1; test/calls.test.ts re-derives them.
import type { Compound } from "../shared/types";

export interface HomeCall {
  race: number; code: string; n: number; team: string; driver: string; year: number; place: string; lap: number; laps: number;
  /** the tyre on the car, and the one a stop would fit */ on: Compound; age: number; fit: Compound;
  ask: string; right: "pit" | "stay"; team_did: "pit" | "stay";
  /** BOX-1's answer and its probability of pitting, computed live on the page and checked in the test */ box1: "pit" | "stay";
  win: string; miss: string; story: string;
}

export const CALLS: HomeCall[] = [
  {
    race: 11377, code: "RUS", n: 63, team: "Mercedes", driver: "George Russell", year: 2026, place: "Baku", lap: 31, laps: 51, on: "M", age: 32, fit: "S",
    ask: "You lead by 11 seconds, on tyres that are 32 laps old. The safety car comes out, and a stop now costs 10 seconds instead of 19.",
    right: "pit", team_did: "pit", box1: "pit",
    win: "That's the call.", miss: "Now they all have new tyres.",
    story: "Mercedes pitted, and so did the next five cars behind him. After one more change of tyres before the restart, Russell won by 0.2 seconds.",
  },
  {
    race: 9850, code: "PIA", n: 81, team: "McLaren", driver: "Oscar Piastri", year: 2025, place: "Qatar", lap: 7, laps: 57, on: "M", age: 6, fit: "M",
    ask: "You lead by 2.6 seconds, on nearly new tyres. The safety car comes out, and a stop now costs 14 seconds instead of 26.",
    right: "pit", team_did: "stay", box1: "stay",
    win: "You beat McLaren and BOX-1.", miss: "That cost you the win.",
    story: "McLaren stayed out and so did BOX-1, but 16 of the 19 cars pitted. Verstappen was one of them, and he won by 8.0 seconds. In our simulator, pitting here brings Piastri home 10.2 seconds sooner, in first.",
  },
  {
    race: 9590, code: "LEC", n: 16, team: "Ferrari", driver: "Charles Leclerc", year: 2024, place: "Monza", lap: 39, laps: 53, on: "H", age: 23, fit: "H",
    ask: "Piastri has just pitted for new tyres, so you lead. Yours are 23 laps old, with 15 to go. He will be faster every lap.",
    right: "stay", team_did: "stay", box1: "stay",
    win: "You just won Monza for Ferrari.", miss: "You gave the lead away.",
    story: "Ferrari left him out and he held on to win by 2.7 seconds. In our simulator, copying Piastri's stop costs 6.4 seconds and the race.",
  },
];
