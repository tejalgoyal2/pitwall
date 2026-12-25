import type { Compound } from "../shared/types";
import { simulate } from "../shared/sim";
import { ask, engineer, type AskReq, type EngineerReq } from "./agent";
import { poolStatus, type LlmEnv } from "./llm";
import { mcp } from "./mcp";
import { jevDecide, type JevEnv } from "./jev";
import { loadPack, carIndex, runTool, TOOLS, box1Answer } from "./tools";
export { RaceRoom } from "./room";
import { roomCode } from "./room";

export interface Env extends LlmEnv, JevEnv {
  AI: Ai; RL_AI?: RateLimit; RL_WRITE?: RateLimit; DB: D1Database; ASSETS: Fetcher; ROOMS: DurableObjectNamespace;
}

const json = (v: unknown, init: ResponseInit = {}) =>
  Response.json(v, { ...init, headers: { "access-control-allow-origin": "*", ...(init.headers ?? {}) } });

/** Server-sent events: run `fn`, streaming whatever it sends, then close. */
function sse(ctx: ExecutionContext, fn: (send: (event: string, data: unknown) => void) => Promise<void>) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const enc = new TextEncoder();
  const send = (event: string, data: unknown) => { w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {}); };
  ctx.waitUntil(fn(send).catch((e) => send("error", { message: String(e).slice(0, 200) })).finally(() => w.close().catch(() => {})));
  return new Response(readable, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "access-control-allow-origin": "*" } });
}

/** Trace without bulky tool results, for the wire. */
const lean = (t: { result?: unknown }[]) => t.map(({ result, ...x }) => x);

async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const code = roomCode;
/** Goes into every cache key. Change it when the race data or the models change, so old answers are never served against new data. */
const DATA = "2026-12-box2";
/** Per-visitor limits, held at the edge so a refused request costs nothing. Absent in tests, in which case everyone passes. */
async function limited(req: Request, rl?: RateLimit) {
  if (!rl) return false;
  try { return !(await rl.limit({ key: req.headers.get("cf-connecting-ip") ?? "anon" })).success; } catch { return false; }
}
const slowDown = () => json({ error: "Too many requests. Wait a minute and try again." }, { status: 429, headers: { "retry-after": "60" } });

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === "/mcp" || p === "/mcp/") return mcp(req, env);

      if (p === "/api/health") {
        return json({ ok: true, pool: poolStatus(env), jev: !!env.TYPESAFE_API_KEY, tools: Object.keys(TOOLS) });
      }

      if (req.method === "POST" && (p.startsWith("/api/engineer") || p === "/api/ask" || p === "/api/jev") && (await limited(req, env.RL_AI))) return slowDown();
      if (req.method === "POST" && (p === "/api/score" || p === "/api/room") && (await limited(req, env.RL_WRITE))) return slowDown();

      if (p === "/api/engineer" && req.method === "POST") {
        const b = await req.json<EngineerReq>();
        const key = await sha(JSON.stringify([DATA, b.race_id, b.lap, b.driver, b.stops ?? null, b.prefer ?? null]));
        const hit = await env.DB.prepare("SELECT v FROM engineer_cache WHERE k = ?").bind(key).first<{ v: string }>().catch(() => null);
        if (hit) return json({ ...JSON.parse(hit.v), cached: true });
        const r = await engineer(env, b);
        ctx.waitUntil((async () => {
          try {
            if (r.source === "llm") await env.DB.prepare("INSERT OR REPLACE INTO engineer_cache (k, v) VALUES (?, ?)").bind(key, JSON.stringify(r)).run();
            await env.DB.prepare("INSERT INTO agent_log (race_id, lap, driver, call, compound, source, provider, model, ms) VALUES (?,?,?,?,?,?,?,?,?)")
              .bind(b.race_id, b.lap, b.driver, r.call, r.compound, r.source, r.provider ?? null, r.model ?? null, r.ms).run();
          } catch { /* best effort */ }
        })());
        return json({ ...r, cached: false });
      }

      if (p === "/api/engineer/stream" && req.method === "POST") {
        const b = await req.json<EngineerReq>();
        const key = await sha(JSON.stringify([DATA, b.race_id, b.lap, b.driver, b.stops ?? null, b.prefer ?? null]));
        return sse(ctx, async (send) => {
          const hit = await env.DB.prepare("SELECT v FROM engineer_cache WHERE k = ?").bind(key).first<{ v: string }>().catch(() => null);
          if (hit) { send("final", { ...JSON.parse(hit.v), cached: true }); return; }
          const r = await engineer(env, b, (s) => send("step", s));
          send("final", { ...r, trace: lean(r.trace), cached: false });
          try {
            if (r.source === "llm") await env.DB.prepare("INSERT OR REPLACE INTO engineer_cache (k, v) VALUES (?, ?)").bind(key, JSON.stringify(r)).run();
            await env.DB.prepare("INSERT INTO agent_log (race_id, lap, driver, call, compound, source, provider, model, ms) VALUES (?,?,?,?,?,?,?,?,?)")
              .bind(b.race_id, b.lap, b.driver, r.call, r.compound, r.source, r.provider ?? null, r.model ?? null, r.ms).run();
          } catch { /* best effort */ }
        });
      }

      if (p === "/api/ask" && req.method === "POST") {
        const b = await req.json<AskReq>();
        const q = String(b.question ?? "").trim().slice(0, 300);
        if (q.length < 3) return json({ error: "Ask a question" }, { status: 400 });
        const norm = q.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
        const key = "ask:" + (await sha(JSON.stringify([DATA, b.race_id, Math.floor(b.lap), b.driver, norm])));
        const who = await sha((req.headers.get("cf-connecting-ip") ?? "anon") + new Date().toISOString().slice(0, 10));
        return sse(ctx, async (send) => {
          const hit = await env.DB.prepare("SELECT v FROM engineer_cache WHERE k = ?").bind(key).first<{ v: string }>().catch(() => null);
          if (hit) { send("final", { ...JSON.parse(hit.v), cached: true }); return; }
          // protect the free model quota: 15 questions per visitor per hour, 400 a day overall
          const lim = await env.DB.prepare("SELECT SUM(CASE WHEN who = ? AND created_at > datetime('now','-1 hour') THEN 1 ELSE 0 END) AS mine, SUM(CASE WHEN created_at > datetime('now','-1 day') THEN 1 ELSE 0 END) AS day FROM ask_log").bind(who).first<{ mine: number; day: number }>().catch(() => null);
          if ((lim?.mine ?? 0) >= 15 || (lim?.day ?? 0) >= 400) { send("final", { answer: "The engineer has had a lot of questions today and is saving its free model quota. Try again in a while — the replay and the AI's pit calls still work.", source: "fallback", trace: [], ms: 0, limited: true }); return; }
          const r = await ask(env, { ...b, question: q }, (s) => send("step", s));
          send("final", { ...r, trace: lean(r.trace), cached: false });
          try {
            if (r.source === "llm") await env.DB.prepare("INSERT OR REPLACE INTO engineer_cache (k, v) VALUES (?, ?)").bind(key, JSON.stringify({ ...r, trace: lean(r.trace) })).run();
            await env.DB.prepare("INSERT INTO ask_log (race_id, lap, driver, question, source, provider, model, ms, tools, who) VALUES (?,?,?,?,?,?,?,?,?,?)")
              .bind(b.race_id, Math.floor(b.lap), b.driver, q, r.source, r.provider ?? null, r.model ?? null, r.ms, r.trace.filter((t) => t.kind === "tool").length, who).run();
          } catch { /* best effort */ }
        });
      }

      if (p === "/api/traces") {
        const recent = await env.DB.prepare("SELECT race_id, lap, driver, call, compound, source, provider, model, ms, created_at FROM agent_log ORDER BY id DESC LIMIT 12").all().catch(() => ({ results: [] }));
        const asks = await env.DB.prepare("SELECT race_id, lap, driver, question, source, model, ms, tools, created_at FROM ask_log ORDER BY id DESC LIMIT 8").all().catch(() => ({ results: [] }));
        const stats = await env.DB.prepare("SELECT source, provider, model, COUNT(*) AS n, AVG(ms) AS avg_ms FROM agent_log GROUP BY source, provider, model ORDER BY n DESC").all().catch(() => ({ results: [] }));
        return json({ recent: recent.results, asks: asks.results, stats: stats.results, pool: poolStatus(env) });
      }

      if (p === "/api/jev" && req.method === "POST") return json(await jevDecide(env, await req.json()));

      // BOX-1 with a Jev-style typed contract: { state: {race_id, lap, driver}, questions: {pit_call?, compound?, forecast?, finish?} }
      if (p === "/api/decide" && req.method === "POST") {
        const b: any = await req.json().catch(() => ({}));
        const st = b.state ?? b;
        const supported = ["pit_call", "compound", "forecast", "finish"], asked = Object.keys(b.questions ?? Object.fromEntries(supported.map((q) => [q, {}])));
        const bad = asked.filter((q) => !supported.includes(q));
        if (bad.length) return json({ error: `unsupported question(s): ${bad.join(", ")}`, supported }, { status: 400 });
        if (!Number.isFinite(+st.race_id) || !Number.isFinite(+st.lap) || !st.driver) return json({ error: "state needs race_id, lap and driver" }, { status: 400 });
        const t = performance.now();
        const r = await box1Answer(env, { race_id: +st.race_id, lap: +st.lap, driver: String(st.driver), stops: st.stops });
        if (!r) return json({ error: "that car is not running on this lap" }, { status: 404 });
        return json({ ...r, answers: Object.fromEntries(asked.map((q) => [q, (r.answers as any)[q]])), ms: Math.round((performance.now() - t) * 100) / 100 });
      }

      if (p.startsWith("/api/tool/") && req.method === "POST") {
        return json(await runTool(env, p.slice("/api/tool/".length), await req.json()));
      }

      if (p === "/api/leaderboard") {
        const race = Number(url.searchParams.get("race"));
        const driver = url.searchParams.get("driver");
        const q = driver
          ? env.DB.prepare("SELECT name, driver, mode, delta, finish_pos, real_pos, stops, created_at FROM scores WHERE race_id = ? AND driver = ? AND legal = 1 ORDER BY delta ASC LIMIT 20").bind(race, driver)
          : env.DB.prepare("SELECT name, driver, mode, delta, finish_pos, real_pos, stops, created_at FROM scores WHERE race_id = ? AND legal = 1 ORDER BY delta ASC LIMIT 20").bind(race);
        return json({ rows: (await q.all()).results });
      }

      if (p === "/api/score" && req.method === "POST") {
        // The server re-scores the strategy itself — clients only send their calls.
        const b = await req.json<{ race: number; driver: string; name: string; stops: { lap: number; cmp: Compound }[] }>();
        const pack = await loadPack(env, b.race);
        const ci = carIndex(pack, b.driver);
        const stops = (b.stops ?? []).slice(0, 8).filter((s) => Number.isInteger(s.lap) && s.lap > 0 && s.lap < pack.laps && "SMHIW".includes(s.cmp));
        const r = simulate(pack, ci, { stops });
        const name = String(b.name ?? "Anon").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 16) || "Anon";
        await env.DB.prepare("INSERT INTO scores (race_id, driver, name, mode, stops, delta, finish_pos, real_pos, legal) VALUES (?,?,?,?,?,?,?,?,?)")
          .bind(b.race, pack.cars[ci].code, name, "solo", JSON.stringify(stops), r.delta, r.finishPos, pack.cars[ci].result.pos, r.legal ? 1 : 0).run();
        const rank = await env.DB.prepare("SELECT COUNT(*) AS better FROM scores WHERE race_id = ? AND driver = ? AND legal = 1 AND delta < ?").bind(b.race, pack.cars[ci].code, r.delta).first<{ better: number }>();
        return json({ delta: r.delta, finish: r.finishPos, legal: r.legal, note: r.note, rank: (rank?.better ?? 0) + 1 });
      }

      if (p === "/api/room" && req.method === "POST") {
        const b = await req.json<{ race: number; driver: string; msPerLap?: number }>();
        const pack = await loadPack(env, b.race);
        const ci = carIndex(pack, b.driver);
        const c = code();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(c));
        await stub.fetch("https://room/init", { method: "POST", body: JSON.stringify({ code: c, race: b.race, driver: pack.cars[ci].code, msPerLap: Math.max(1500, Math.min(16000, b.msPerLap ?? 5333)), laps: pack.laps }) });
        return json({ code: c });
      }
      const m = p.match(/^\/(?:ws|api)\/room\/([A-Z0-9]{5})(\/state)?$/);
      if (m) {
        const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
        return stub.fetch(new Request(`https://room/${m[2] ? "state" : "ws"}`, req));
      }
      if (p.startsWith("/api/")) return json({ error: "not found" }, { status: 404 });
      return env.ASSETS.fetch(req);
    } catch (e) {
      return json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
