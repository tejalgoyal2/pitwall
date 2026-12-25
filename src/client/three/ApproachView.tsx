import { useEffect, useRef, useState } from "react";
import type { CarSpec } from "./car";
import type { Approach, Place } from "./approach";
import { reducedMotion, webgl } from "./RoomView";

/** People who ask their browser to save data get the picture and the game, without the 3D. */
const saving = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/** The pit-entry scene. A still of its first frame stands in until the real one is running, so the words and buttons never wait for it. */
export function ApproachView({ car, place, shown, onReady, label }: { car: CarSpec; place: Place; /** the place the 3D is showing now; null while it is still being fetched */ shown: Place | null; onReady: (a: Approach, place: Place) => void; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), [ready, setReady] = useState(false);
  useEffect(() => {
    if (!canvas.current || !webgl() || saving()) return; let dead = false, a: Approach | null = null;
    import("./approach").then(({ createApproach }) => (dead ? null : createApproach({ canvas: canvas.current!, car, place, reduced: reducedMotion() }))).then((r) => { if (!r) return; if (dead) return r.dispose(); a = r; setReady(true); onReady(r, place); }).catch((e) => console.warn("3D pit entry", e));
    return () => { dead = true; a?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <canvas ref={canvas} className={`room-canvas${ready ? " ready" : ""}`} role="img" aria-label={label} />
      <img className={`room-still${shown === place ? " gone" : ""}`} src={`/scenes/${place.toLowerCase()}_still.webp`} alt="" decoding="async" {...{ fetchpriority: "high" }} />
    </>
  );
}
