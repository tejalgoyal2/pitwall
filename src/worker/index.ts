import type { Compound } from "../shared/types";
import { simulate } from "../shared/sim";
import { engineer, type EngineerReq } from "./agent";
import { poolStatus, type LlmEnv } from "./llm";
import { mcp } from "./mcp";
import { jevDecide, type JevEnv } from "./jev";
import { loadPack, carIndex, runTool, TOOLS } from "./tools";
export { RaceRoom } from "./room";

export interface Env extends LlmEnv, JevEnv {
  AI: Ai; DB: D1Database; ASSETS: Fetcher; ROOMS: DurableObjectNamespace;
}

const json = (v: unknown, init: ResponseInit = {}) =>
  Response.json(v, { ...init, headers: { "access-control-allow-origin": "*", ...(init.headers ?? {}) } });

async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function code() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => a[b % a.length]).join("");
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === "/mcp" || p === "/mcp/") return mcp(req, env);

      if (p === "/api/health") {
        return json({ ok: true, pool: poolStatus(env), jev: !!env.TYPESAFE_API_KEY, tools: Object.keys(TOOLS) });
      }

      if (p === "/api/engineer" && req.method === "POST") {
        const b = await req.json<EngineerReq & { nocache?: boolean }>();
        const key = await sha(JSON.stringify([b.race_id, b.lap, b.driver, b.stops ?? null, b.prefer ?? null]));
        if (!b.nocache) {
          const hit = await env.DB.prepare("SELECT v FROM engineer_cache WHERE k = ?").bind(key).first<{ v: string }>().catch(() => null);
          if (hit) return json({ ...JSON.parse(hit.v), cached: true });
        }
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

      if (p === "/api/jev" && req.method === "POST") return json(await jevDecide(env, await req.json()));

      if (p.startsWith("/api/tool/") && req.method === "POST") {
        return json(await runTool(env, p.slice("/api/tool/".length), await req.json()));
      }

      if (p === "/api/leaderboard") {
        const race = Number(url.searchParams.get("race"));
        const driver = url.searchParams.get("driver");
        const q = driver
          ? env.DB.prepare("SELECT name, driver, mode, delta, finish_pos, real_pos, stops, created_at FROM scores WHERE race_id = ? AND driver = ? AND legal = 1 ORDER BY delta ASC LIMIT 20").bind(race, driver)
          : env.DB.prepare("SELECT name, driver, mode, delta, finish_pos, real_pos, stops, created_at FROM scores WHERE race_id = ? AND legal = 1 ORDER BY delta ASC LIMIT 20").bind(race);
        const g = await env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN ai_delta IS NOT NULL AND delta < ai_delta THEN 1 ELSE 0 END) AS beat_ai FROM scores").first();
        return json({ rows: (await q.all()).results, global: g });
      }

      if (p === "/api/score" && req.method === "POST") {
        // The server re-scores the strategy itself — clients only send their calls.
        const b = await req.json<{ race: number; driver: string; name: string; stops: { lap: number; cmp: Compound }[]; ai?: { lap: number; cmp: Compound }[] }>();
        const pack = await loadPack(env, b.race);
        const ci = carIndex(pack, b.driver);
        const stops = (b.stops ?? []).slice(0, 8).filter((s) => s.lap > 0 && s.lap < pack.laps && "SMHIW".includes(s.cmp));
        const r = simulate(pack, ci, { stops });
        const ai = b.ai ? simulate(pack, ci, { stops: b.ai.slice(0, 8) }) : null;
        const name = String(b.name ?? "Anon").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 16) || "Anon";
        await env.DB.prepare("INSERT INTO scores (race_id, driver, name, mode, stops, delta, finish_pos, real_pos, ai_delta, legal) VALUES (?,?,?,?,?,?,?,?,?,?)")
          .bind(b.race, pack.cars[ci].code, name, "solo", JSON.stringify(stops), r.delta, r.finishPos, pack.cars[ci].result.pos, ai?.delta ?? null, r.legal ? 1 : 0).run();
        const rank = await env.DB.prepare("SELECT COUNT(*) AS better FROM scores WHERE race_id = ? AND driver = ? AND legal = 1 AND delta < ?").bind(b.race, pack.cars[ci].code, r.delta).first<{ better: number }>();
        return json({ delta: r.delta, finish: r.finishPos, legal: r.legal, note: r.note, rank: (rank?.better ?? 0) + 1 });
      }

      if (p === "/api/room" && req.method === "POST") {
        const b = await req.json<{ race: number; driver: string; msPerLap?: number }>();
        const pack = await loadPack(env, b.race);
        const ci = carIndex(pack, b.driver);
        const c = code();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(c));
        await stub.fetch("https://room/init", { method: "POST", body: JSON.stringify({ code: c, race: b.race, driver: pack.cars[ci].code, msPerLap: Math.max(1500, Math.min(8000, b.msPerLap ?? 3500)), laps: pack.laps }) });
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
