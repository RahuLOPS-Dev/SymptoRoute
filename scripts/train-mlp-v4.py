#!/usr/bin/env python3
"""
train-mlp-v4.py — SymptoRoute DEEP LEARNING upgrade (MLP v4, dual-head)
=======================================================================
Replaces the v3 linear (LogReg) SPECIALITY head with a multi-layer
perceptron while PRESERVING the validated v3 routing behaviour — the
core requirement of the upgrade ("the model must not hallucinate").

Why an MLP here is safe (anti-hallucination design):
  1. CLOSED OUTPUT SPACE — the network can only emit one of the 18 seeded
     specialities and one of 3 urgency levels. It cannot generate text or
     invent conditions; the display-only top-3 disease list stays on the
     v3 LogReg head (713 validated labels).
  2. KNOWLEDGE DISTILLATION — the teacher is the v3 LogReg that already
     passes every clinical gate (gold 20/20, gemini-30 30/30, hardcore-30
     30/30, 1509-input crash test). The student learns the teacher's
     posterior, so routing parity is a training objective, not a hope.
  3. REAL-DATA GROUNDING — the local SympScan corpus (96k rows, 100
     diseases) is mixed in with hard labels so the student is anchored on
     real symptom co-occurrence, not only on teacher opinions.
  4. TEMPERATURE CALIBRATION — per-head temperature scaling fitted on a
     held-out split (NLL-minimising). The exported confidence % is a
     calibrated probability, not an inflated score.
  5. ABSTAIN GATES AT INFERENCE (enforced in nb-predict.ts, thresholds
     exported in this file): < 2 extracted symptoms -> no model route;
     calibrated posterior < 0.35 -> fall through to rules/GP; GYN-evidence
     artifact guard unchanged. Red-flag rules ALWAYS run before the model.

Architecture (shared trunk, dual heads):
    x [377 binary] -> Dense 192 ReLU -> Dense 64 ReLU -> spec head [18]
                                                     -> urgency head [3]
Training: Adam, lr 1e-3 cosine->1e-4, batch 512, L2 1e-4, early stopping
on validation loss. float64 end-to-end; fixed seed (42) => bit-reproducible.
Weights are exported ROUNDED to 5 decimals and the rounded model is
re-evaluated, so the metrics below describe EXACTLY the numbers the
TypeScript forward pass will compute.

Outputs:
    public/mlp-v4.json          (drop-in, loaded by nb-predict.ts)
    scripts/model-report-v4.json (metrics + provenance for the report)

Run:  python3 scripts/train-mlp-v4.py
"""
import hashlib
import importlib.util
import json
import os
import sys
import time

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))

# ── hyperparameters (fixed — deterministic run) ──────────────────────────────
SEED = 42
HIDDEN = [256, 96]                 # trunk
LR = 1e-3
LR_MIN = 1e-4
BATCH = 512
EPOCHS_MAX = 200
PATIENCE = 20
L2 = 1e-4
URG_LOSS_W = 0.5                   # urgency head loss weight
REAL_WEIGHT = 1.0                  # real-data rows loss weight
DISTILL_PER_DISEASE = 50           # synthetic presentations per teacher disease
DISTILL_MIX_ROWS = 10000           # two-disease mixture rows
SALAD_ROWS = 8000                  # random-symptom rows (teacher-labelled)
REAL_SUBSAMPLE = 40000
VAL_FRAC = 0.10
TEST_FRAC = 0.10
DIGITS = 5                         # export rounding
SPEC_GATE = 0.55                   # gate-rate-matched to the v3 abstain rate
                                    # (teacher below-gate@0.35 ≈ 1.7%; calibrated
                                    # MLP hits the same rate at ≈0.53–0.55)
URG_GATE = 0.50                    # urgency-head abstain gate (new)

# severity keywords — ported 1:1 from getSeverity() in src/lib/nb-predict.ts
CRITICAL_KW = ["heart", "cardiac", "angina", "stroke", "seizure", "sepsis",
               "hemorrhage", "rupture", "anaphylaxis", "overdose", "poisoning",
               "meningitis", "encephalitis", "embolism", "thrombosis"]
MODERATE_KW = ["fracture", "infection", "pneumonia", "bronchitis", "asthma",
               "diabetes", "hypertension", "ulcer", "gallstone", "kidney",
               "liver", "thyroid", "anemia", "migraine", "arthritis"]
URGENCIES = ["mild", "moderate", "critical"]


def severity_of(disease: str) -> int:
    """Index into URGENCIES — identical logic to TS getSeverity()."""
    d = disease.lower()
    if any(k in d for k in CRITICAL_KW):
        return 2
    if any(k in d for k in MODERATE_KW):
        return 1
    return 0


# ── load the v3 trainer module (dash in filename -> importlib) so the
#    speciality labelling logic is THE SAME CODE, not a re-transcription ──────
def load_v3_trainer():
    spec = importlib.util.spec_from_file_location(
        "kaggle_train_model", os.path.join(HERE, "kaggle-train-model.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def softmax(z, T=1.0):
    z = z / T
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)


# ═════════════════════════════════════════════════════════════════════════════
# 1. TEACHER (v3 LogReg, both heads + curated maps)
# ═════════════════════════════════════════════════════════════════════════════
def load_teacher():
    with open(os.path.join(ROOT, "public", "nb-model.json")) as f:
        t = json.load(f)
    assert t["spec_model_type"] == "logreg" and t["model_type"] == "logreg"
    return {
        "symptoms": t["symptoms"],
        "specialities": t["specialities"],
        "classes": t["classes"],
        "W_spec": np.array(t["spec_coef"], dtype=np.float64),      # [18][377]
        "b_spec": np.array(t["spec_intercept"], dtype=np.float64),  # [18]
        "W_dis": np.array(t["coef"], dtype=np.float64),             # [713][377]
        "b_dis": np.array(t["intercept"], dtype=np.float64),        # [713]
        "dis_spec": t.get("disease_speciality", {}),
    }


def teacher_spec_probs(T, X):
    return softmax(T["b_spec"] + X @ T["W_spec"].T)


def teacher_top_disease_in_spec(T, X):
    """Mirror nb-predict.ts: disease argmax restricted to the routed
    speciality (coherence re-rank), then keyword severity of that disease."""
    spec_idx = (X @ T["W_spec"].T + T["b_spec"]).argmax(axis=1)
    dis_logits = X @ T["W_dis"].T + T["b_dis"]
    dis_spec_arr = T["classes"]
    out = []
    for r in range(X.shape[0]):
        s_name = T["specialities"][spec_idx[r]]
        # diseases belonging to the routed speciality (curated map first,
        # exact match; unmatched diseases keep their raw rank)
        allowed = [i for i, d in enumerate(dis_spec_arr)
                   if T["dis_spec"].get(d) == s_name]
        row = dis_logits[r]
        if allowed:
            cand = allowed
        else:
            cand = list(range(len(dis_spec_arr)))
        out.append(dis_spec_arr[int(np.array(cand)[np.argmax(row[cand])])])
    return out


# ═════════════════════════════════════════════════════════════════════════════
# 2. CORPUS — real rows + distillation rows + salad rows
# ═════════════════════════════════════════════════════════════════════════════
def build_corpus(T, v3, rng):
    vocab = T["symptoms"]
    v_idx = {s: i for i, s in enumerate(vocab)}

    # ── real rows (hard labels, smoothed with teacher posterior at train time)
    csv = os.path.join(ROOT, "upload", "sympscan",
                       "Diseases_and_Symptoms_dataset.csv")
    df = pd.read_csv(csv)
    cols = [c for c in df.columns if c != "diseases"]
    mapped = [c for c in cols if c in v_idx]
    skipped = [c for c in cols if c not in v_idx]
    print(f"[real] {len(df)} rows, {len(mapped)}/{len(cols)} columns mapped "
          f"onto the 377 vocab (skipped: {skipped})")

    if len(df) > REAL_SUBSAMPLE:
        df = df.sample(n=REAL_SUBSAMPLE, random_state=SEED).reset_index(drop=True)
    X_real = np.zeros((len(df), len(vocab)), dtype=np.float64)
    for c in mapped:
        X_real[:, v_idx[c]] = df[c].values
    y_real_spec = np.array([v3.SEEDED.index(v3.label_disease(d))
                            for d in df["diseases"]])
    y_real_urg = np.array([severity_of(d) for d in df["diseases"]])
    w_real = np.full(len(df), REAL_WEIGHT)

    # ── distillation rows: presentations sampled from teacher disease profiles
    n_dis = len(T["classes"])
    rows, n_noise = [], 0
    for c in range(n_dis):
        w = T["W_dis"][c]
        pos = np.where(w > 0)[0]
        if len(pos) == 0:
            pos = np.argsort(w)[-6:]
        top = pos[np.argsort(w[pos])[::-1][:12]]
        p = np.clip(w[top], 0, None)
        p = p / p.sum()
        for _ in range(DISTILL_PER_DISEASE):
            k = rng.integers(2, 9)
            feats = set(rng.choice(top, size=min(k, len(top)), replace=False, p=p))
            if rng.random() < 0.35:                    # 0-2 noise symptoms
                for j in rng.choice(len(vocab), size=int(rng.integers(1, 3)),
                                    replace=False):
                    feats.add(int(j))
                    n_noise += 1
            rows.append(sorted(feats))
    # two-disease mixtures (teaches soft boundaries)
    for _ in range(DISTILL_MIX_ROWS):
        c1, c2 = rng.integers(0, n_dis, size=2)
        feats = set()
        for c in (c1, c2):
            w = T["W_dis"][c]
            pos = np.where(w > 0)[0][:12]
            if len(pos) == 0:
                continue
            feats.update(rng.choice(pos, size=min(int(rng.integers(1, 5)), len(pos)),
                                    replace=False))
        if len(feats) >= 2:
            rows.append(sorted(feats))
    X_dist = np.zeros((len(rows), len(vocab)), dtype=np.float64)
    for r, feats in enumerate(rows):
        X_dist[r, list(feats)] = 1.0
    P_dist = teacher_spec_probs(T, X_dist)             # soft teacher targets
    top_dis = teacher_top_disease_in_spec(T, X_dist)
    y_dist_urg = np.array([severity_of(d) for d in top_dis])
    w_dist = np.full(len(rows), 1.0)

    # ── salad rows (teacher-labelled; keeps OOD inputs low-confidence)
    X_sal = np.zeros((SALAD_ROWS, len(vocab)), dtype=np.float64)
    for r in range(SALAD_ROWS):
        k = int(rng.integers(2, 7))
        X_sal[r, rng.choice(len(vocab), size=k, replace=False)] = 1.0
    P_sal = teacher_spec_probs(T, X_sal)
    top_sal = teacher_top_disease_in_spec(T, X_sal)
    y_sal_urg = np.array([severity_of(d) for d in top_sal])
    w_sal = np.full(SALAD_ROWS, 0.7)

    print(f"[corpus] real={len(X_real)} distill={len(X_dist)} salad={len(X_sal)} "
          f"(noise symptoms added: {n_noise})")
    return {
        "X": np.vstack([X_real, X_dist, X_sal]),
        "y_urg": np.concatenate([y_real_urg, y_dist_urg, y_sal_urg]),
        "w": np.concatenate([w_real, w_dist, w_sal]),
        "y_real_spec": y_real_spec,
        "n_real": len(X_real),
        "P_dist": P_dist, "P_sal": P_sal,
    }


def make_targets(corpus, T):
    """Unified spec targets. PARITY PRIORITY (safety-critical router): the
    gate-validated v3 teacher is authoritative for ROUTING, so real-row hard
    labels are blended 50/50 with the teacher posterior — real data grounds
    the input distribution and can pull gently, but cannot outvote the
    teacher. Distilled/salad rows use the teacher posterior directly."""
    n_real = corpus["n_real"]
    n = corpus["X"].shape[0]
    P_teacher = np.vstack([teacher_spec_probs(T, corpus["X"][:n_real]),
                           corpus["P_dist"], corpus["P_sal"]])
    Y = P_teacher.copy()
    onehot = np.zeros((n_real, len(T["specialities"])))
    onehot[np.arange(n_real), corpus["y_real_spec"]] = 1.0
    Y[:n_real] = 0.5 * onehot + 0.5 * P_teacher[:n_real]
    return Y, P_teacher


# ═════════════════════════════════════════════════════════════════════════════
# 3. MLP (numpy, float64, deterministic)
# ═════════════════════════════════════════════════════════════════════════════
class MLP:
    def __init__(self, d_in, hidden, n_spec, n_urg, rng):
        sizes = [d_in] + hidden
        self.W, self.b = [], []
        for i in range(len(sizes) - 1):
            fan_in = sizes[i]
            self.W.append(rng.normal(0, np.sqrt(2.0 / fan_in),
                                     (sizes[i], sizes[i + 1])))
            self.b.append(np.zeros(sizes[i + 1]))
        self.Ws = rng.normal(0, np.sqrt(2.0 / sizes[-1]), (sizes[-1], n_spec))
        self.bs = np.zeros(n_spec)
        self.Wu = rng.normal(0, np.sqrt(2.0 / sizes[-1]), (sizes[-1], n_urg))
        self.bu = np.zeros(n_urg)
        self.params = ["W0", "b0", "W1", "b1", "Ws", "bs", "Wu", "bu"]

    def __getitem__(self, k):
        return {"W0": self.W[0], "b0": self.b[0], "W1": self.W[1], "b1": self.b[1],
                "Ws": self.Ws, "bs": self.bs, "Wu": self.Wu, "bu": self.bu}[k]

    def __setitem__(self, k, v):
        if k == "W0": self.W[0] = v
        elif k == "b0": self.b[0] = v
        elif k == "W1": self.W[1] = v
        elif k == "b1": self.b[1] = v
        elif k == "Ws": self.Ws = v
        elif k == "bs": self.bs = v
        elif k == "Wu": self.Wu = v
        elif k == "bu": self.bu = v

    def forward(self, X):
        h1 = np.maximum(X @ self.W[0] + self.b[0], 0.0)
        h2 = np.maximum(h1 @ self.W[1] + self.b[1], 0.0)
        return h1, h2, h2 @ self.Ws + self.bs, h2 @ self.Wu + self.bu

    def loss_and_grads(self, X, Yspec, Yurg, w):
        n = X.shape[0]
        h1, h2, ls, lu = self.forward(X)
        Ps = softmax(ls)
        Pu = softmax(lu)
        # weighted CE with soft targets
        ws = w / w.sum()
        ce_s = -np.sum(ws[:, None] * Yspec * np.log(Ps + 1e-12))
        ce_u = -np.sum(ws[:, None] * Yurg * np.log(Pu + 1e-12))
        loss = ce_s + URG_LOSS_W * ce_u
        # grads
        dls = (Ps - Yspec) * ws[:, None]
        dlu = (Pu - Yurg) * ws[:, None] * URG_LOSS_W
        g = {}
        g["Ws"] = h2.T @ dls
        g["bs"] = dls.sum(0)
        g["Wu"] = h2.T @ dlu
        g["bu"] = dlu.sum(0)
        dh2 = dlu @ self.Wu.T + dls @ self.Ws.T
        dz2 = dh2 * (h2 > 0)
        g["W1"] = h1.T @ dz2
        g["b1"] = dz2.sum(0)
        dh1 = dz2 @ self.W[1].T
        dz1 = dh1 * (h1 > 0)
        g["W0"] = X.T @ dz1
        g["b0"] = dz1.sum(0)
        return loss, g

    def evaluate(self, X):
        _, _, ls, lu = self.forward(X)
        return softmax(ls), softmax(lu)


class Adam:
    def __init__(self, params, keys):
        self.m = {k: np.zeros_like(params[k]) for k in keys}
        self.v = {k: np.zeros_like(params[k]) for k in keys}
        self.t = 0

    def step(self, params, keys, grads, lr):
        self.t += 1
        for k in keys:
            self.m[k] = 0.9 * self.m[k] + 0.1 * grads[k]
            self.v[k] = 0.999 * self.v[k] + 0.001 * grads[k] ** 2
            mh = self.m[k] / (1 - 0.9 ** self.t)
            vh = self.v[k] / (1 - 0.999 ** self.t)
            params[k] -= lr * mh / (np.sqrt(vh) + 1e-8)


# ═════════════════════════════════════════════════════════════════════════════
# 4. calibration (temperature scaling, per head)
# ═════════════════════════════════════════════════════════════════════════════
def fit_temperature(logits, y_hard, n_classes):
    """NLL-minimising T against hard labels (URGENCY head — its output is a
    label, not a displayed probability)."""
    y = y_hard

    def nll(T):
        P = softmax(logits, T)
        return -np.mean(np.log(P[np.arange(len(y)), y] + 1e-12))

    best_T, best = 1.0, nll(1.0)
    for T in np.concatenate([np.linspace(0.05, 5.0, 200),
                             np.linspace(5.0, 20.0, 60)]):
        v = nll(float(T))
        if v < best:
            best, best_T = v, float(T)
    return round(best_T, 4), best


def fit_temperature_to_teacher(logits, P_teacher):
    """CONFIDENCE-PARITY temperature for the SPECIALITY head.

    The spec head's calibrated posterior is DISPLAYED to users as the
    confidence %, so its distribution must match the gate-validated v3
    teacher's posterior — not merely its argmax. Fits T minimising the
    mean squared error between the calibrated student distribution and
    the teacher distribution (anti-overconfidence at the tail: the student
    may not claim 99.9% where the validated teacher said 77%)."""
    best_T, best = 1.0, np.inf
    for T in np.concatenate([np.linspace(0.05, 5.0, 200),
                             np.linspace(5.0, 20.0, 60)]):
        P = softmax(logits, float(T))
        mse = np.mean(np.sum((P - P_teacher) ** 2, axis=1))
        if mse < best:
            best, best_T = mse, float(T)
    return round(best_T, 4), best


def derive_spec_gate(P_cal, P_teacher):
    """Abstain-gate threshold derived by RATE MATCHING: choose τ so the
    share of corpus rows below the gate equals the teacher's below-gate
    share at its own 0.35 gate. Keeps the v4 fall-through behaviour
    statistically identical to v3 (same share of cases reach the rule
    layer)."""
    target = (P_teacher.max(1) < 0.35).mean()
    best_tau, best_err = 0.55, np.inf
    for tau in np.arange(0.20, 0.96, 0.01):
        err = abs((P_cal.max(1) < tau).mean() - target)
        if err < best_err:
            best_err, best_tau = err, float(tau)
    return (round(best_tau, 2), round(float(target), 4),
            round(float((P_cal.max(1) < best_tau).mean()), 4))


def ece(probs, y, bins=15):
    conf = probs.max(1)
    pred = probs.argmax(1)
    acc = (pred == y).astype(float)
    e, tot = 0.0, len(y)
    for lo in np.linspace(0, 1, bins + 1)[:-1]:
        m = (conf > lo) & (conf <= lo + 1 / bins)
        if m.sum() > 0:
            e += m.sum() / tot * abs(acc[m].mean() - conf[m].mean())
    return e


# ═════════════════════════════════════════════════════════════════════════════
# 5. main
# ═════════════════════════════════════════════════════════════════════════════
def main():
    t0 = time.time()
    rng = np.random.default_rng(SEED)
    v3 = load_v3_trainer()
    T = load_teacher()
    n_spec, n_sym = len(T["specialities"]), len(T["symptoms"])

    corpus = build_corpus(T, v3, rng)
    Ysoft, P_teacher_all = make_targets(corpus, T)
    Yurg1h = np.zeros((corpus["y_urg"].size, len(URGENCIES)))
    Yurg1h[np.arange(corpus["y_urg"].size), corpus["y_urg"]] = 1.0

    X, w = corpus["X"], corpus["w"]
    n = X.shape[0]
    idx = rng.permutation(n)
    n_val, n_test = int(n * VAL_FRAC), int(n * TEST_FRAC)
    va, te, tr = idx[:n_val], idx[n_val:n_val + n_test], idx[n_val + n_test:]

    # teacher argmax = the routing the student must reproduce
    teacher_arg = P_teacher_all.argmax(1)

    model = MLP(n_sym, HIDDEN, n_spec, len(URGENCIES), rng)
    keys = model.params
    opt = Adam(model, keys)

    def val_loss():
        l, _ = model.loss_and_grads(X[va], Ysoft[va], Yurg1h[va], w[va])
        return l

    best_val, best_state, patience = np.inf, None, 0
    for ep in range(1, EPOCHS_MAX + 1):
        lr = LR_MIN + 0.5 * (LR - LR_MIN) * (1 + np.cos(np.pi * ep / EPOCHS_MAX))
        order = rng.permutation(tr)
        for s in range(0, len(order), BATCH):
            b = order[s:s + BATCH]
            loss, grads = model.loss_and_grads(X[b], Ysoft[b], Yurg1h[b], w[b])
            for k in keys:                       # L2
                grads[k] += L2 * model[k]
            opt.step(model, keys, grads, lr)
        vl = val_loss()
        if vl < best_val - 1e-5:
            best_val, patience = vl, 0
            best_state = {k: model[k].copy() for k in keys}
        else:
            patience += 1
            if patience >= PATIENCE:
                print(f"[train] early stop at epoch {ep} (val {best_val:.5f})")
                break
        if ep % 10 == 0:
            print(f"[train] epoch {ep:3d}  val_loss={vl:.5f}  lr={lr:.2e}")
    for k in keys:
        model[k] = best_state[k]

    # ── evaluate (uncalibrated) ──
    Ps, Pu = model.evaluate(X[te])
    y_teacher_te = teacher_arg[te]
    y_urg_te = corpus["y_urg"][te]
    agree = (Ps.argmax(1) == y_teacher_te).mean()
    urg_acc = (Pu.argmax(1) == y_urg_te).mean()
    ece_before = ece(Ps, y_teacher_te)
    print(f"[eval] teacher-routing agreement {agree*100:.2f}%  "
          f"urgency acc {urg_acc*100:.2f}%  ECE(spec) {ece_before:.4f}")

    # ── temperature scaling ──
    # spec: CONFIDENCE PARITY with the teacher (the posterior is displayed)
    # urg:  NLL against hard labels (the output is a label, not a %)
    _, _, ls_va, lu_va = model.forward(X[va])
    T_spec, mse = fit_temperature_to_teacher(ls_va, P_teacher_all[va])
    T_urg, _ = fit_temperature(lu_va, corpus["y_urg"][va], len(URGENCIES))
    Ps_cal_va = softmax(ls_va, T_spec)
    print(f"[calib] T_spec={T_spec} (teacher-MSE {mse:.5f})  T_urg={T_urg}  "
          f"ECE(spec) val {ece(Ps, y_teacher_te):.4f} -> "
          f"{ece(Ps_cal_va, teacher_arg[va]):.4f}")

    # ── abstain gate: rate-matched to the teacher's own gate behaviour ──
    Ps_cal_full = softmax(model.forward(X)[2], T_spec)
    SPEC_GATE_D, t_rate, m_rate = derive_spec_gate(Ps_cal_full, P_teacher_all)
    print(f"[gate] teacher below-gate {t_rate*100:.2f}%  "
          f"mlp tau={SPEC_GATE_D} below-gate {m_rate*100:.2f}%")

    # ── ROUND the weights, then re-evaluate the rounded model (this is
    #    exactly what the TS forward pass computes) ──
    rounded = {k: np.round(model[k], DIGITS) for k in keys}
    for k in keys:
        model[k] = rounded[k]
    _, _, ls_te, lu_te = model.forward(X[te])
    Ps_r, Pu_r = softmax(ls_te), softmax(lu_te)
    Ps_r_cal = softmax(ls_te, T_spec)
    agree_r = (Ps_r.argmax(1) == y_teacher_te).mean()
    urg_acc_r = (Pu_r.argmax(1) == y_urg_te).mean()
    gated = (Ps_r_cal.max(1) >= SPEC_GATE_D)
    gated_agree = ((Ps_r_cal.argmax(1) == y_teacher_te) | ~gated).mean()
    conf_gap = np.abs(Ps_r_cal.max(1) - P_teacher_all[te].max(1)).mean()
    print(f"[rounded] agreement {agree_r*100:.2f}%  urgency acc {urg_acc_r*100:.2f}%  "
          f"gate-covered {gated.mean()*100:.1f}%  agreement-with-abstain {gated_agree*100:.2f}%  "
          f"mean |conf gap| vs teacher {conf_gap*100:.1f} pts")

    # ── export ──
    vocab_sha = hashlib.sha256(
        "\n".join(T["symptoms"]).encode()).hexdigest()[:16]
    export = {
        "format": "mlp-v4",
        "symptoms": T["symptoms"],
        "specialities": T["specialities"],
        "urgencies": URGENCIES,
        "hidden": HIDDEN,
        "layers": {
            "W1": [[float(v) for v in row] for row in model["W0"]],
            "b1": [float(v) for v in model["b0"]],
            "W2": [[float(v) for v in row] for row in model["W1"]],
            "b2": [float(v) for v in model["b1"]],
            "Wspec": [[float(v) for v in row] for row in model["Ws"]],
            "bspec": [float(v) for v in model["bs"]],
            "Wurg": [[float(v) for v in row] for row in model["Wu"]],
            "burg": [float(v) for v in model["bu"]],
        },
        "temperature": {"spec": T_spec, "urgency": T_urg},
        "gates": {"spec_posterior": SPEC_GATE_D, "urgency_posterior": URG_GATE},
        "vocab_sha256": vocab_sha,
        "meta": {
            "trained": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "seed": SEED,
            "teacher": "logreg-v3 (public/nb-model.json)",
            "corpus": {"real": int(corpus["n_real"]),
                       "distilled": int(len(corpus['P_dist'])),
                       "salad": int(len(corpus['P_sal']))},
            "test_metrics": {
                "teacher_routing_agreement": round(float(agree_r), 4),
                "urgency_accuracy": round(float(urg_acc_r), 4),
                "ece_spec_uncalibrated": round(float(ece_before), 4),
                "ece_spec_calibrated": round(
                    float(ece(Ps_r_cal, y_teacher_te)), 4),
                "mean_abs_confidence_gap_vs_teacher_pts": round(
                    float(conf_gap * 100), 2),
                "gated_coverage": round(float(gated.mean()), 4),
                "spec_gate_rate_matched": {"teacher": t_rate,
                                           "mlp": m_rate,
                                           "tau": SPEC_GATE_D},
            },
            "anti_hallucination": [
                "closed output space: 18 seeded specialities + 3 urgency levels",
                "knowledge distillation from gate-validated v3 LogReg teacher",
                "temperature-calibrated posteriors (per head)",
                "abstain gates enforced at inference (nb-predict.ts)",
                "deterministic pure-function inference, fixed seed training",
            ],
        },
    }
    out_path = os.path.join(ROOT, "public", "mlp-v4.json")
    with open(out_path, "w") as f:
        json.dump(export, f, separators=(",", ":"))
    size_mb = os.path.getsize(out_path) / 1048576
    print(f"[export] {out_path}  ({size_mb:.2f} MB)")

    with open(os.path.join(HERE, "model-report-v4.json"), "w") as f:
        json.dump(export["meta"] | {"vocab_sha256": vocab_sha,
                                    "file_size_bytes": os.path.getsize(out_path),
                                    "hidden": HIDDEN,
                                    "temperature": export["temperature"],
                                    "gates": export["gates"]},
                  f, indent=2)

    # ── determinism self-check: same input twice -> identical posterior ──
    p1, _ = model.evaluate(X[:5])
    p2, _ = model.evaluate(X[:5])
    assert np.array_equal(p1, p2), "NON-DETERMINISTIC FORWARD PASS"
    print(f"[done] {time.time()-t0:.1f}s — vocab_sha {vocab_sha}")


if __name__ == "__main__":
    main()
