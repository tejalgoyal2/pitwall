// Assemble public/data/eval.json from the backtest, training report and LLM sample.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const bt = read("data/ml/backtest.json");
if (!bt) throw new Error("run scripts/backtest.ts first");
const strip = (x: any) => (x ? { ...x, rows: undefined, label: x.prefer?.replace("@cf/meta/", "") } : null);
const variants = ["data/ml/llm_eval_70b.json", "data/ml/llm_eval_8b.json"].map(read).filter(Boolean).map(strip);
const out = { ...bt, train: read("data/ml/train_report.json"), box1: read("data/ml/box1_report.json"), llm: variants[0] ?? null, llmVariants: variants };
writeFileSync("public/data/eval.json", JSON.stringify(out));
console.log("eval.json", Math.round(JSON.stringify(out).length / 1024), "KB");
