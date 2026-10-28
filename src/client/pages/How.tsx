import { useState } from "react";

function Box({ x, y, w, h, title, sub, c = "var(--line-2)" }: { x: number; y: number; w: number; h: number; title: string; sub: string; c?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="var(--panel-2)" stroke={c} strokeWidth={1.5} />
      <text x={x + 12} y={y + 22} fill="var(--text)" fontFamily="Saira Condensed" fontWeight={800} fontStyle="italic" fontSize={17}>{title}</text>
      {sub.split("\n").map((s, i) => <text key={i} x={x + 12} y={y + 40 + i * 14} fill="var(--muted)" fontFamily="JetBrains Mono" fontSize={10.5}>{s}</text>)}
    </g>
  );
}
const Arrow = ({ d }: { d: string }) => <path d={d} fill="none" stroke="var(--dim)" strokeWidth={1.5} markerEnd="url(#ah)" />;

export default function How() {
  const [copied, setCopied] = useState(false);
  const mcpUrl = `${location.origin}/mcp`;
  const cmd = `claude mcp add --transport http pitwall ${mcpUrl}`;
  return (
    <div className="wrap" style={{ paddingTop: 36 }}>
      <div className="eyebrow">Architecture</div>
      <h1 className="h2" style={{ marginTop: 8 }}>How the pit wall works</h1>
      <p className="lead">One TypeScript strategy core runs everywhere — in the browser at 60fps, in the Cloudflare Worker behind the agent and the MCP server, in the multiplayer Durable Object, and in the offline backtest. Python does what it's best at: ingestion and training.</p>

      <div className="panel scroll" style={{ marginTop: 20, padding: 12 }}>
        <svg viewBox="0 0 1180 470" style={{ width: "100%", minWidth: 900, display: "block" }}>
          <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="var(--dim)" /></marker></defs>
          <text x={10} y={20} fill="var(--dim)" fontFamily="JetBrains Mono" fontSize={11}>OFFLINE · PYTHON + NODE</text>
          <Box x={10} y={34} w={200} h={78} title="OpenF1 API" sub={"laps · stints · pit · race control\nweather · positions · location"} />
          <Box x={250} y={34} w={210} h={78} title="ingest.py" sub={"rate-limited, resumable\n~90 races × 9 endpoints"} />
          <Box x={500} y={34} w={230} h={78} title="build_packs.py" sub={"line crossings → positions/gaps\nstint cleaning · SC/VSC/red · pit loss"} />
          <Box x={770} y={34} w={190} h={78} title="fit-models.ts" sub={"2-way fixed-effects tyre model\ncausal priors per circuit"} />
          <Box x={500} y={146} w={230} h={78} title="export-features.ts" sub={"same features() as production\n→ features.csv"} />
          <Box x={770} y={146} w={190} h={78} title="train.py" sub={"LightGBM · season split\n→ tree JSON (no Python at serve)"} />
          <Box x={1000} y={90} w={170} h={78} title="backtest.ts" sub={"shadow + closed loop\n+ LLM sample → eval.json"} c="var(--green)" />
          <Arrow d="M210,73 L248,73" /><Arrow d="M460,73 L498,73" /><Arrow d="M730,73 L768,73" /><Arrow d="M615,112 L615,144" /><Arrow d="M730,185 L768,185" /><Arrow d="M960,73 L998,115" /><Arrow d="M960,185 L998,145" />

          <text x={10} y={268} fill="var(--dim)" fontFamily="JetBrains Mono" fontSize={11}>ONLINE · CLOUDFLARE (WORKERS + STATIC ASSETS + DURABLE OBJECTS + D1 + WORKERS AI)</text>
          <Box x={10} y={282} w={210} h={88} title="Static race packs" sub={"~50 KB per race, CDN cached\nindex · model JSON · eval"} />
          <Box x={260} y={282} w={250} h={160} title="Shared strategy core (TS)" sub={"state · live tyre model (FE ridge)\nstrategy engine (plan search,\n undercut/cover/traffic, weather)\nfeatures · GBM evaluator\njudge simulator"} c="var(--amber)" />
          <Box x={550} y={282} w={200} h={70} title="Browser" sub={"replay @60fps · AI per lap <5ms\ntower · track · game"} c="var(--you)" />
          <Box x={550} y={372} w={200} h={70} title="RaceRoom (DO)" sub={"authoritative clock · call ledger\nWebSockets · server scoring"} c="var(--you)" />
          <Box x={790} y={282} w={190} h={70} title="AI engineer agent" sub={"tool-calling loop · ≤4 rounds\ncached in D1 · fallback"} c="var(--ai)" />
          <Box x={790} y={372} w={190} h={70} title="MCP server /mcp" sub={"same 8 tools, JSON-RPC\nstreamable HTTP"} c="var(--ai)" />
          <Box x={1010} y={282} w={160} h={160} title="Free model pool" sub={"Cerebras · Groq · Gemini\nMistral · OpenRouter\n(if keys) → Workers AI\n(always on)\ncircuit breakers\nauto fallback"} c="var(--purple)" />
          <Arrow d="M220,326 L258,326" /><Arrow d="M510,317 L548,317" /><Arrow d="M510,407 L548,407" /><Arrow d="M750,317 L788,317" /><Arrow d="M980,317 L1008,340" /><Arrow d="M885,372 L885,354" />
        </svg>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", marginTop: 20 }}>
        <div className="panel"><div className="panel-h">Real-time data engineering</div><div className="panel-b prose" style={{ fontSize: 14 }}>
          <p>OpenF1 gives raw, noisy event streams. The pipeline rebuilds the race from <b>line-crossing timestamps</b>: positions, gaps and intervals come from one source, so they're consistent at every lap. Missing laps are interpolated; stints without a pit-lane record are merged (they're artefacts); red-flag tyre changes are free; SC/VSC laps are checked against the leader's pace.</p>
          <p>The replay runs on a <b>lap-unit clock</b> — race time is the leader's crossings interpolated, so every client renders the same instant from the same number. Multiplayer rooms only sync that clock and the pit calls; 50 KB race packs come from the CDN.</p>
        </div></div>
        <div className="panel"><div className="panel-h">The strategy core</div><div className="panel-b prose" style={{ fontSize: 14 }}>
          <p><b>Tyre model:</b> lap time = driver + lap + compound offset + deg·age + cliff·age². The lap fixed effect absorbs fuel burn and track evolution, so degradation is identified from cars on different tyre ages on the same lap. Live, it's re-fitted every lap on laps so far and shrunk to last year's model at that circuit.</p>
          <p><b>Engine:</b> searches every 0–2 stop plan with legal compound orders, compares "box now" vs "best later", then adds the racing layer: undercut on the car ahead, covering a car behind that just pitted, rejoin traffic, extra-stop risk, weather crossover.</p>
          <p><b>Learned model:</b> LightGBM on 28 causal features (including the engine's own verdict) predicts whether the team boxes next lap. It decides <i>when</i>; the engine decides <i>what tyre</i>.</p>
        </div></div>
        <div className="panel"><div className="panel-h">The agent & the free model pool</div><div className="panel-b prose" style={{ fontSize: 14 }}>
          <p>The AI engineer gets a briefing (tower, engine, learned model) so one call often suffices, and can call tools for more: tyre model, plan projection, race control. Tools are clamped to the current lap — the agent can't peek at the future. Its answer is structured JSON: call, tyre, confidence, a radio line and reasoning; the trace is shown in the UI.</p>
          <p>Models are routed across whichever free tiers have keys, with per-provider circuit breakers, ending at Cloudflare Workers AI which is always bound. If everything fails, the deterministic engine + learned model answer with a templated radio call — the product never breaks.</p>
        </div></div>
        <div className="panel"><div className="panel-h">Use the tools from your own agent (MCP)</div><div className="panel-b prose" style={{ fontSize: 14 }}>
          <p>The same tools are exposed over the Model Context Protocol. Add the server to Claude Code:</p>
          <pre className="code">{cmd}</pre>
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => { navigator.clipboard?.writeText(cmd); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
          <p style={{ marginTop: 12 }}>Or raw JSON-RPC:</p>
          <pre className="code">{`curl -s ${mcpUrl} -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_strategy_engine","arguments":{"race_id":11234,"lap":10,"driver":"NOR"}}}'`}</pre>
          <p style={{ marginTop: 12 }}>Tools: <code>list_races</code> <code>get_race_state</code> <code>get_tyre_model</code> <code>run_strategy_engine</code> <code>pit_model_probability</code> <code>project_strategy</code> <code>race_control</code> <code>evaluate_strategy_hindsight</code>.</p>
        </div></div>
      </div>
    </div>
  );
}
