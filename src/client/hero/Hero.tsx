import { useEffect, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import type { HeroHandle } from "./scene";

export const HERO = { race: 9189, lap: 37, hunter: "VER", hunted: "LEC", lengthM: 6201 } as const;

function webgl() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

/** Transparent canvas laid over the page; the headline sits beside it, not on it. */
export function Hero({ pack, onPhase, fallback }: { pack: RacePack; onPhase?: (p: "chase" | "crane" | "map") => void; fallback: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const handle = useRef<HeroHandle | null>(null);
  const [ok, setOk] = useState(() => webgl());
  const cb = useRef(onPhase); cb.current = onPhase;

  useEffect(() => {
    if (!ok || !canvas.current || !overlay.current) return;
    let dead = false;
    import("./scene").then(async ({ createHero, carFonts }) => {
      await carFonts();
      if (dead || !canvas.current || !overlay.current) return;
      try {
        handle.current = createHero({
          pack, canvas: canvas.current, overlay: overlay.current,
          lengthM: HERO.lengthM, lap: HERO.lap, hunter: HERO.hunter, hunted: HERO.hunted,
          reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
          onPhase: (p) => cb.current?.(p),
          layout: () => (innerWidth >= 900 ? "wide" : "tall"),
        });
      } catch (e) { console.warn("hero fallback", e); setOk(false); }
    }).catch(() => setOk(false));
    return () => { dead = true; handle.current?.dispose(); handle.current = null; };
  }, [pack, ok]);

  if (!ok) return <>{fallback}</>;
  return (
    <div className="hero-stage">
      <canvas ref={canvas} className="hero-canvas" />
      <div ref={overlay} className="hero-overlay" aria-hidden />
      <div className="hero-ctl">
        <button className="chip" onClick={() => handle.current?.skip()}>Skip intro</button>
        <button className="chip" onClick={() => handle.current?.replay()}>Replay</button>
      </div>
    </div>
  );
}
