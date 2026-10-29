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
export interface TraceStep { kind: "tool" | "model"; name: string; args?: unknown; result?: unknown; ms: number; summary?: string }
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

/** Short human summary of a tool result, for the live trace in the UI. */
export function summarise(name: string, r: any): string {
  if (!r || r.error) return r?.error ? `error: ${String(r.error).slice(0, 80)}` : "no result";
  switch (name) {
    case "get_race_state": { const me = r.cars?.find((c: any) => c.you); return me ? `P${me.pos}, ${me.tyre} ${me.tyre_age} laps, ${r.track_status.toLowerCase()}` : `${r.cars?.length ?? 0} cars, ${r.track_status?.toLowerCase()}`; }
    case "run_strategy_engine": return `engine says ${r.recommendation}${r.recommendation === "BOX" ? ` for ${r.compound}s` : ""} (${r.race_time_delta_s > 0 ? "+" : ""}${r.race_time_delta_s}s)`;
    case "pit_model_probability": return r.probability == null ? "model unavailable" : `${Math.round(r.probability * 100)}% chance of a stop`;
    case "get_tyre_model": return `${Object.keys(r.compounds ?? {}).length} compounds fitted`;
    case "project_strategy": return `plan is ${r.slower_than_best_by_s > 0 ? `${r.slower_than_best_by_s}s slower than` : "as fast as"} the best`;
    case "race_control": return `${(r.messages ?? r)?.length ?? 0} messages`;
    case "list_races": return `${r.length} races`;
    default: return "done";
  }
}

export type OnStep = (s: TraceStep & { summary?: string }) => void;

/** The tool-calling loop shared by the pit-call engineer and the Q&A mode. */
async function loop(env: DataEnv & LlmEnv, req: { race_id: number; lap: number; stops?: EngineerReq["stops"]; prefer?: string }, messages: ChatMessage[], trace: TraceStep[], onStep: OnStep | undefined, accept: (text: string | null) => string | null | object) {
  const tools = toolDefs(true);
  let tried: string[] = [];
  for (let round = 0; round < 4; round++) {
    const r = await chat(env, messages, round < 3 ? tools : undefined, { prefer: req.prefer, timeoutMs: 15000 });
    tried = r.tried;
    const ms = { kind: "model" as const, name: `${r.provider} · ${r.model}`, ms: r.ms, result: r.usage };
    const msum = r.message.tool_calls?.length ? `asks for ${r.message.tool_calls.map((t) => t.function.name).join(", ")}` : "answers";
    trace.push({ ...ms, summary: msum }); onStep?.({ ...ms, summary: msum });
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
        if (!(args.lap <= req.lap)) args.lap = req.lap; // no peeking into the future
        let result: unknown;
        try { result = await runTool(env, tc.function.name, args); } catch (e) { result = { error: String(e) }; }
        const step = { kind: "tool" as const, name: tc.function.name, args, result, ms: Date.now() - t };
        const sum = summarise(tc.function.name, result);
        trace.push({ ...step, summary: sum }); onStep?.({ ...step, result: undefined, summary: sum });
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify(result).slice(0, 4000) });
      }
      continue;
    }
    const fin = accept(msg.content);
    if (fin) return { fin, provider: r.provider, model: r.model, tried };
    messages.push({ role: "assistant", content: msg.content ?? "" }, { role: "user", content: "Reply in the requested format only." });
  }
  return { fin: null, tried };
}

export async function engineer(env: DataEnv & LlmEnv, req: EngineerReq, onStep?: OnStep): Promise<EngineerResp> {
  const t0 = Date.now();
  const pack = await loadPack(env, req.race_id);
  carIndex(pack, req.driver);
  const trace: TraceStep[] = [];
  const b = await briefing(env, req);
  const bs = { kind: "tool" as const, name: "briefing", result: { engine: (b.engine as any).recommendation, ml: (b.ml as any).probability }, ms: b.ms };
  const bsum = `${summarise("run_strategy_engine", b.engine)} · model gives ${summarise("pit_model_probability", b.ml)}`;
  trace.push({ ...bs, summary: bsum }); onStep?.({ ...bs, summary: bsum });
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Race ${req.race_id}, ${pack.name} ${pack.year}. Lap ${req.lap}/${pack.laps} just completed. You engineer ${req.driver}.${req.stops ? ` Our strategy so far (diverged from the real race): ${JSON.stringify(req.stops)}.` : ""}\nBriefing:\n${JSON.stringify({ state: b.state, engine: b.engine, learned_model: b.ml })}\nCall tools if you need more (pass stops if given). Then give your JSON decision.`,
    },
  ];
  let tried: string[] = [];
  try {
    const r = await loop(env, req, messages, trace, onStep, parseFinal);
    tried = r.tried;
    if (r.fin) return { ...(r.fin as any), source: "llm", provider: r.provider, model: r.model, trace, ms: Date.now() - t0, tried };
  } catch (e) {
    trace.push({ kind: "model", name: `pool exhausted: ${String(e).slice(0, 120)}`, ms: Date.now() - t0 });
    tried = (e as any)?.tried ?? tried;
  }
  const fb = fallback(req, b.engine, b.ml, trace, t0);
  return { ...fb, tried };
}

// ---------------------------------------------------------------- Q&A
const ASK_SYSTEM = `You are an F1 race engineer explaining strategy to a fan who is watching a replay with you.
You can only see the race up to the current lap; never guess or reveal what happens later.
Use the tools to ground every claim in the timing data (positions, gaps, tyre ages, the strategy engine, the learned pit model, race control). Pass the driver code when a tool takes one.
Answer in plain English, at most 90 words, no markdown headings, no lists unless asked. Quote the key numbers you used. If the data can't answer it, say so.`;

export interface AskReq { race_id: number; lap: number; driver: string; question: string; prefer?: string }
export interface AskResp { answer: string; source: "llm" | "fallback"; provider?: string; model?: string; trace: TraceStep[]; ms: number }

export async function ask(env: DataEnv & LlmEnv, req: AskReq, onStep?: OnStep): Promise<AskResp> {
  const t0 = Date.now();
  const pack = await loadPack(env, req.race_id);
  carIndex(pack, req.driver);
  const lap = Math.max(1, Math.min(pack.laps - 1, Math.floor(req.lap)));
  const trace: TraceStep[] = [];
  const messages: ChatMessage[] = [
    { role: "system", content: ASK_SYSTEM },
    { role: "user", content: `Race ${req.race_id}: ${pack.name} ${pack.year}, ${pack.laps} laps. We are at the end of lap ${lap}. The fan is following ${req.driver}.\nQuestion: ${req.question.slice(0, 300)}` },
  ];
  try {
    const r = await loop(env, { race_id: req.race_id, lap }, messages, trace, onStep, (t) => {
      const s = (t ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      return s.length > 3 && !s.startsWith("{") ? s.slice(0, 900) : null;
    });
    if (r.fin) return { answer: r.fin as string, source: "llm", provider: r.provider, model: r.model, trace, ms: Date.now() - t0 };
  } catch (e) {
    trace.push({ kind: "model", name: `pool exhausted: ${String(e).slice(0, 120)}`, ms: Date.now() - t0 });
  }
  // No model available: answer what we can, deterministically.
  const b = await briefing(env, { race_id: req.race_id, lap, driver: req.driver });
  const st: any = b.state, eng: any = b.engine, ml: any = b.ml;
  const me = st.cars?.find((c: any) => c.you);
  return {
    answer: `The language models are out of free quota right now, so here are the numbers directly. ${req.driver} is P${me?.pos ?? "?"} on ${me?.tyre ?? "?"} tyres, ${me?.tyre_age ?? "?"} laps old. The strategy engine says ${eng.recommendation}: ${eng.reasons?.[0] ?? ""}. The learned model gives a ${ml.probability != null ? Math.round(ml.probability * 100) : "?"}% chance of a stop next lap.`,
    source: "fallback", trace, ms: Date.now() - t0,
  };
}
