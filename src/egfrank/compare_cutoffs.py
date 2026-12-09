"""Measure how much the activity cutoff decides the headline result.

A compound is called active when every eligible measurement of it came in at
or below 1,000 nM. No database sets that number — ChEMBL stores measurements,
not verdicts — so it is a convention this project adopted, and the Background
page could not find a source defending it rather than merely using it.

The honest answer to an undefended convention is not a better citation but a
sensitivity check: hold everything else fixed and move the line. For each
cutoff this re-derives the labels from the stored IC50 values, re-trains the
same balanced forest on the same grouped split over many draws, and reports
both what the model scores and what a constant "always active" guess scores.

The gap between those two is the only thing the model contributes. If it
narrows as the line moves, the project's headline is partly an artefact of
where the line was drawn, and that is worth knowing.

Run:  python src/egfrank/compare_cutoffs.py
Out:  docs/research/cutoff-sensitivity.json
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import recall_score
from sklearn.model_selection import GroupShuffleSplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import load_training_data  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "docs/research/cutoff-sensitivity.json"

# The shipped cutoff sits in the middle of this list on purpose.
CUTOFFS_NM = [50, 100, 250, 500, 1000, 2500, 5000, 10000]
DRAWS = 100
TEST_FRACTION = 0.20
FOREST = dict(n_estimators=100, random_state=42, class_weight="balanced")
# Below this many compounds in the smaller class, a 20% test draw cannot hold
# enough of them for an accuracy to mean anything.
MIN_CLASS = 10


def label_at(max_ic50_nm, cutoff):
    """The project's own rule: active only if every measurement cleared it."""
    return np.where(max_ic50_nm <= cutoff, "active", "inactive")


def draw_many(features, labels, groups):
    rows = []
    for seed in range(DRAWS):
        splitter = GroupShuffleSplit(
            n_splits=1, test_size=TEST_FRACTION, random_state=seed
        )
        train_index, test_index = next(splitter.split(features, labels, groups))
        if any(len(np.unique(labels[part])) != 2
               for part in (train_index, test_index)):
            continue
        model = RandomForestClassifier(**FOREST)
        model.fit(features[train_index], labels[train_index])
        predicted = model.predict(features[test_index])
        actual = labels[test_index]
        active = actual == "active"
        rows.append({
            "model": float((predicted == actual).mean()),
            # The baseline the model must beat: guess the commoner class every
            # time. Computed on the same test draw, never on the whole set.
            "majority": float(max(active.mean(), 1 - active.mean())),
            "inactive_recall": float(
                recall_score(~active, predicted != "active", zero_division=0)
            ),
        })
    if not rows:
        return None
    out = {"draws_used": len(rows)}
    for key in ("model", "majority", "inactive_recall"):
        values = np.array([row[key] for row in rows], dtype=float)
        out[key] = {"mean": float(values.mean()), "sd": float(values.std(ddof=1))}
    out["margin"] = out["model"]["mean"] - out["majority"]["mean"]
    return out


def main():
    features, split = load_training_data("L858R")
    source = pd.read_csv(ROOT / "data/processed/egfr_L858R_scaffold_split.csv")
    source = source.set_index("molecule_chembl_id").loc[split.index]
    max_ic50 = source.max_ic50_nm.to_numpy(dtype=float)
    groups = split.split_group.to_numpy()

    # The shipped labels must come back out of the rule at 1,000 nM, or the
    # rule written here is not the rule the pipeline used.
    shipped = split.label.to_numpy()
    rederived = label_at(max_ic50, 1000)
    if not np.array_equal(shipped, rederived):
        raise ValueError(
            "Re-deriving labels at 1,000 nM does not reproduce the shipped "
            "labels; the rule in this script does not match validate_l858r_dataset.py"
        )

    results = []
    for cutoff in CUTOFFS_NM:
        labels = label_at(max_ic50, cutoff)
        active = int((labels == "active").sum())
        inactive = int(len(labels) - active)
        row = {
            "cutoff_nm": cutoff,
            "active": active,
            "inactive": inactive,
            "active_fraction": float(active / len(labels)),
        }
        if min(active, inactive) < MIN_CLASS:
            row["skipped"] = (
                f"only {min(active, inactive)} compounds in the smaller class"
            )
        else:
            row["scored"] = draw_many(features, labels, groups)
        results.append(row)

    scored = [row for row in results if "scored" in row]
    margins = {row["cutoff_nm"]: row["scored"]["margin"] for row in scored}
    report = {
        "question": (
            "How much of the headline result is a consequence of where the "
            "activity cutoff was drawn?"
        ),
        "target": "EGFR L858R",
        "compounds": int(len(split)),
        "shipped_cutoff_nm": 1000,
        "labelling_rule": (
            "active only when every eligible measurement was at or below the "
            "cutoff, i.e. max_ic50_nm <= cutoff"
        ),
        "settings": {
            "cutoffs_nm": CUTOFFS_NM,
            "draws": DRAWS,
            "test_fraction": TEST_FRACTION,
            "min_class": MIN_CLASS,
            "forest": FOREST,
            "sklearn_version": sklearn.__version__,
        },
        "results": results,
        "margin_over_majority": {
            "best_cutoff_nm": max(margins, key=margins.get),
            "worst_cutoff_nm": min(margins, key=margins.get),
            "at_shipped_cutoff": margins.get(1000),
            "range": max(margins.values()) - min(margins.values()),
        },
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(f"{'cutoff':>8} {'active':>7} {'model':>7} {'majority':>9} {'margin':>8}")
    for row in results:
        if "skipped" in row:
            print(f"{row['cutoff_nm']:>8} {row['active']:>7}   skipped: {row['skipped']}")
            continue
        found = row["scored"]
        print(
            f"{row['cutoff_nm']:>8} {row['active']:>7}"
            f" {found['model']['mean']:>7.3f} {found['majority']['mean']:>9.3f}"
            f" {found['margin']:>+8.3f}"
        )
    print(f"\nSaved {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
