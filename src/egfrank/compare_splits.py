"""Measure how much a random split flatters the L858R model.

The site claims a scaffold-separated split is the honest way to divide this
dataset, and until now that claim was borrowed from the literature: no number
in this repository said what a random split would have reported instead.

This script supplies the missing number. It holds everything else fixed — the
same 329 validated compounds, the same 2,048-bit Morgan fingerprints, the same
balanced random forest at the same hyperparameters — and changes only the rule
that decides which compounds are held out:

  grouped  whole connected groups go to one side, so a held-out compound
           shares neither a Murcko scaffold nor an identical fingerprint with
           anything the model trained on. This is what the project ships.
  random   compounds are drawn individually, stratified by label, so close
           analogues routinely sit on both sides of the division.

Both rules hold out 20% of the compounds, and both are repeated over many
seeds, because a single 66-compound test set is far too small for one draw to
mean anything. The reported figure is the mean over draws, with the standard
deviation, and the gap between the two means is the overstatement.

Run:  python src/egfrank/compare_splits.py
Out:  docs/research/split-comparison.json
"""

import json
import sys
from pathlib import Path

import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import balanced_accuracy_score, recall_score
from sklearn.model_selection import GroupShuffleSplit, StratifiedShuffleSplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import load_training_data  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "docs/research/split-comparison.json"

DRAWS = 200
TEST_FRACTION = 0.20
# The shipped model: train_l858r.py selects the balanced forest on mean
# active-class average precision, so the comparison uses the same one.
FOREST = dict(n_estimators=100, random_state=42, class_weight="balanced")


def score_one(features, labels, train_index, test_index):
    """Fit on one division and report what it claims on the held-out part."""
    model = RandomForestClassifier(**FOREST)
    model.fit(features[train_index], labels[train_index])
    predicted = model.predict(features[test_index])
    actual = labels[test_index]
    active = actual == "active"
    return {
        "accuracy": float((predicted == actual).mean()),
        "balanced_accuracy": float(
            balanced_accuracy_score(active, predicted == "active")
        ),
        # The metric the project actually cares about: an inactive correctly
        # flagged is a testing slot not wasted.
        "inactive_recall": float(
            recall_score(~active, predicted != "active", zero_division=0)
        ),
        "test_count": int(len(test_index)),
        "test_inactive": int((~active).sum()),
    }


def draw_many(features, labels, groups, rule):
    """Collect one result per usable draw, skipping degenerate divisions."""
    kept, skipped = [], 0
    for seed in range(DRAWS):
        if rule == "grouped":
            splitter = GroupShuffleSplit(
                n_splits=1, test_size=TEST_FRACTION, random_state=seed
            )
            train_index, test_index = next(splitter.split(features, labels, groups))
        else:
            splitter = StratifiedShuffleSplit(
                n_splits=1, test_size=TEST_FRACTION, random_state=seed
            )
            train_index, test_index = next(splitter.split(features, labels))

        # A draw with one class missing from either side cannot be scored, and
        # the grouped rule produces those: the inactive compounds are
        # concentrated in a few scaffolds.
        for part in (train_index, test_index):
            if len(np.unique(labels[part])) != 2:
                skipped += 1
                break
        else:
            kept.append(score_one(features, labels, train_index, test_index))
    if not kept:
        raise ValueError(f"No usable {rule} draw in {DRAWS} attempts")
    return kept, skipped


def summarise(results, skipped):
    metrics = ["accuracy", "balanced_accuracy", "inactive_recall"]
    out = {"draws_used": len(results), "draws_skipped": skipped}
    for metric in metrics:
        values = np.array([row[metric] for row in results], dtype=float)
        out[metric] = {
            "mean": float(values.mean()),
            "sd": float(values.std(ddof=1)),
            "min": float(values.min()),
            "max": float(values.max()),
        }
    out["mean_test_count"] = float(
        np.mean([row["test_count"] for row in results])
    )
    out["mean_test_inactive"] = float(
        np.mean([row["test_inactive"] for row in results])
    )
    return out


def main():
    features, split = load_training_data("L858R")
    labels = split.label.to_numpy()
    groups = split.split_group.to_numpy()

    rules = {}
    for rule in ("grouped", "random"):
        results, skipped = draw_many(features, labels, groups, rule)
        rules[rule] = summarise(results, skipped)

    report = {
        "question": (
            "How much does a random train/test split flatter this model "
            "compared with the scaffold-separated split the project ships?"
        ),
        "target": "EGFR L858R",
        "compounds": int(len(split)),
        "active": int((labels == "active").sum()),
        "inactive": int((labels != "active").sum()),
        "connected_groups": int(split.split_group.nunique()),
        "settings": {
            "draws": DRAWS,
            "test_fraction": TEST_FRACTION,
            "forest": FOREST,
            "sklearn_version": sklearn.__version__,
        },
        "rules": rules,
        "overstatement": {
            metric: float(
                rules["random"][metric]["mean"] - rules["grouped"][metric]["mean"]
            )
            for metric in ("accuracy", "balanced_accuracy", "inactive_recall")
        },
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    for rule, found in rules.items():
        print(
            f"{rule:>8}  acc {found['accuracy']['mean']:.3f}"
            f" ±{found['accuracy']['sd']:.3f}"
            f"   bal {found['balanced_accuracy']['mean']:.3f}"
            f"   inactive recall {found['inactive_recall']['mean']:.3f}"
            f"   ({found['draws_used']} draws, {found['draws_skipped']} skipped)"
        )
    print("overstatement:", json.dumps(report["overstatement"], indent=2))
    print(f"Saved {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
