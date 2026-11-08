import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { useLocation } from "./lib";
import { Footer, Nav, Loading } from "./components";
import Home from "./pages/Home";
import Races from "./pages/Races";

const Watch = lazy(() => import("./pages/Watch"));
const Play = lazy(() => import("./pages/Play"));
const Lab = lazy(() => import("./pages/Lab"));
const Story = lazy(() => import("./pages/Story"));
const Garage = lazy(() => import("./pages/Garage"));

function App() {
  const loc = useLocation();
  const path = loc.split("?")[0];
  let page: React.ReactNode;
  let full = false;
  if (path === "/") page = <Home />;
  else if (path === "/races") page = <Races />;
  else if (path.startsWith("/watch/")) { page = <Watch id={Number(path.split("/")[2])} />; full = true; }
  else if (path.startsWith("/play")) { page = <Play path={path} />; full = path !== "/play"; }
  else if (path === "/lab") page = <Lab />;
  else if (path === "/garage") page = <Garage />;
  else if (path === "/how" || path === "/story") page = <Story />;
  else page = <div className="wrap" style={{ padding: "80px 24px" }}><h1 className="h2">Off track</h1><p className="muted">That page doesn't exist.</p></div>;
  return (
    <>
      <Nav />
      <Suspense fallback={<Loading />}>{page}</Suspense>
      {!full && <Footer />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
