// Multiplayer "Beat the Pit Wall" room. One Durable Object per room code owns
// the authoritative clock and the ledger of pit calls; it validates every call
// against its own clock (so a slow or cheating client can't box in the past),
// relays calls to everyone, and scores the race with the shared judge at the end.
// Race data itself is static and comes from the CDN; only calls go over the socket.
//
// v0.4: rooms know who invited whom (the host), carry a running head-to-head
// tally into rematches, and relay short pit-wall radio calls between friends.
import { DurableObject } from "cloudflare:workers";
import type { Compound } from "../shared/types";
import { simulate } from "../shared/sim";
import { loadPack, carIndex } from "./tools";
import type { Env } from "./index";

interface Player { pid: string; name: string; color: string; host: boolean; stops: { lap: number; cmp: Compound }[]; online: boolean; joinedAt: number }
interface RoomState {
  code: string; race: number; driver: string; msPerLap: number; laps: number;
  status: "lobby" | "running" | "done"; startAt: number | null; players: Player[];
  results?: { pid: string; name: string; delta: number; finish: number; legal: boolean; note: string | null }[];
  /** head-to-head wins by player id, carried from room to room by rematches */
  series?: Record<string, number>;
  /** which race of the series this is (1 = first) */
  round?: number;
  next?: string; // rematch room code, once the host has asked for one
  createdAt?: number;
}

// Friends get these. "You" is always yellow and BOX-1 is always violet, so neither is here.
const COLORS = ["#2fbf95", "#ff7a59", "#5bb8f0", "#f28bb8", "#9bd13c", "#d9a37a", "#4fd3d8", "#c9c7de"];
export const RADIO = ["Box, box!", "Stay out", "Good call", "That's a mistake", "Undercut's on", "Push now", "Copy", "Tyres are gone"];

export function roomCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => a[b % a.length]).join("");
}

/** The browser keeps a secret; everyone else, including /state, only ever sees this hash of it. Matches publicId() in client/play/me.ts. */
export async function publicId(key: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pit-wall:${key}`));
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

const clean = (s: unknown) => String(s ?? "").replace(/[^\p{L}\p{N} _.'-]/gu, "").trim().slice(0, 16);

export class RaceRoom extends DurableObject<Env> {
  state: RoomState | null = null;
  lastSay = new Map<string, number>();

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
      const b = await req.json<{ code: string; race: number; driver: string; msPerLap: number; laps: number; series?: Record<string, number>; round?: number; players?: Player[] }>();
      this.state = {
        code: b.code, race: b.race, driver: b.driver, msPerLap: b.msPerLap, laps: b.laps,
        status: "lobby", startAt: null, players: (b.players ?? []).map((p) => ({ ...p, stops: [], online: false })),
        series: b.series ?? {}, round: b.round ?? 1, createdAt: Date.now(),
      };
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
      const key = String(m.key ?? "");
      if (key.length < 16 || key.length > 80) { ws.send(JSON.stringify({ t: "error", msg: "Reload the page to join" })); return; }
      const pid = await publicId(key);
      let p = s.players.find((x) => x.pid === pid);
      if (!p) {
        if (s.status !== "lobby") { ws.send(JSON.stringify({ t: "error", msg: "This race has already started" })); return; }
        if (s.players.length >= 8) { ws.send(JSON.stringify({ t: "error", msg: "Room is full" })); return; }
        const used = new Set(s.players.map((x) => x.color));
        p = { pid, name: clean(m.name) || "Player", color: COLORS.find((c) => !used.has(c)) ?? COLORS[s.players.length % COLORS.length], host: !s.players.some((x) => x.host), stops: [], online: true, joinedAt: Date.now() };
        s.players.push(p);
        if (s.players.length > 1) this.broadcast({ t: "joined", pid: p.pid, name: p.name });
      } else { p.online = true; if (clean(m.name)) p.name = clean(m.name); }
      ws.serializeAttachment({ pid });
      await this.save();
      this.broadcast(this.publicState());
      return;
    }
    const pid = (ws.deserializeAttachment() as { pid?: string } | null)?.pid;
    const me = s.players.find((x) => x.pid === pid);
    if (!me) return;
    if (m.t === "start" && me.host && s.status === "lobby") {
      s.status = "running";
      s.startAt = Date.now() + 4200; // five lights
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
      if (!"SMHIW".includes(cmp) || inLap >= s.laps || inLap - last < 2) { ws.send(JSON.stringify({ t: "error", msg: "You can't pit now" })); return; }
      me.stops.push({ lap: inLap, cmp });
      await this.save();
      this.broadcast({ t: "stop", pid: me.pid, name: me.name, lap: inLap, cmp });
      return;
    }
    if (m.t === "say") {
      const k = Number(m.k);
      const now = Date.now();
      if (!Number.isInteger(k) || k < 0 || k >= RADIO.length || now - (this.lastSay.get(me.pid) ?? 0) < 1500) return;
      this.lastSay.set(me.pid, now);
      this.broadcast({ t: "say", pid: me.pid, name: me.name, color: me.color, k, at: now });
      return;
    }
    if (m.t === "rematch" && me.host && s.status === "done") {
      if (s.next) { this.broadcast({ t: "rematch", code: s.next }); return; }
      let race = s.race, driver = s.driver, laps = s.laps;
      if (m.race && Number(m.race) !== s.race) {
        try {
          const pack = await loadPack(this.env, Number(m.race));
          race = pack.id; laps = pack.laps;
          const fin = pack.cars.filter((c) => c.result.pos && !c.result.dnf).sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99));
          driver = m.driver ? pack.cars[carIndex(pack, String(m.driver))].code : (fin[Math.min(5, fin.length - 1)] ?? pack.cars[0]).code;
        } catch { ws.send(JSON.stringify({ t: "error", msg: "Couldn't load that race" })); return; }
      }
      const code = roomCode();
      const stub = this.env.ROOMS.get(this.env.ROOMS.idFromName(code));
      await stub.fetch("https://room/init", {
        method: "POST",
        body: JSON.stringify({ code, race, driver, msPerLap: s.msPerLap, laps, series: s.series, round: (s.round ?? 1) + 1, players: s.players.map((p) => ({ pid: p.pid, name: p.name, color: p.color, host: p.host, joinedAt: p.joinedAt })) }),
      });
      s.next = code;
      await this.save();
      this.broadcast({ t: "rematch", code });
      return;
    }
    if (m.t === "ping") ws.send(JSON.stringify({ t: "pong", now: Date.now(), c: m.c }));
  }

  async webSocketClose(ws: WebSocket) {
    const s = await this.load();
    const pid = (ws.deserializeAttachment() as { pid?: string } | null)?.pid;
    const p = s?.players.find((x) => x.pid === pid);
    const elsewhere = this.ctx.getWebSockets().some((o) => o !== ws && (o.deserializeAttachment() as { pid?: string } | null)?.pid === pid);
    if (p && !elsewhere) { p.online = false; await this.save(); this.broadcast(this.publicState()); }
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
    // head-to-head: the best legal strategist takes the round (ties under 0.05 s go to nobody)
    const [w, r2] = s.results;
    if (s.results.length > 1 && w?.legal && (!r2?.legal || r2.delta - w.delta >= 0.05)) {
      s.series = { ...(s.series ?? {}), [w.pid]: (s.series?.[w.pid] ?? 0) + 1 };
    }
    s.status = "done";
    await this.save();
    try {
      const stmt = this.env.DB.prepare("INSERT INTO scores (race_id, driver, name, mode, stops, delta, finish_pos, real_pos, legal) VALUES (?,?,?,?,?,?,?,?,?)");
      await this.env.DB.batch(s.results.map((r) => stmt.bind(s.race, s.driver, r.name, "multi", JSON.stringify(s.players.find((p) => p.pid === r.pid)?.stops ?? []), r.delta, r.finish, pack.cars[ci].result.pos, r.legal ? 1 : 0)));
    } catch { /* leaderboard is best-effort */ }
    this.broadcast(this.publicState());
  }
}
