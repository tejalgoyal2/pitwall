import { useState } from "react";
import type { Strategy } from "../../shared/sim";
import { loadModel, loadPack, useAsync } from "../lib";
import { Loading, Missing } from "../components";
import { Setup } from "../play/Setup";
import { Game } from "../play/Game";
import { RoomPage } from "../play/RoomPage";

export default function Play({ path }: { path: string }) {
  if (path.startsWith("/play/room/")) { const c = path.split("/")[3].toUpperCase(); return <RoomPage key={c} code={c} />; }
  if (path === "/play/solo") return <Solo key={location.search} />;
  return <Setup key={location.search} />;
}

function Solo() {
  const qs = new URLSearchParams(location.search), race = Number(qs.get("race")) || 9850;
  const pack = useAsync(() => loadPack(race), [race]), model = useAsync(loadModel, []);
  const [stops, setStops] = useState<Strategy["stops"]>([]), [run, setRun] = useState(0);
  if (pack.error || model.error) return <Missing title="That race isn't here">It may have been a mistyped link.</Missing>;
  if (!pack.data || !model.data) return <Loading />;
  const ci = Math.max(0, pack.data.cars.findIndex((c) => c.code === qs.get("driver")));
  return <Game key={run} pack={pack.data} model={model.data} ci={ci} stops={stops} onBox={(s) => setStops((x) => [...x, s])} onUndo={() => setStops((x) => x.slice(0, -1))} onRestart={() => { setStops([]); setRun((r) => r + 1); }} />;
}
