// The decision API and the MCP tools, on the real race files, without a Worker around them.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { mcp } from "../src/worker/mcp";
import { box1Answer, type DataEnv, runTool, TOOLS } from "../src/worker/tools";

const env = { ASSETS: { fetch: async (r: Request) => new Response(readFileSync("public" + new URL(r.url).pathname)) } } as unknown as DataEnv;
const q = { race_id: 9590, lap: 38, driver: "LEC" };

describe("decision API", () => {
  it("keeps every field it had, and adds the forecast, the odds and the reasons", async () => {
    const r = (await box1Answer(env, q))!;
    expect(r).toMatchObject({ model: "box-1@2", lap: 38, driver: "LEC" });
    expect(r.answers.pit_call).toMatchObject({ choice: "stay", threshold: expect.any(Number) }); expect(r.answers.pit_call.probabilities.box + r.answers.pit_call.probabilities.stay).toBeCloseTo(1, 2);
    expect(Object.keys(r.answers.compound.probabilities)).toEqual(["soft", "medium", "hard", "inter", "wet"]);
    expect(r.answers.forecast.next_stop[0]).toEqual({ in_lap: 39, probability: r.answers.pit_call.probabilities.box });
    expect(r.answers.finish.podium).toBeGreaterThanOrEqual(r.answers.finish.win); expect(r.why.reasons).toHaveLength(5); expect(r.watching.length).toBeGreaterThan(0);
  });
  it("answers for a car on a different plan", async () => {
    const r = (await box1Answer(env, { ...q, stops: [{ lap: 30, compound: "M" }] }))!, real = (await box1Answer(env, q))!;
    expect(r.answers.pit_call.probabilities.box).not.toBe(real.answers.pit_call.probabilities.box);
  });
  it("serves the same answer over MCP", async () => {
    const call = async (method: string, params: object) => (await (await mcp(new Request("https://x/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), env)).json()) as any;
    expect((await call("tools/list", {})).result.tools).toHaveLength(Object.keys(TOOLS).length);
    const a = (await call("tools/call", { name: "box1_decide", arguments: q })).result; expect(a.isError).toBe(false); expect(a.structuredContent.answers).toEqual((await box1Answer(env, q))!.answers);
    expect(await runTool(env, "pit_model_probability", q)).toMatchObject({ probability: a.structuredContent.answers.pit_call.probabilities.box, says: "STAY" });
  });
});
