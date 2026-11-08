import { useEffect, useRef, useState } from "react";
import type { StageCar, StageHandle, StageOptions } from "./stage";

function webgl() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

/** React wrapper: lazy-loads three.js and the stage only when a car is on screen. */
export function CarStage({ cars, view, height = 320, spin = true, boxes = false, ink = false, reflect = false, className, onReady }: {
  cars: StageCar[]; view?: StageOptions["view"]; height?: number | string; spin?: boolean; boxes?: boolean; ink?: boolean; reflect?: boolean; className?: string; onReady?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const h = useRef<StageHandle | null>(null);
  const [ok] = useState(webgl);
  const [ready, setReady] = useState(false);
  const key = JSON.stringify(cars);
  const first = useRef(cars);

  useEffect(() => {
    if (!ok || !canvas.current || !overlay.current) return;
    let dead = false;
    import("./stage").then(async ({ createStage }) => {
      if (dead || !canvas.current || !overlay.current) return;
      const s = await createStage({ canvas: canvas.current, overlay: overlay.current, cars: first.current, view, spin, boxes, ink, reflect });
      if (dead) { s.dispose(); return; }
      h.current = s;
      setReady(true);
      onReady?.();
    }).catch((e) => console.warn("stage", e));
    return () => { dead = true; h.current?.dispose(); h.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ok]);
  useEffect(() => { if (ready) h.current?.set(cars); /* eslint-disable-next-line */ }, [key, ready]);
  useEffect(() => { if (ready) h.current?.view(view); }, [view, ready]);

  if (!ok) return null;
  return (
    <div className={`car-stage${ready ? " ready" : ""}${className ? ` ${className}` : ""}`} style={{ height }}>
      <canvas ref={canvas} aria-label="3D car, drag to turn" />
      <div ref={overlay} className="stage-overlay" aria-hidden />
    </div>
  );
}
