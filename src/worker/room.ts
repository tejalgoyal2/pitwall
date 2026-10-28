// Multiplayer "Beat the Pit Wall" room. One Durable Object per room code owns
// the authoritative clock and the ledger of pit calls; it validates every call
// against its own clock (so a slow or cheating client can't box in the past),
// relays calls to everyone, and scores the race with the shared judge at the end.
// Race data itself is static and comes from the CDN; only calls go over the socket.
import { DurableObject } from "cloudflare:workers";
import type { Compound } from "../shared/types";
import { simulate } from "../shared/sim";
import { loadPack, carIndex } from "./tools";
import type { Env } from "./index";

interface Player { pid: string; name: string; color: string; host: boolean; stops: { lap: number; cmp: Compound }[]; online: boolean }
interface RoomState {
  code: string; race: number; driver: string; msPerLap: number; laps: number;
  status: "lobby" | "running" | "done"; startAt: number | null; players: Player[];
  results?: { pid: string; name: string; delta: number; finish: number; legal: boolean; note: string | null }[];
}

const COLORS = ["#FF3D7F", "#FFB020", "#7CFF4F", "#B26BFF", "#FF7A3D", "#4FD1FF", "#FFE14F", "#FF5CF0"];

export class RaceRoom extends DurableObject<Env> {
  state: RoomState | null = null;

  async load(): Promise<RoomState | null> {
    if (!this.state) this.state = (await this.ctx.storage.get<RoomState>("s")) ?? null;
    return this.state;
  }
  async save() { if (this.state) await this.ctx.storage.put("s", this.state); }

  broadcast(msg: unknown) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(s); } catch { /* closed */ } }
  }
  publicState() { return { t: "room", state: this.state, now: Date.now() }; }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.endsWith("/init")) {
      const b = await req.json<{ code: string; race: number; driver: string; msPerLap: number; laps: number }>();
      this.state = { ...b, status: "lobby", startAt: null, players: [] };
      await this.save();
      return Response.json({ ok: true });
    }
    if (url.pathname.endsWith("/state")) return Response.json(await this.load());
    if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    if (!(await this.load())) return new Response("no such room", { status: 404 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const s = await this.load();
    if (!s) return;
    let m: any;
    try { m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (m.t === "hello") {
      const pid = String(m.pid ?? crypto.randomUUID()).slice(0, 40);
      ws.serializeAttachment({ pid });
      let p = s.players.find((x) => x.pid === pid);
      if (!p) {
        if (s.players.length >= 8) { ws.send(JSON.stringify({ t: "error", msg: "Room is full" })); return; }
        p = { pid, name: String(m.name ?? "Player").slice(0, 16) || "Player", color: COLORS[s.players.length % COLORS.length], host: s.players.length === 0, stops: [], online: true };
        s.players.push(p);
      } else { p.online = true; if (m.name) p.name = String(m.name).slice(0, 16); }
      await this.save();
      this.broadcast(this.publicState());
      return;
    }
    const pid = (ws.deserializeAttachment() as { pid?: string } | null)?.pid;
    const me = s.players.find((x) => x.pid === pid);
    if (!me) return;
    if (m.t === "start" && me.host && s.status === "lobby") {
      s.status = "running";
      s.startAt = Date.now() + 4000; // countdown
      await this.save();
      await this.ctx.storage.setAlarm(s.startAt + s.laps * s.msPerLap + 1500);
      this.broadcast(this.publicState());
      return;
    }
    if (m.t === "box" && s.status === "running" && s.startAt) {
      const p = (Date.now() - s.startAt) / s.msPerLap; // laps elapsed on the server clock
      if (p < 0) return;
      const cur = Math.floor(p) + 1;
      const inLap = p - Math.floor(p) < 0.85 ? cur : cur + 1; // too late in the lap to make the pit entry
      const cmp = String(m.cmp ?? "M").toUpperCase()[0] as Compound;
      const last = me.stops[me.stops.length - 1]?.lap ?? 0;
      if (!"SMHIW".includes(cmp) || inLap >= s.laps || inLap - last < 2) { ws.send(JSON.stringify({ t: "error", msg: "Can't box now" })); return; }
      me.stops.push({ lap: inLap, cmp });
      await this.save();
      this.broadcast({ t: "stop", pid: me.pid, name: me.name, lap: inLap, cmp });
      return;
    }
    if (m.t === "ping") ws.send(JSON.stringify({ t: "pong", now: Date.now(), c: m.c }));
  }

  async webSocketClose(ws: WebSocket) {
    const s = await this.load();
    const pid = (ws.deserializeAttachment() as { pid?: string } | null)?.pid;
    const p = s?.players.find((x) => x.pid === pid);
    if (p) { p.online = false; await this.save(); this.broadcast(this.publicState()); }
  }

  async alarm() {
    const s = await this.load();
    if (!s || s.status !== "running") return;
    const pack = await loadPack(this.env, s.race);
    const ci = carIndex(pack, s.driver);
    s.results = s.players.map((p) => {
      const r = simulate(pack, ci, { stops: p.stops });
      return { pid: p.pid, name: p.name, delta: r.delta, finish: r.finishPos, legal: r.legal, note: r.note };
    }).sort((a, b) => (a.legal === b.legal ? a.delta - b.delta : a.legal ? -1 : 1));
    s.status = "done";
    await this.save();
    try {
      const stmt = this.env.DB.prepare("INSERT INTO scores (race_id, driver, name, mode, stops, delta, finish_pos, real_pos, legal) VALUES (?,?,?,?,?,?,?,?,?)");
      await this.env.DB.batch(s.results.map((r) => stmt.bind(s.race, s.driver, r.name, "multi", JSON.stringify(s.players.find((p) => p.pid === r.pid)?.stops ?? []), r.delta, r.finish, pack.cars[ci].result.pos, r.legal ? 1 : 0)));
    } catch { /* leaderboard is best-effort */ }
    this.broadcast(this.publicState());
  }
}
