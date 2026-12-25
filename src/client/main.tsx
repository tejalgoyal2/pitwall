import { StrictMode, Suspense, lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { useLocation } from "./lib";
import { Footer, Loading, Missing, Nav } from "./components";
import Home from "./pages/Home";

const Races = lazy(() => import("./pages/Races")), Watch = lazy(() => import("./pages/Watch")), Play = lazy(() => import("./pages/Play")), Garage = lazy(() => import("./pages/Garage")), Circuits = lazy(() => import("./pages/Circuits")), Lab = lazy(() => import("./pages/Lab")), Story = lazy(() => import("./pages/Story"));

const TITLES: [string, string][] = [["/races", "Races"], ["/watch", "Watch a race"], ["/play", "Play"], ["/garage", "Garage"], ["/circuits", "Circuits"], ["/lab", "Results"], ["/story", "How it works"], ["/how", "How it works"]];

function App() {
  const path = useLocation().split(/[?#]/)[0];
  useEffect(() => { const t = TITLES.find(([p]) => path.startsWith(p)); document.title = t ? `${t[1]} · Pit Wall` : "Pit Wall: pit, or stay out?"; }, [path]);
  const app = path.startsWith("/watch/") || path.startsWith("/play/") || path === "/circuits";
  const page = path === "/" ? <Home />
    : path === "/races" ? <Races />
    : path.startsWith("/watch/") ? <Watch id={Number(path.split("/")[2])} />
    : path.startsWith("/play") ? <Play path={path} />
    : path === "/garage" ? <Garage />
    : path === "/circuits" ? <Circuits />
    : path === "/lab" ? <Lab />
    : path === "/story" || path === "/how" ? <Story />
    : <Missing title="Nothing at this address">The page may have moved. The races are all still here.</Missing>;
  return <><Nav /><main><Suspense fallback={<Loading label="Loading" />}>{page}</Suspense></main>{!app && <Footer />}</>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
