#!/usr/bin/env python3
"""
build-care-plans.py — merge SympScan enrichment files into public/care-plans.json.

Source: Kaggle behzadhassan/sympscan-symptomps-to-disease (CC0 Public Domain)
  - description.csv  (Disease, Description)
  - precautions.csv  (Disease, Precaution_1..4)
  - diets.csv        (Disease, Diet)          — Python-list string
  - medications.csv  (Disease, Medication)    — Python-list string
  - workout.csv      (Disease, Workouts)      — JSON-list string

Output: public/care-plans.json keyed by OUR model's disease names (lowercased,
exact strings from public/nb-model.json "classes"), so the API can attach a
self-care guide whenever the predicted disease matches.

The main symptom-matrix file in SympScan is a strict SUBSET of our training
data (100/100 diseases shared, 225/230 symptoms shared, 96K vs 247K rows) and
is therefore NOT used for training — only the enrichment content is used.
"""
import ast
import json

SRC = "/tmp/sympscan"
MODEL = "public/nb-model.json"
OUT = "public/care-plans.json"

# Manual alias: SympScan name -> our model's class name (lowercase)
ALIASES = {
    "copd": "chronic obstructive pulmonary disease (copd)",
}


def parse_list(raw: str) -> list[str]:
    """Parse the Python/JSON list-string cells, tolerating plain text."""
    s = str(raw).strip()
    if not s:
        return []
    try:
        v = ast.literal_eval(s)
        if isinstance(v, list):
            return [str(x).strip() for x in v if str(x).strip()]
    except (ValueError, SyntaxError):
        pass
    return [s]


def main() -> None:
    import pandas as pd

    with open(MODEL) as f:
        model = json.load(f)
    ours = {d.lower(): d for d in model["classes"]}
    print(f"our model: {len(ours)} diseases")

    def read(name: str) -> pd.DataFrame:
        df = pd.read_csv(f"{SRC}/{name}")
        df["key"] = df.iloc[:, 0].astype(str).str.strip()
        # normalize every source's disease key through the alias map so files
        # that name the same disease differently (e.g. "COPD" vs the full
        # name) still join
        df["lk"] = df["key"].str.lower().map(lambda k: ALIASES.get(k, k))
        return df

    desc = read("description.csv")
    prec = read("precautions.csv")
    diets = read("diets.csv")
    meds = read("medications.csv")
    work = read("workout.csv")

    plans: dict[str, dict] = {}
    skipped = []

    def row_of(df: pd.DataFrame, lk: str):
        hit = df[df["lk"] == lk]
        return hit.iloc[0] if len(hit) else None

    for _, row in desc.iterrows():
        lk = ALIASES.get(row["lk"], row["lk"])
        our_name = ours.get(lk)
        if not our_name:
            skipped.append(row["key"])
            continue
        k = our_name.lower()

        p = row_of(prec, lk)
        precautions = [str(v).strip() for v in p.iloc[1:5].tolist()
                       if pd.notna(v) and str(v).strip()] if p is not None else []

        d = row_of(diets, lk)
        diet = parse_list(d.iloc[1]) if d is not None else []

        m = row_of(meds, lk)
        medications = parse_list(m.iloc[1]) if m is not None else []

        w = row_of(work, lk)
        workouts = parse_list(w.iloc[1]) if w is not None else []

        description = str(row.iloc[1]).strip()
        if not description and not precautions and not diet and not workouts:
            continue
        plans[k] = {
            "disease": our_name,
            "description": description,
            "precautions": precautions[:4],
            "diet": diet[:5],
            "workouts": workouts[:5],
            "medications": medications[:5],
        }

    with open(OUT, "w") as f:
        json.dump(plans, f, indent=0, separators=(",", ":"))
    print(f"written {OUT}: {len(plans)} care plans, skipped {len(skipped)} unmatched: {skipped}")

    # sanity: every key must exist in model classes
    bad = [k for k in plans if k not in ours]
    assert not bad, f"keys not in model classes: {bad}"
    filled = sum(1 for v in plans.values()
                 if v["precautions"] and v["diet"] and v["workouts"] and v["medications"])
    print(f"fully-filled plans (desc+prec+diet+work+meds): {filled}/{len(plans)}")


if __name__ == "__main__":
    main()
