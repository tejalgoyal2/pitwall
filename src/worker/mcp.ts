// Model Context Protocol server (streamable HTTP, stateless JSON responses).
// Any MCP client can drive the same tools the AI race engineer uses:
//   claude mcp add --transport http pitwall https://<host>/mcp
import { runTool, toolDefs, type DataEnv } from "./tools";

const PROTOCOL = "2025-06-18";

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: any };

async function handle(env: DataEnv, m: Rpc): Promise<object | null> {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
  if (m.id === undefined) return null; // notification
  switch (m.method) {
    case "initialize":
      return ok({
        protocolVersion: m.params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "pitwall", title: "Pit Wall — F1 race strategy", version: "0.1.0" },
        instructions: "F1 race-strategy tools over real OpenF1 timing data (2023+). Start with list_races, then get_race_state / run_strategy_engine for a race_id, lap and driver code. evaluate_strategy_hindsight scores a full strategy after the race.",
      });
    case "ping": return ok({});
    case "tools/list":
      return ok({ tools: toolDefs().map((t) => ({ name: t.function.name, description: t.function.description, inputSchema: t.function.parameters })) });
    case "tools/call": {
      const name = m.params?.name, args = m.params?.arguments ?? {};
      try {
        const result = await runTool(env, name, args);
        return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 1) }], structuredContent: Array.isArray(result) ? { items: result } : result, isError: false });
      } catch (e) {
        return ok({ content: [{ type: "text", text: String(e) }], isError: true });
      }
    }
    case "resources/list": return ok({ resources: [] });
    case "prompts/list": return ok({ prompts: [] });
    default: return err(-32601, `method not found: ${m.method}`);
  }
}

export async function mcp(req: Request, env: DataEnv): Promise<Response> {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "POST, GET, OPTIONS" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method === "GET") return new Response("Pit Wall MCP endpoint: POST JSON-RPC here (streamable HTTP, stateless).", { status: 405, headers: { ...cors, allow: "POST" } });
  let body: Rpc | Rpc[];
  try { body = await req.json(); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400, headers: cors }); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(env, m)))).filter(Boolean);
    return out.length ? Response.json(out, { headers: cors }) : new Response(null, { status: 202, headers: cors });
  }
  const out = await handle(env, body);
  return out ? Response.json(out, { headers: cors }) : new Response(null, { status: 202, headers: cors });
}
