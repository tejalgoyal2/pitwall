// TypeSafe Jev adapter — a "decision-only" model that answers typed questions
// with calibrated probabilities instead of generating text. Enabled when
// TYPESAFE_API_KEY is set (new sign-ups were paused when this was built).
import { briefing } from "./agent";
import type { DataEnv } from "./tools";

export interface JevEnv { TYPESAFE_API_KEY?: string; TYPESAFE_MODEL?: string }

export async function jevDecide(env: DataEnv & JevEnv, req: { race_id: number; lap: number; driver: string }) {
  if (!env.TYPESAFE_API_KEY) return { available: false as const, reason: "TYPESAFE_API_KEY not configured" };
  const b = await briefing(env, req);
  const t = Date.now();
  const r = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.TYPESAFE_API_KEY}` },
    body: JSON.stringify({
      model: env.TYPESAFE_MODEL ?? "jev-latest",
      state: { driver: req.driver, lap: req.lap, race_state: b.state, strategy_engine: b.engine, learned_model: b.ml },
      questions: {
        pit_call: {
          type: "choice",
          instructions: "You are an F1 strategist. Should this driver pit at the end of the next lap?",
          criteria: { box: "Pit at the end of the next lap", stay: "Stay out at least one more lap" },
        },
        compound: {
          type: "choice",
          instructions: "If pitting, which tyre should they fit?",
          criteria: { soft: "Soft", medium: "Medium", hard: "Hard", inter: "Intermediate", wet: "Full wet" },
        },
      },
    }),
  });
  if (!r.ok) return { available: true as const, error: `jev ${r.status}`, ms: Date.now() - t };
  const j: any = await r.json();
  const pc = j.answers?.pit_call;
  return { available: true as const, call: pc?.choice === "box" ? "BOX" : "STAY", p_box: pc?.probabilities?.box ?? null, compound: j.answers?.compound?.choice ?? null, model: j.model, ms: Date.now() - t };
}
