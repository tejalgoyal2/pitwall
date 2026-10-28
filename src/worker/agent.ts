// The AI race engineer: an LLM agent that reasons over the strategy tools and
// talks to its driver like a real pit wall. It gets a compact briefing up front
// (so one call is often enough) and may call tools for anything deeper.
// If every model in the pool is down, it degrades to the deterministic
// engine + learned model with a templated radio call.
import type { Compound } from "../shared/types";
import { COMPOUND_NAME } from "../shared/types";
import { chat, type ChatMessage, type LlmEnv } from "./llm";
import { runTool, toolDefs, type DataEnv, loadPack, carIndex } from "./tools";

export interface EngineerReq { race_id: number; lap: number; driver: string; stops?: { lap: number; compound: Compound }[]; prefer?: string }
export interface TraceStep { kind: "tool" | "model"; name: string; args?: unknown; result?: unknown; ms: number }
export interface EngineerResp {
  call: "BOX" | "STAY"; compound: Compound | null; confidence: number; radio: string; reasoning: string;
  source: "llm" | "fallback"; provider?: string; model?: string; trace: TraceStep[]; ms: number; tried?: string[];
}

const SYSTEM = `You are the race engineer on an F1 pit wall, talking to your driver and deciding pit strategy.
Every lap you decide: BOX at the end of the next lap, or STAY OUT.
You have tools: a deterministic strategy engine, a learned pit-probability model trained on 2023–2025 races, a live tyre model, the timing tower and race control. You can only see the race up to the current lap.
Think like a strategist: tyre degradation, pit loss (much cheaper under safety car / VSC), undercut and overcut, track position, traffic on rejoin, the two-compound rule, weather.
Trust the engine's race-time maths but overrule it when racing context says otherwise, and say why.
When you are ready, reply with ONLY a JSON object:
{"call":"BOX"|"STAY","compound":"S"|"M"|"H"|"I"|"W"|null,"confidence":0-1,"radio":"<what you say on the radio, max 20 words, team-radio style>","reasoning":"<2-3 sentences for the strategy team>"}`;

function parseFinal(s: string | null): Omit<EngineerResp, "source" | "trace" | "ms"> | null {
  if (!s) return null;
  const m = s.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const call = String(j.call ?? "").toUpperCase().includes("BOX") ? "BOX" : "STAY";
    const c = typeof j.compound === "string" ? (j.compound.toUpperCase()[0] as Compound) : null;
    return {
      call, compound: c && "SMHIW".includes(c) ? c : null,
      confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0.6)),
      radio: String(j.radio ?? "").slice(0, 200), reasoning: String(j.reasoning ?? "").slice(0, 700),
    };
  } catch { return null; }
}

export async function briefing(env: DataEnv, req: EngineerReq) {
  const base = { race_id: req.race_id, lap: req.lap, driver: req.driver, stops: req.stops };
  const t = Date.now();
  const [state, engine, ml] = await Promise.all([
    runTool(env, "get_race_state", base), runTool(env, "run_strategy_engine", base), runTool(env, "pit_model_probability", base),
  ]);
  return { state, engine, ml, ms: Date.now() - t };
}

export function fallback(req: EngineerReq, engine: any, ml: any, trace: TraceStep[], t0: number): EngineerResp {
  const p = ml?.probability ?? null;
  const box = p != null ? p >= (ml.threshold ?? 0.5) || (engine.recommendation === "BOX" && p > (ml.threshold ?? 0.5) * 0.6) : engine.recommendation === "BOX";
  const cmp = (Object.entries(COMPOUND_NAME).find(([, v]) => v === engine.compound)?.[0] ?? "M") as Compound;
  const why = (engine.reasons as string[])[0] ?? "";
  const radio = box
    ? `Box, box. ${COMPOUND_NAME[cmp]}s. ${engine.undercut ? `Undercut on ${engine.undercut.target}.` : engine.cover ? `Cover ${engine.cover.threat}.` : ""}`.trim()
    : engine.rejoin && engine.race_time_delta_s < -3 ? "Stay out, stay out. Tyres are fine, keep pushing." : "Stay out. We're watching the gap.";
  return {
    call: box ? "BOX" : "STAY", compound: box ? cmp : null, confidence: p != null ? (box ? p : 1 - p) : 0.6, radio,
    reasoning: `Engine: ${engine.recommendation} (${why}). Learned model: ${p != null ? `${Math.round(p * 100)}% box` : "n/a"}.`,
    source: "fallback", trace, ms: Date.now() - t0,
  };
}

export async function engineer(env: DataEnv & LlmEnv, req: EngineerReq): Promise<EngineerResp> {
  const t0 = Date.now();
  const pack = await loadPack(env, req.race_id);
  carIndex(pack, req.driver);
  const trace: TraceStep[] = [];
  const b = await briefing(env, req);
  trace.push({ kind: "tool", name: "briefing (race state + engine + learned model)", result: { engine: (b.engine as any).recommendation, ml: (b.ml as any).probability }, ms: b.ms });
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Race ${req.race_id}, ${pack.name} ${pack.year}. Lap ${req.lap}/${pack.laps} just completed. You engineer ${req.driver}.${req.stops ? ` Our strategy so far (diverged from the real race): ${JSON.stringify(req.stops)}.` : ""}\nBriefing:\n${JSON.stringify({ state: b.state, engine: b.engine, learned_model: b.ml })}\nCall tools if you need more (pass stops if given). Then give your JSON decision.`,
    },
  ];
  const tools = toolDefs(true);
  let tried: string[] = [];
  try {
    for (let round = 0; round < 4; round++) {
      const r = await chat(env, messages, round < 3 ? tools : undefined, { prefer: req.prefer, timeoutMs: 15000 });
      tried = r.tried;
      trace.push({ kind: "model", name: `${r.provider} · ${r.model}`, ms: r.ms, result: r.usage });
      const msg = r.message;
      if (msg.tool_calls?.length) {
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls.slice(0, 4)) {
          const t = Date.now();
          let args: any = {};
          try { args = JSON.parse(tc.function.arguments || "{}"); } catch { /* keep empty */ }
          args = { race_id: req.race_id, lap: req.lap, ...args };
          // the strategy history is ours to set, never the model's
          if (req.stops) args.stops = req.stops; else delete args.stops;
          if (args.race_id !== req.race_id) args.race_id = req.race_id;
          if (args.lap > req.lap) args.lap = req.lap; // no peeking into the future
          let result: unknown;
          try { result = await runTool(env, tc.function.name, args); } catch (e) { result = { error: String(e) }; }
          trace.push({ kind: "tool", name: tc.function.name, args, result, ms: Date.now() - t });
          messages.push({ role: "tool", tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify(result).slice(0, 4000) });
        }
        continue;
      }
      const fin = parseFinal(msg.content);
      if (fin) return { ...fin, source: "llm", provider: r.provider, model: r.model, trace, ms: Date.now() - t0, tried };
      messages.push({ role: "assistant", content: msg.content ?? "" }, { role: "user", content: "Reply with only the JSON object." });
    }
  } catch (e) {
    trace.push({ kind: "model", name: `pool exhausted: ${String(e).slice(0, 120)}`, ms: Date.now() - t0 });
  }
  const fb = fallback(req, b.engine, b.ml, trace, t0);
  return { ...fb, tried };
}
