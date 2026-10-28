"""Train the learned "box next lap?" model.

Split is by season, never by row, so laps of one race never leak across sets:
  train 2023–2024 · validate 2025 (early stopping + threshold) · test 2026 (reported)
The shipped model is refit on 2023–2025 with the validated settings and is
evaluated once on 2026.

Exports a compact tree ensemble that src/shared/gbm.ts evaluates in the
browser and the Worker (no Python at serve time).
"""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
df = pd.read_csv(ROOT / "data" / "ml" / "features.csv")
META = ["race", "year", "lap", "car", "code", "y", "cat"]
ALL = [c for c in df.columns if c not in META]
ENGINE = ["engine_delta", "engine_score"]
VARIANTS = {"gbm": ALL, "gbm-pure": [c for c in ALL if c not in ENGINE]}

TEST_YEAR = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
tr = df[df.year < TEST_YEAR - 1]
va = df[df.year == TEST_YEAR - 1]
te = df[df.year == TEST_YEAR]
trva = df[df.year < TEST_YEAR]
print(f"rows train={len(tr)} val={len(va)} test={len(te)} pos-rate={df.y.mean():.4f}")

PARAMS = dict(
    objective="binary", learning_rate=0.03, num_leaves=31, min_data_in_leaf=60,
    feature_fraction=0.85, bagging_fraction=0.85, bagging_freq=1, lambda_l2=2.0,
    verbose=-1, seed=7,
)


def best_threshold(y, p):
    best = (0, 0.5)
    for t in np.linspace(0.05, 0.9, 86):
        pr = p >= t
        tp = (pr & (y == 1)).sum()
        f1 = 2 * tp / max(1, pr.sum() + (y == 1).sum())
        if f1 > best[0]:
            best = (f1, float(t))
    return best[1]


def export(booster, feats, thr, path, extra):
    dump = booster.dump_model()
    trees = []
    for t in dump["tree_info"]:
        nodes = []  # flat arrays: feature, threshold, left, right, leaf value, default-left

        def walk(n):
            i = len(nodes)
            nodes.append(None)
            if "leaf_value" in n:
                nodes[i] = [-1, 0, 0, 0, round(n["leaf_value"], 6), 0]
                return i
            l = walk(n["left_child"])
            r = walk(n["right_child"])
            nodes[i] = [n["split_feature"], round(n["threshold"], 6), l, r, 0, 1 if n.get("default_left", True) else 0]
            return i

        walk(t["tree_structure"])
        trees.append(nodes)
    out = {"features": feats, "threshold": thr, "trees": trees, **extra}
    path.write_text(json.dumps(out, separators=(",", ":")))


report = {"split": {"train": "2023–2024", "val": str(TEST_YEAR - 1), "test": str(TEST_YEAR)},
          "rows": {"train": len(tr), "val": len(va), "test": len(te)}, "pos_rate": float(df.y.mean()), "variants": {}}
outdir = ROOT / "public" / "data" / "model"
outdir.mkdir(parents=True, exist_ok=True)
for name, feats in VARIANTS.items():
    dtr = lgb.Dataset(tr[feats], tr.y)
    dva = lgb.Dataset(va[feats], va.y)
    b = lgb.train(PARAMS, dtr, 3000, valid_sets=[dva], callbacks=[lgb.early_stopping(150, verbose=False)])
    iters = b.best_iteration or 300
    pv = b.predict(va[feats], num_iteration=iters)
    thr = best_threshold(va.y.values, pv)
    final = lgb.train(PARAMS, lgb.Dataset(trva[feats], trva.y), iters)
    pt = final.predict(te[feats])
    imp = final.feature_importance("gain")
    m = {
        "iterations": iters, "threshold": thr,
        "val_auc_pr": float(average_precision_score(va.y, pv)),
        "test_auc_roc": float(roc_auc_score(te.y, pt)) if te.y.nunique() > 1 else None,
        "test_auc_pr": float(average_precision_score(te.y, pt)) if te.y.nunique() > 1 else None,
        "test_brier": float(brier_score_loss(te.y, pt)),
        "test_logloss": float(log_loss(te.y, pt, labels=[0, 1])),
        "importance": sorted([[f, float(v)] for f, v in zip(feats, imp)], key=lambda x: -x[1]),
    }
    # reliability curve (10 bins) on test
    bins = np.clip((pt * 10).astype(int), 0, 9)
    m["reliability"] = [[float(pt[bins == k].mean()) if (bins == k).any() else None, float(te.y[bins == k].mean()) if (bins == k).any() else None, int((bins == k).sum())] for k in range(10)]
    report["variants"][name] = m
    export(final, feats, thr, outdir / f"{name}.json", {"name": name, "trained_on": f"2023–{TEST_YEAR - 1}", "iterations": iters})
    print(f"{name:9s} iters={iters} thr={thr:.2f} valPR={m['val_auc_pr']:.3f} testROC={m['test_auc_roc']:.3f} testPR={m['test_auc_pr']:.3f} brier={m['test_brier']:.4f}")
    print("   top:", ", ".join(f"{f}" for f, _ in m["importance"][:8]))

(ROOT / "data" / "ml" / "train_report.json").write_text(json.dumps(report, indent=1))
