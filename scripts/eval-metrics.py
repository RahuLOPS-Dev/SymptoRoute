#!/usr/bin/env python3
"""
eval-metrics.py — full metric suite for the DEPLOYED v3 model.

Evaluates public/nb-model.json (the exact rounded weights running in the app)
on the reproduced hold-out split from training (train_test_split, test_size=0.2,
stratify=disease, random_state=42 — identical to scripts/kaggle_train_model.py).

Metrics
-------
Speciality head (18 classes, powers routing + confidence %):
  top-1 accuracy, balanced accuracy, macro/weighted F1,
  multiclass Brier, log loss, ECE (15 bins), gate coverage & routed accuracy.
Disease head (713 classes, powers "top-3 conditions" display):
  top-1/3/5 accuracy, balanced accuracy, macro F1, multiclass Brier.

Usage: python3 scripts/eval-metrics.py --data /tmp/data.csv
"""
import argparse
import json
import time

import numpy as np
import pandas as pd
from sklearn.metrics import (
    balanced_accuracy_score,
    f1_score,
    log_loss,
    accuracy_score,
)
from sklearn.model_selection import train_test_split

GATE = 0.35  # SPEC_POSTERIOR_GATE in src/lib/nb-predict.ts


def softmax(s: np.ndarray) -> np.ndarray:
    s = s - s.max(axis=1, keepdims=True)
    e = np.exp(s)
    return e / e.sum(axis=1, keepdims=True)


def topk_acc(probs: np.ndarray, y_idx: np.ndarray, k: int) -> float:
    if k == 1:
        return float((probs.argmax(axis=1) == y_idx).mean())
    topk = np.argpartition(-probs, k - 1, axis=1)[:, :k]
    return float(np.mean([y_idx[i] in topk[i] for i in range(len(y_idx))]))


def multiclass_brier(probs: np.ndarray, y_idx: np.ndarray) -> float:
    """BS = (1/N) Σ_n Σ_k (p_nk − y_nk)²  — range 0 (perfect) .. K (never)."""
    n, k = probs.shape
    onehot = np.zeros_like(probs)
    onehot[np.arange(n), y_idx] = 1.0
    return float(((probs - onehot) ** 2).sum(axis=1).mean())


def ece(probs: np.ndarray, y_idx: np.ndarray, bins: int = 15) -> float:
    """Expected calibration error of the max-prob confidence."""
    conf = probs.max(axis=1)
    hit = (probs.argmax(axis=1) == y_idx).astype(np.float64)
    edges = np.linspace(0.0, 1.0, bins + 1)
    total = 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.sum() > 0:
            total += m.sum() / len(conf) * abs(conf[m].mean() - hit[m].mean())
    return float(total)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, help="path to the Kaggle data.csv")
    ap.add_argument("--model", default="public/nb-model.json")
    ap.add_argument("--out", default="scripts/metrics-v3-full.json")
    args = ap.parse_args()

    t0 = time.time()
    print(f"1. Loading model {args.model}")
    with open(args.model) as f:
        model = json.load(f)
    sym_model = model["symptoms"]
    print(f"   {len(model['classes'])} diseases, {len(sym_model)} symptoms, "
          f"spec head={model.get('spec_model_type')}, disease head={model.get('model_type')}")

    print(f"2. Loading data {args.data}")
    header = pd.read_csv(args.data, nrows=0).columns.tolist()
    sym_cols = [c for c in header if c != "diseases"]
    dtypes = {c: np.int8 for c in sym_cols}
    df = pd.read_csv(args.data, dtype=dtypes)
    y = df["diseases"].str.strip().to_numpy()

    # Align X columns to the model's symptom order ('_'->' ' naming)
    col_of = {c.replace("_", " "): c for c in sym_cols}
    missing = [s for s in sym_model if s not in col_of]
    assert not missing, f"symptoms missing from data: {missing[:5]}"
    X = df[[col_of[s] for s in sym_model]].to_numpy(dtype=np.int8)
    print(f"   {X.shape[0]} rows x {X.shape[1]} symptoms, {len(set(y))} diseases")

    # Speciality labels: use the exported curated map (identical to training)
    ds_map = model["disease_speciality"]
    y_spec = np.array([ds_map[d] for d in y])

    # Reproduce the training split EXACTLY (same call, same seed, same stratify)
    idx_tr, idx_te = train_test_split(np.arange(len(y)), test_size=0.2,
                                      stratify=y, random_state=42)
    X_te = X[idx_te].astype(np.float32)
    y_te, ys_te = y[idx_te], y_spec[idx_te]
    print(f"3. Split reproduced: {len(idx_tr)} train / {len(idx_te)} test "
          f"(stratified by disease, seed 42)")

    # ── Speciality head ─────────────────────────────────────────────────────
    print("4. Speciality head (18 classes)")
    S = model["specialities"]
    sc = np.array(model["spec_intercept"], dtype=np.float32) + \
        X_te @ np.array(model["spec_coef"], dtype=np.float32).T
    p_spec = softmax(sc.astype(np.float64))
    pred_s = np.array([S[i] for i in p_spec.argmax(axis=1)])
    ys_idx = np.array([S.index(s) for s in ys_te])

    s_acc = accuracy_score(ys_te, pred_s)
    s_bal = balanced_accuracy_score(ys_te, pred_s)
    s_f1m = f1_score(ys_te, pred_s, labels=S, average="macro", zero_division=0)
    s_f1w = f1_score(ys_te, pred_s, average="weighted", zero_division=0)
    s_brier = multiclass_brier(p_spec, ys_idx)
    s_ll = log_loss(ys_idx, p_spec, labels=list(range(len(S))))
    s_ece = ece(p_spec, ys_idx)
    conf = p_spec.max(axis=1)
    gated = conf >= GATE
    g_cov = float(gated.mean())
    g_acc = float((pred_s[gated] == ys_te[gated]).mean()) if gated.any() else float("nan")
    print(f"   top-1 acc      {s_acc*100:6.2f}%")
    print(f"   balanced acc   {s_bal*100:6.2f}%")
    print(f"   macro F1       {s_f1m:.4f}")
    print(f"   weighted F1    {s_f1w:.4f}")
    print(f"   Brier (multi)  {s_brier:.4f}   (normalized {s_brier/2:.4f})")
    print(f"   log loss       {s_ll:.4f}")
    print(f"   ECE @15 bins   {s_ece:.4f}")
    print(f"   gate ≥{GATE}: coverage {g_cov*100:.1f}%, routed acc {g_acc*100:.2f}%")
    print(f"   mean confidence {conf.mean()*100:.1f}%")

    # per-class recall (18 rows)
    per_class = {}
    for i, s in enumerate(S):
        m = ys_idx == i
        if m.sum() > 0:
            per_class[s] = {
                "n_test": int(m.sum()),
                "recall": float((p_spec.argmax(axis=1)[m] == i).mean()),
            }

    # ── Disease head ────────────────────────────────────────────────────────
    print("5. Disease head (713 classes)")
    D = model["classes"]
    sd = np.array(model["intercept"], dtype=np.float32) + \
        X_te @ np.array(model["coef"], dtype=np.float32).T
    p_dis = softmax(sd.astype(np.float64))
    d_idx = {c: i for i, c in enumerate(D)}
    yd_idx = np.array([d_idx.get(c, -1) for c in y_te])

    d_top1 = topk_acc(p_dis, yd_idx, 1)
    d_top3 = topk_acc(p_dis, yd_idx, 3)
    d_top5 = topk_acc(p_dis, yd_idx, 5)
    pred_d = p_dis.argmax(axis=1)
    m_known = yd_idx >= 0
    d_bal = balanced_accuracy_score(yd_idx[m_known], pred_d[m_known])
    d_f1m = f1_score(yd_idx[m_known], pred_d[m_known], average="macro", zero_division=0)
    d_brier = multiclass_brier(p_dis, np.clip(yd_idx, 0, None))
    print(f"   top-1  {d_top1*100:6.2f}%")
    print(f"   top-3  {d_top3*100:6.2f}%")
    print(f"   top-5  {d_top5*100:6.2f}%")
    print(f"   balanced acc   {d_bal*100:6.2f}%")
    print(f"   macro F1       {d_f1m:.4f}")
    print(f"   Brier (multi)  {d_brier:.4f}")

    report = {
        "model": "public/nb-model.json (v3, logreg both heads, 5-digit rounded)",
        "eval_protocol": "hold-out 20% (49,389 rows), stratified by disease, seed 42 — "
                         "reproduced identically to training; metrics computed on the "
                         "deployed exported weights",
        "speciality_head": {
            "top1_accuracy": round(s_acc, 5),
            "balanced_accuracy": round(s_bal, 5),
            "macro_f1": round(s_f1m, 5),
            "weighted_f1": round(s_f1w, 5),
            "brier_multiclass": round(s_brier, 5),
            "brier_normalized": round(s_brier / 2, 5),
            "log_loss": round(s_ll, 5),
            "ece_15bins": round(s_ece, 5),
            "mean_confidence": round(float(conf.mean()), 5),
            "gate": {
                "threshold": GATE,
                "coverage": round(g_cov, 5),
                "routed_accuracy": round(g_acc, 5),
            },
            "per_class_recall": per_class,
        },
        "disease_head": {
            "top1_accuracy": round(d_top1, 5),
            "top3_accuracy": round(d_top3, 5),
            "top5_accuracy": round(d_top5, 5),
            "balanced_accuracy": round(d_bal, 5),
            "macro_f1": round(d_f1m, 5),
            "brier_multiclass": round(d_brier, 5),
        },
        "runtime_sec": round(time.time() - t0, 1),
    }
    with open(args.out, "w") as f:
        json.dump(report, f, indent=2)
    print(f"\n6. Report written to {args.out} ({report['runtime_sec']}s)")


if __name__ == "__main__":
    main()
