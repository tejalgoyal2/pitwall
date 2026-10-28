// Assemble public/data/eval.json from the backtest, training report and LLM sample.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const bt = read("data/ml/backtest.json");
if (!bt) throw new Error("run scripts/backtest.ts first");
const out = { ...bt, train: read("data/ml/train_report.json"), llm: read("data/ml/llm_eval.json") };
writeFileSync("public/data/eval.json", JSON.stringify(out));
console.log("eval.json", Math.round(JSON.stringify(out).length / 1024), "KB");
