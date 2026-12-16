#!/usr/bin/env python3
"""
SymptoRoute model trainer (v3) — Kaggle-ready
=============================================
Trains on the "Symptoms to Diseases" dataset (abhishekgodara/symptoms-to-diseases,
data.csv: 246,945 rows x 377 binary symptom columns x 713 diseases).

Heads trained
-------------
1. DISEASE head    (713 classes) -> powers the "top-3 possible conditions" display
2. SPECIALITY head (18 classes)  -> powers the actual doctor routing + confidence %

Candidate models (small file size + high accuracy + exportable to the app's
pure-TypeScript JSON inference — no Python needed at runtime):
  - BernoulliNB            (current baseline, smallest)
  - LogisticRegression     (multinomial, usually much more accurate, same size)

The script automatically:
  - compares candidates on a stratified 80/20 split (accuracy, top-3, macro-F1,
    exported JSON size),
  - picks the best head per task,
  - verifies the exported JSON reproduces sklearn predictions exactly,
  - writes nb-model.json (drop-in replacement for public/nb-model.json) and
    model-report.json to /kaggle/working.

Run on Kaggle:  paste into a notebook cell (or Script), attach the dataset,
Run All, then download nb-model.json from the Output panel.
Run locally:    python3 kaggle-train-model.py --data data.csv --sample 50000
"""
import argparse
import glob
import gzip
import json
import os
import sys
import time
import warnings

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import BernoulliNB

# ─────────────────────────────────────────────────────────────────────────────
# The 18 specialities seeded in the SymptoRoute Doctor table (EXACT strings —
# the exported model must use these so doctor lookups keep matching).
# ─────────────────────────────────────────────────────────────────────────────
SEEDED = [
    "General physician", "Gynecologist", "Dermatologists", "Gastroenterologist",
    "Cardiologist", "Neurologist", "Pulmonologist", "Endocrinologist",
    "Orthopedist", "Rheumatologist", "ENT Specialist", "Urologist",
    "General Surgeon", "Vascular Surgeon", "Infectious Disease Specialist",
    "Pediatricians", "Oncologist", "Ophthalmologist",
]

# Keyword auto-label (broad strokes). Ported 1:1 from scripts/train-nb.ts.
KEYWORDS = [
    ("Cardiologist", ["heart", "cardiac", "angina", "coronary", "myocardial", "arrhythmia", "hypertension"]),
    ("Neurologist", ["brain", "nerve", "neurologic", "seizure", "epilepsy", "migraine", "stroke", "paralysis", "meningitis"]),
    ("Pulmonologist", ["lung", "respiratory", "asthma", "pneumonia", "bronchitis", "pulmonary", "tuberculosis", "copd"]),
    ("Gastroenterologist", ["stomach", "gastric", "liver", "hepatitis", "bowel", "colon", "intestin", "esophag", "ulcer", "pancreat", "gallbladder", "cirrhosis", "appendic"]),
    ("Orthopedist", ["bone", "joint", "fracture", "arthritis", "spine", "knee", "hip", "shoulder", "ligament", "osteoporosis", "spondyl"]),
    ("Dermatologists", ["skin", "rash", "acne", "eczema", "dermatitis", "psoriasis", "hair", "nail", "melanoma", "hives"]),
    ("Endocrinologist", ["diabetes", "thyroid", "hormone", "adrenal", "pituitary", "metabolic", "hypoglycemia"]),
    ("Urologist", ["kidney", "urinary", "bladder", "prostate", "renal", "ureter", "uti"]),
    ("ENT Specialist", ["ear", "nose", "sinus", "tonsil", "pharyng", "laryng", "hearing", "tinnitus"]),
    ("Ophthalmologist", ["eye", "vision", "cataract", "glaucoma", "conjunctiv", "retina", "corneal", "optic"]),
    ("Gynecologist", ["menstrual", "uterus", "ovarian", "cervical", "vaginal", "pregnancy", "pcos", "endometri"]),
    ("Rheumatologist", ["lupus", "rheumatoid", "autoimmune", "fibromyalgia", "vasculitis"]),
    ("Infectious Disease Specialist", ["sepsis", "malaria", "dengue", "typhoid", "hiv", "infection", "abscess"]),
    ("Oncologist", ["cancer", "tumor", "tumour", "oncolog", "chemo", "carcinoma", "metastas", "malignan"]),
]

# CURATED OVERRIDES (hand-reviewed disease -> speciality). Ported 1:1 from
# scripts/train-nb.ts. Fixes keyword traps: "herpangina" (angina -> ENT),
# "sick sinus syndrome" (sinus -> Cardiology), "autism" (uti -> Neuro), ...
OVERRIDES = {
    # Cardiac
    "sinus bradycardia": "Cardiologist", "sick sinus syndrome": "Cardiologist",
    "herpangina": "ENT Specialist",
    "paroxysmal ventricular tachycardia": "Cardiologist",
    "paroxysmal supraventricular tachycardia": "Cardiologist",
    "premature ventricular contractions (pvcs)": "Cardiologist",
    "premature atrial contractions (pacs)": "Cardiologist",
    "atrial flutter": "Cardiologist", "heart block": "Cardiologist",
    "aortic valve disease": "Cardiologist", "mitral valve disease": "Cardiologist",
    "cardiomyopathy": "Cardiologist", "orthostatic hypotension": "Cardiologist",
    # Neurology
    "multiple sclerosis": "Neurologist", "parkinson disease": "Neurologist",
    "alzheimer disease": "Neurologist", "dementia": "Neurologist",
    "delirium": "Neurologist", "transient ischemic attack": "Neurologist",
    "intracerebral hemorrhage": "Neurologist", "intracranial hemorrhage": "Neurologist",
    "hemiplegia": "Neurologist", "bell palsy": "Neurologist",
    "mononeuritis": "Neurologist", "brachial neuritis": "Neurologist",
    "neuralgia": "Neurologist", "trigeminal neuralgia": "Neurologist",
    "diabetic peripheral neuropathy": "Neurologist", "restless leg syndrome": "Neurologist",
    "narcolepsy": "Neurologist", "essential tremor": "Neurologist",
    "primary insomnia": "Neurologist", "tension headache": "Neurologist",
    "headache after lumbar puncture": "Neurologist", "concussion": "Neurologist",
    "head injury": "Neurologist", "autism": "Neurologist",
    "asperger syndrome": "Neurologist", "postpartum depression": "Neurologist",
    # Psychiatry is NOT a seeded speciality -> psych diseases default to GP (deliberate)
    # Pulmonology
    "obstructive sleep apnea (osa)": "Pulmonologist", "acute bronchiolitis": "Pulmonologist",
    "acute bronchospasm": "Pulmonologist", "pleural effusion": "Pulmonologist",
    "pneumothorax": "Pulmonologist", "sarcoidosis": "Pulmonologist",
    # Gastroenterology
    "gastroesophageal reflux disease (gerd)": "Gastroenterologist",
    "irritable bowel syndrome": "Gastroenterologist", "crohn disease": "Gastroenterologist",
    "ulcerative colitis": "Gastroenterologist", "diverticulitis": "Gastroenterologist",
    "diverticulosis": "Gastroenterologist", "cholecystitis": "Gastroenterologist",
    "gallstone": "Gastroenterologist", "choledocholithiasis": "Gastroenterologist",
    "hiatal hernia": "Gastroenterologist", "hemorrhoids": "Gastroenterologist",
    "anal fissure": "Gastroenterologist", "rectal disorder": "Gastroenterologist",
    "chronic constipation": "Gastroenterologist", "indigestion": "Gastroenterologist",
    "gastritis": "Gastroenterologist", "ileus": "Gastroenterologist",
    "persistent vomiting of unknown cause": "Gastroenterologist",
    "infectious gastroenteritis": "Gastroenterologist",
    "noninfectious gastroenteritis": "Gastroenterologist",
    "pancreatic cancer": "Oncologist",
    # Orthopedics
    "bursitis": "Orthopedist", "sprain or strain": "Orthopedist",
    "injury to the leg": "Orthopedist", "injury to the arm": "Orthopedist",
    "injury of the ankle": "Orthopedist", "injury to the shoulder": "Orthopedist",
    "spinal stenosis": "Orthopedist", "herniated disk": "Orthopedist",
    "degenerative disc disease": "Orthopedist", "chronic back pain": "Orthopedist",
    "sciatica": "Orthopedist", "lumbago": "Orthopedist",
    "carpal tunnel syndrome": "Orthopedist", "tendinitis": "Orthopedist",
    "ganglion cyst": "Orthopedist", "tietze syndrome": "Orthopedist",
    "lateral epicondylitis (tennis elbow)": "Orthopedist",
    "plantar fasciitis": "Orthopedist", "scoliosis": "Orthopedist",
    "torticollis": "Orthopedist", "muscle spasm": "Orthopedist",
    "jaw disorder": "Orthopedist", "pain disorder affecting the neck": "Orthopedist",
    "osteomyelitis": "Orthopedist", "osteochondroma": "Orthopedist",
    # Rheumatology
    "gout": "Rheumatologist", "rheumatoid arthritis": "Rheumatologist",
    "ankylosing spondylitis": "Rheumatologist", "scleroderma": "Rheumatologist",
    # Dermatology
    "drug reaction": "Dermatologists", "shingles (herpes zoster)": "Dermatologists",
    "viral exanthem": "Dermatologists", "impetigo": "Dermatologists",
    "insect bite": "Dermatologists", "itching of unknown cause": "Dermatologists",
    "hemangioma": "Dermatologists", "rosacea": "Dermatologists",
    "actinic keratosis": "Dermatologists", "seborrheic keratosis": "Dermatologists",
    "molluscum contagiosum": "Dermatologists", "viral warts": "Dermatologists",
    "paronychia": "Dermatologists", "onychomycosis": "Dermatologists",
    "callus": "Dermatologists", "alopecia": "Dermatologists",
    "scabies": "Dermatologists", "athlete's foot": "Dermatologists",
    "cold sore": "Dermatologists",
    # Endocrinology
    "diabetic ketoacidosis": "Endocrinologist", "graves disease": "Endocrinologist",
    "gynecomastia": "Endocrinologist", "diabetic retinopathy": "Ophthalmologist",
    # Urology
    "benign prostatic hyperplasia (bph)": "Urologist", "cystitis": "Urologist",
    "pyelonephritis": "Urologist", "prostatitis": "Urologist",
    "epididymitis": "Urologist", "urethritis": "Urologist",
    "balanitis": "Urologist", "urethral stricture": "Urologist",
    "urethral disorder": "Urologist", "hydronephrosis": "Urologist",
    "varicocele of the testicles": "Urologist", "hydrocele of the testicle": "Urologist",
    "erectile dysfunction": "Urologist", "urge incontinence": "Urologist",
    "stress incontinence": "Urologist", "overflow incontinence": "Urologist",
    "temporary or benign blood in urine": "Urologist",
    # ENT
    "otitis media": "ENT Specialist", "acute otitis media": "ENT Specialist",
    "chronic otitis media": "ENT Specialist", "labyrinthitis": "ENT Specialist",
    "benign paroxysmal positional vertical (bppv)": "ENT Specialist",
    "meniere disease": "ENT Specialist", "strep throat": "ENT Specialist",
    "nasal polyp": "ENT Specialist", "deviated nasal septum": "ENT Specialist",
    "foreign body in the throat": "ENT Specialist", "sialoadenitis": "ENT Specialist",
    "oral mucosal lesion": "ENT Specialist", "abscess of the pharynx": "ENT Specialist",
    "cellulitis or abscess of mouth": "ENT Specialist",
    "seasonal allergies (hay fever)": "ENT Specialist",
    # Ophthalmology
    "stye": "Ophthalmologist", "chalazion": "Ophthalmologist",
    "blepharitis": "Ophthalmologist", "macular degeneration": "Ophthalmologist",
    "myopia": "Ophthalmologist", "astigmatism": "Ophthalmologist",
    "iridocyclitis": "Ophthalmologist", "orbital cellulitis": "Ophthalmologist",
    "cornea infection": "Ophthalmologist",
    # Gynecology
    "vulvodynia": "Gynecologist", "vaginitis": "Gynecologist",
    "atrophic vaginitis": "Gynecologist", "cervicitis": "Gynecologist",
    "pelvic inflammatory disease": "Gynecologist", "pelvic organ prolapse": "Gynecologist",
    "uterine fibroids": "Gynecologist", "uterine atony": "Gynecologist",
    "hyperemesis gravidarum": "Gynecologist", "preeclampsia": "Gynecologist",
    "spontaneous abortion": "Gynecologist", "missed abortion": "Gynecologist",
    "induced abortion": "Gynecologist", "threatened pregnancy": "Gynecologist",
    "problem during pregnancy": "Gynecologist", "ectopic pregnancy": "Gynecologist",
    "idiopathic excessive menstruation": "Gynecologist",
    "idiopathic painful menstruation": "Gynecologist",
    "idiopathic absence of menstruation": "Gynecologist",
    "idiopathic irregular menstrual cycle": "Gynecologist",
    "benign vaginal discharge (leukorrhea)": "Gynecologist",
    "breast infection (mastitis)": "Gynecologist", "yeast infection": "Gynecologist",
    "trichomonas infection": "Gynecologist", "female genitalia infection": "Gynecologist",
    "genital herpes": "Gynecologist",
    # Infectious disease
    "mononucleosis": "Infectious Disease Specialist",
    "lyme disease": "Infectious Disease Specialist",
    "lymphadenitis": "Infectious Disease Specialist",
    # Oncology
    "brain cancer": "Oncologist", "soft tissue sarcoma": "Oncologist",
    # Vascular surgery
    "varicose veins": "Vascular Surgeon", "venous insufficiency": "Vascular Surgeon",
    "peripheral arterial disease": "Vascular Surgeon",
    "thoracic aortic aneurysm": "Vascular Surgeon", "thrombophlebitis": "Vascular Surgeon",
    "deep vein thrombosis (dvt)": "Vascular Surgeon", "lymphedema": "Vascular Surgeon",
    # General surgery
    "sebaceous cyst": "General Surgeon", "lipoma": "General Surgeon",
    "pilonidal cyst": "General Surgeon", "inguinal hernia": "General Surgeon",
    "abdominal hernia": "General Surgeon", "peritonitis": "General Surgeon",
    "pain after an operation": "General Surgeon",
    # Pediatrics
    "croup": "Pediatricians", "teething syndrome": "Pediatricians",
    # Deliberate GP defaults: dental*, anemia/thrombocytopenia (Hematologist
    # unseeded), psych & addiction spectrum (Psychiatrist unseeded), poisonings,
    # common cold/flu, electrolyte disorders, developmental disability.
}

# Curated augmentation for specialities with thin support in the source data.
# (speciality, symptoms, weight) — symptoms use existing vocabulary only.
AUGMENT = [
    ("Pediatricians", ["irritable infant", "fever", "cough", "vomiting"], 150),
    ("Pediatricians", ["infant spitting up", "fever", "cough"], 100),
    ("Pediatricians", ["irritable infant", "fever"], 150),
    ("Vascular Surgeon", ["leg pain", "leg swelling"], 90),
    ("Endocrinologist", ["frequent urination", "thirst"], 250),  # classic diabetes pair
]


def label_disease(disease: str) -> str:
    d = disease.strip().lower()
    if d in OVERRIDES:
        return OVERRIDES[d]
    for spec, kws in KEYWORDS:
        if any(k in d for k in kws):
            return spec
    return "General physician"


def find_data_path(cli_path):
    if cli_path and os.path.exists(cli_path):
        return cli_path
    if os.path.exists("/kaggle/input"):
        hits = sorted(glob.glob("/kaggle/input/**/data.csv", recursive=True))
        for h in hits:
            try:
                head = pd.read_csv(h, nrows=0)
                if len(head.columns) > 300:
                    return h
            except Exception:
                continue
    sys.exit("ERROR: data.csv not found. Attach the dataset "
             "'abhishekgodara/symptoms-to-diseases' or pass --data PATH")


def build_head(head_type, clf, target_classes, n_features, digits, prefix=""):
    """Export fitted clf onto the full target class list (fills unseen classes)."""
    if head_type == "bernoulli_nb":
        flp = {c: clf.feature_log_prob_[i] for i, c in enumerate(clf.classes_)}
        clp = {c: clf.class_log_prior_[i] for i, c in enumerate(clf.classes_)}
        return {
            prefix + "feature_log_prob": [[round(float(v), digits) for v in flp.get(c, [-250.0] * n_features)]
                                          for c in target_classes],
            prefix + "class_log_prior": [round(float(clp.get(c, -250.0)), digits) for c in target_classes],
        }
    W = {c: clf.coef_[i] for i, c in enumerate(clf.classes_)}
    B = {c: float(clf.intercept_[i]) for i, c in enumerate(clf.classes_)}
    return {
        prefix + "coef": [[round(float(v), digits) for v in W.get(c, [0.0] * n_features)]
                          for c in target_classes],
        prefix + "intercept": [round(B.get(c, -1e9), digits) for c in target_classes],
    }


def head_size_mb(head_params):
    return len(json.dumps(head_params, separators=(",", ":"))) / 1048576


def topk_accuracy(probs, y_idx, k):
    topk = np.argpartition(-probs, k - 1, axis=1)[:, :k]
    return float(np.mean([y_idx[i] in topk[i] for i in range(len(y_idx))]))


def head_jll(name, clf, X):
    """Vectorized joint log-likelihood / decision scores (same math the app's
    TypeScript runtime computes) — much faster than predict_proba for 713 classes."""
    Xf = X.astype(np.float32)
    if name == "bernoulli_nb":
        flp = clf.feature_log_prob_.astype(np.float32)
        L0 = np.log1p(-np.exp(flp)).astype(np.float32)  # log P(x=0|c)
        return Xf @ flp.T + (1 - Xf) @ L0.T + clf.class_log_prior_.astype(np.float32)
    return Xf @ clf.coef_.astype(np.float32).T + clf.intercept_.astype(np.float32)


def ts_predict(model, x_row):
    """Re-implements the app's TypeScript scoring on the exported JSON."""
    x = np.asarray(x_row, dtype=np.float64)
    # speciality head
    S = model["specialities"]
    if model.get("spec_model_type") == "logreg":
        sc = np.array(model["spec_intercept"]) + x @ np.array(model["spec_coef"]).T
    else:
        flp = np.array(model["spec_feature_log_prob"])
        clp = np.array(model["spec_class_log_prior"])
        sc = clp + x @ flp.T + (1 - x) @ np.log1p(-np.exp(flp)).T
    sc -= sc.max()
    p = np.exp(sc) / np.exp(sc).sum()
    si = int(p.argmax())
    # disease head
    if model.get("model_type") == "logreg":
        sd = np.array(model["intercept"]) + x @ np.array(model["coef"]).T
    else:
        flp = np.array(model["feature_log_prob"])
        clp = np.array(model["class_log_prior"])
        sd = clp + x @ flp.T + (1 - x) @ np.log1p(-np.exp(flp)).T
    sd -= sd.max()
    pd_ = np.exp(sd) / np.exp(sd).sum()
    d3 = np.argsort(-pd_)[:3]
    return S[si], float(p[si]), [(model["classes"][i], float(pd_[i])) for i in d3]


def quick_predict(model, text):
    """Naive symptom matcher for a quick demo (the app's TS extractor is smarter:
    it adds fuzzy matching, aliases and Hinglish)."""
    import re
    t = " " + re.sub(r"[^a-z ]", " ", text.lower()) + " "
    row = [1 if " " + s + " " in t else 0 for s in model["symptoms"]]
    if sum(row) < 2:
        return "(needs >= 2 known symptoms — the app extractor resolves more)"
    spec, conf, top3 = ts_predict(model, row)
    return f"{spec}  ({conf*100:.1f}%)  top: " + ", ".join(f"{d} {p*100:.0f}%" for d, p in top3)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=None)
    ap.add_argument("--out", default=None)
    ap.add_argument("--report", default=None)
    ap.add_argument("--sample", type=int, default=None, help="stratified row subsample (local testing)")
    ap.add_argument("--digits", type=int, default=5, help="float rounding in export")
    ap.add_argument("--gate", type=float, default=0.35, help="speciality posterior gate (mirrors app)")
    args, _ = ap.parse_known_args()

    t0 = time.time()
    out_dir = "/kaggle/working" if os.path.exists("/kaggle/working") else "."
    out_path = args.out or os.path.join(out_dir, "nb-model.json")
    report_path = args.report or os.path.join(out_dir, "model-report.json")

    # ── 1. Load ───────────────────────────────────────────────────────────────
    data_path = find_data_path(args.data)
    print(f"1. Loading {data_path}")
    header = pd.read_csv(data_path, nrows=0).columns.tolist()
    sym_cols = [c for c in header if c != "diseases"]
    dtypes = {c: np.int8 for c in sym_cols}
    df = pd.read_csv(data_path, dtype=dtypes)
    symptoms = [c.replace("_", " ") for c in sym_cols]
    assert len(set(symptoms)) == len(symptoms), "duplicate symptom names after '_'->' '"
    X = df[sym_cols].to_numpy(dtype=np.int8)
    y = df["diseases"].str.strip().to_numpy()
    print(f"   {X.shape[0]} rows x {X.shape[1]} symptoms, {len(set(y))} diseases, "
          f"avg {X.sum(axis=1).mean():.1f} symptoms/row")

    # optional stratified subsample (for quick local testing)
    if args.sample and args.sample < len(y):
        idx, _ = train_test_split(np.arange(len(y)), train_size=args.sample,
                                  stratify=y, random_state=42)
        X, y = X[idx], y[idx]
        print(f"   subsampled to {len(y)} rows")

    # ── 2. Curated speciality labels ─────────────────────────────────────────
    disease_speciality = {d: label_disease(d) for d in sorted(set(y))}
    bad = {d: s for d, s in disease_speciality.items() if s not in SEEDED}
    if bad:
        sys.exit(f"Label bug (not a seeded speciality): {bad}")
    y_spec = np.array([disease_speciality[d] for d in y])
    dist = pd.Series(y_spec).value_counts()
    print(f"2. Curated labels: {len(OVERRIDES)} overrides, {len(disease_speciality)} diseases mapped")
    for s in SEEDED:
        print(f"   {s:<32} {dist.get(s, 0):>7} rows")
    gp_top = pd.Series(y[y_spec == "General physician"]).value_counts().head(12)
    print("   Top GP-bucket diseases (candidates for future curation):")
    print("   " + ", ".join(f"{d} ({n})" for d, n in gp_top.items()))

    # ── 3. Stratified split ──────────────────────────────────────────────────
    try:
        idx_tr, idx_te = train_test_split(np.arange(len(y)), test_size=0.2,
                                          stratify=y, random_state=42)
    except ValueError:  # rare-class edge in subsample mode
        idx_tr, idx_te = train_test_split(np.arange(len(y)), test_size=0.2, random_state=42)
    X_tr, X_te, y_tr, y_te = X[idx_tr], X[idx_te], y[idx_tr], y[idx_te]
    ys_tr, ys_te = y_spec[idx_tr], y_spec[idx_te]
    print(f"3. Split: {len(idx_tr)} train / {len(idx_te)} test (stratified by disease)")

    # Augmentation rows (spec head only)
    sym_index = {s: i for i, s in enumerate(symptoms)}
    aug_rows, aug_labels, aug_skipped = [], [], []
    for spec, syms, w in AUGMENT:
        if any(s not in sym_index for s in syms):
            aug_skipped.append((spec, syms))
            continue
        row = np.zeros(len(sym_cols), dtype=np.int8)
        for s in syms:
            row[sym_index[s]] = 1
        aug_rows.append(np.repeat(row[None, :], w, axis=0))
        aug_labels.extend([spec] * w)
    if aug_skipped:
        print(f"   NOTE: skipped out-of-vocab augmentation sets: {aug_skipped}")
    Xs_tr = np.vstack([X_tr] + aug_rows) if aug_rows else X_tr
    ys_tr_aug = np.concatenate([ys_tr, np.array(aug_labels)]) if aug_labels else ys_tr
    print(f"   augmentation: +{len(aug_labels)} weighted rows across "
          f"{sorted(set(aug_labels))}")

    # ── 4. Train candidates ──────────────────────────────────────────────────
    import sklearn
    print(f"4. Training candidates (sklearn {sklearn.__version__})")
    results = {}

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")

        # SPECIALITY head candidates (18 classes)
        spec_candidates = {
            "bernoulli_nb": BernoulliNB(alpha=1.0, binarize=None),
            "logreg": LogisticRegression(max_iter=1000, random_state=42),
            "logreg_balanced": LogisticRegression(max_iter=1000, random_state=42,
                                                  class_weight="balanced"),
        }
        for name, clf in spec_candidates.items():
            t = time.time()
            clf.fit(Xs_tr, ys_tr_aug)
            pred = clf.predict(X_te)
            acc = accuracy_score(ys_te, pred)
            f1m = f1_score(ys_te, pred, labels=SEEDED, average="macro", zero_division=0)
            head = build_head("bernoulli_nb" if name == "bernoulli_nb" else "logreg",
                              clf, SEEDED, X.shape[1], args.digits, prefix="spec_")
            results[("spec", name)] = {"acc": acc, "f1": f1m,
                                       "size_mb": head_size_mb(head), "head": head, "clf": clf}
            print(f"   [spec:{name:<15}] acc {acc*100:6.2f}%  macro-F1 {f1m:.3f}  "
                  f"export {head_size_mb(head):.2f} MB  ({time.time()-t:.0f}s)")

        # DISEASE head candidates (713 classes)
        dis_candidates = {
            "bernoulli_nb": BernoulliNB(alpha=1.0, binarize=None),
            "logreg": LogisticRegression(max_iter=1000, random_state=42),
        }
        for name, clf in dis_candidates.items():
            t = time.time()
            clf.fit(X_tr, y_tr)
            jll = head_jll(name, clf, X_te)
            cls_idx = {c: i for i, c in enumerate(clf.classes_)}
            # diseases absent from train (rare-class edge) map to -1 -> never matched
            y_idx = np.array([cls_idx.get(c, -1) for c in y_te])
            top1 = topk_accuracy(jll, y_idx, 1)
            top3 = topk_accuracy(jll, y_idx, 3)
            head = build_head("bernoulli_nb" if name == "bernoulli_nb" else "logreg",
                              clf, sorted(set(y)), X.shape[1], args.digits)
            results[("dis", name)] = {"top1": top1, "top3": top3,
                                      "size_mb": head_size_mb(head), "head": head, "clf": clf}
            print(f"   [disease:{name:<11}] top-1 {top1*100:6.2f}%  top-3 {top3*100:6.2f}%  "
                  f"export {head_size_mb(head):.2f} MB  ({time.time()-t:.0f}s)")

    # ── 5. Pick best per head ────────────────────────────────────────────────
    def pick(task, key):
        cands = [(k, v) for (t, k), v in results.items() if t == task]
        # accuracy first, then smaller export
        return sorted(cands, key=lambda kv: (-kv[1][key], kv[1]["size_mb"]))[0]

    spec_name, spec_res = pick("spec", "acc")
    dis_name, dis_res = pick("dis", "top1")
    print(f"5. Selected: speciality head = {spec_name} (acc {spec_res['acc']*100:.2f}%), "
          f"disease head = {dis_name} (top-1 {dis_res['top1']*100:.2f}%)")

    # ── 6. Export + verify ───────────────────────────────────────────────────
    model = {
        "symptoms": symptoms,
        "classes": sorted(set(y)),
        "model_type": "bernoulli_nb" if dis_name == "bernoulli_nb" else "logreg",
        "specialities": SEEDED,
        "spec_model_type": "bernoulli_nb" if spec_name == "bernoulli_nb" else "logreg",
        "disease_speciality": disease_speciality,
        "meta": {
            "version": 3,
            "source": "kaggle/abhishekgodara/symptoms-to-diseases",
            "n_train": int(len(idx_tr)), "n_test": int(len(idx_te)),
            "n_diseases": len(set(y)), "n_symptoms": len(symptoms),
            "digits": args.digits, "aug_rows": int(len(aug_labels)),
            "sklearn": sklearn.__version__,
            "spec_model": spec_name, "disease_model": dis_name,
            "metrics": {
                "speciality_accuracy": round(spec_res["acc"], 4),
                "speciality_macro_f1": round(spec_res["f1"], 4),
                "disease_top1": round(dis_res["top1"], 4),
                "disease_top3": round(dis_res["top3"], 4),
            },
            "trained_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        },
    }
    model.update(spec_res["head"])
    model.update(dis_res["head"])

    # Gate coverage: fraction of test rows whose spec posterior clears the app gate
    gate = args.gate
    n_check = min(2000, len(X_te))
    covered = correct = 0
    for i in range(n_check):
        s, conf, _ = ts_predict(model, X_te[i])
        if conf >= gate:
            covered += 1
            if s == ys_te[i]:
                correct += 1
    print(f"6. Gate coverage (posterior >= {gate}): {covered}/{n_check} rows "
          f"({covered/n_check*100:.1f}%), accuracy when routed: "
          f"{(correct/covered*100 if covered else 0):.1f}%")

    # Verify export reproduces sklearn exactly on sample rows (catches order bugs)
    mism = 0
    for i in range(min(300, len(X_te))):
        s, _, _ = ts_predict(model, X_te[i])
        if s != spec_res["clf"].predict(X_te[i:i + 1])[0]:
            mism += 1
    dis_mism = 0
    dis_clf = dis_res["clf"]
    for i in range(min(300, len(X_te))):
        _, _, t3 = ts_predict(model, X_te[i])
        if t3[0][0] != dis_clf.predict(X_te[i:i + 1])[0]:
            dis_mism += 1
    status = "EXACT" if (mism == 0 and dis_mism == 0) else "MISMATCH"
    print(f"   export verification vs sklearn: spec {mism}/300 mismatches, "
          f"disease {dis_mism}/300 mismatches -> {status}")
    if status != "EXACT":
        sys.exit("FATAL: exported JSON does not reproduce sklearn predictions — do not ship.")

    with open(out_path, "w") as f:
        json.dump(model, f, separators=(",", ":"))
    raw = os.path.getsize(out_path)
    gz = len(gzip.compress(open(out_path, "rb").read()))
    print(f"   wrote {out_path}: {raw/1048576:.2f} MB raw ({gz/1048576:.2f} MB gzipped)")

    # Per-speciality report for the chosen spec head
    print("\n   Per-speciality performance (chosen spec head):")
    print(classification_report(ys_te, spec_res["clf"].predict(X_te),
                                labels=SEEDED, zero_division=0))

    # ── 7. Report + demo ─────────────────────────────────────────────────────
    report = {
        "selected": {"speciality_head": spec_name, "disease_head": dis_name},
        "candidates": {f"{t}:{k}": {kk: round(vv, 4) if isinstance(vv, float) else vv
                                     for kk, vv in v.items() if kk in ("acc", "f1", "top1", "top3", "size_mb")}
                       for (t, k), v in results.items()},
        "gate": {"threshold": gate, "coverage": covered / n_check,
                 "routed_accuracy": (correct / covered) if covered else None},
        "speciality_distribution": {s: int(dist.get(s, 0)) for s in SEEDED},
        "meta": model["meta"],
    }
    with open(report_path, "w") as f:
        json.dump(report, f, indent=2)
    print(f"7. Wrote {report_path}")

    print("\nQuick demos (naive matcher — the app's extractor also does fuzzy/aliases):")
    for demo in ["sharp chest pain and shortness of breath",
                 "frequent urination and thirst",
                 "itching of skin and skin rash",
                 "painful urination and blood in urine",
                 "cough and fever and sore throat"]:
        print(f"   '{demo}'\n     -> {quick_predict(model, demo)}")

    print(f"\nDONE in {time.time()-t0:.0f}s. Download 'nb-model.json' from the "
          f"notebook Output panel and drop it into the app as public/nb-model.json.")
    print("The app auto-detects the head types (bernoulli_nb / logreg) — no code changes needed.")


if __name__ == "__main__":
    main()
