"""Measure L858R model accuracy as a function of distance from the training set.

The held-out benchmark reports one aggregate accuracy, which cannot separate
"the model learned EGFR chemistry" from "the test compounds happen to sit close
to training compounds". This script bins the frozen held-out predictions by each
compound's nearest-neighbour Tanimoto similarity to the training partition, and
compares the model against two reference points: predicting the majority class,
and transferring the label of the single nearest training compound.

Read-only with respect to the model and the frozen split. Nothing is retrained.
"""
import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
from scipy.stats import fisher_exact
from sklearn.metrics import accuracy_score, balanced_accuracy_score, roc_auc_score

from .train import load_training_data
from .split_data import validate_l858r_split


ROOT = Path(__file__).resolve().parents[2]

# Nearest-neighbour Tanimoto bands. Below roughly 0.4 two ECFP4 fingerprints
# share little substructure, so the upper bands are the near-analogue regime.
BANDS = [(0.0, 0.4), (0.4, 0.55), (0.55, 0.7), (0.7, 1.0)]

# The L858R model was selected through a recorded, checksummed process. The
# earlier general-EGFR model was not, so its run cannot verify provenance and
# says so in the report rather than implying the same guarantees.
TARGETS = {
    "L858R": {
        "name": "single-mutant EGFR L858R",
        "model": "models/egfr_L858R_random_forest.joblib",
        "selection": "docs/research/l858r-training-validation.json",
        "slug": "l858r",
    },
    "general": {
        "name": "general EGFR",
        "model": "models/egfr_random_forest.joblib",
        "selection": None,
        "slug": "egfr-general",
    },
}


def tanimoto_matrix(left, right):
    """Pairwise Tanimoto similarity between two sets of binary fingerprints."""
    left = left.astype(np.float32)
    right = right.astype(np.float32)
    shared = left @ right.T
    counts = left.sum(1)[:, None] + right.sum(1)[None, :]
    union = counts - shared
    # A fingerprint with no bits set has an undefined union; report zero rather
    # than dividing by zero. RDKit ECFP4 always sets bits, so this is a guard.
    return np.divide(shared, union, out=np.zeros_like(shared), where=union > 0)


def wilson_interval(correct, total, z=1.96):
    """Wilson score interval. Normal approximation is unusable at these counts."""
    if total == 0:
        return (float("nan"), float("nan"))
    phat = correct / total
    denominator = 1 + z**2 / total
    centre = (phat + z**2 / (2 * total)) / denominator
    margin = z * np.sqrt(phat * (1 - phat) / total + z**2 / (4 * total**2)) / denominator
    return (float(max(0.0, centre - margin)), float(min(1.0, centre + margin)))


def verify_checksums(selection, model_path):
    """Refuse to run if the model or its inputs changed since selection."""
    expected = dict(selection["inputs"])
    expected[str(model_path.relative_to(ROOT))] = selection["model_sha256"]
    for name, checksum in expected.items():
        if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != checksum:
            raise ValueError(f"File changed since model selection: {name}")
    return expected


def analyze_distance(target="L858R"):
    config = TARGETS[target]
    model_path = ROOT / config["model"]
    if config["selection"]:
        selection = json.loads((ROOT / config["selection"]).read_text())
        verified = verify_checksums(selection, model_path)
    else:
        verified = None

    features, split = load_training_data(target)
    if target == "L858R":
        validate_l858r_split(split.reset_index())
    is_test = split["split"].eq("test").to_numpy()
    train_features, test_features = features[~is_test], features[is_test]
    actual = split.loc[is_test, "label"].to_numpy()
    train_labels = split.loc[~is_test, "label"].to_numpy()

    model = joblib.load(model_path)
    active_column = list(model.classes_).index("active")
    scores = model.predict_proba(test_features)[:, active_column]
    predicted = model.predict(test_features)

    similarity = tanimoto_matrix(test_features, train_features)
    nearest = similarity.argmax(1)
    nearest_similarity = similarity[np.arange(len(nearest)), nearest]
    # 1-NN baseline: copy the label of the closest training compound.
    neighbour_labels = train_labels[nearest]

    correct = predicted == actual
    neighbour_correct = neighbour_labels == actual
    majority = np.repeat("active", len(actual))

    bands = []
    for low, high in BANDS:
        # Bands are half-open so every compound lands in exactly one.
        in_band = (nearest_similarity >= low) & (
            (nearest_similarity < high) if high < 1.0 else (nearest_similarity <= high)
        )
        count = int(in_band.sum())
        hits = int(correct[in_band].sum())
        low_ci, high_ci = wilson_interval(hits, count)
        # Aggregate accuracy per band is confounded: bands differ in how many
        # inactives they hold, and the model predicts active almost always. Per
        # class recall is what actually isolates the effect of distance.
        per_class = {}
        for name in ("active", "inactive"):
            member = in_band & (actual == name)
            total = int(member.sum())
            right = int(correct[member].sum())
            per_class[name] = {
                "compounds": total,
                "correct": right,
                "recall": float(right / total) if total else None,
                "recall_ci95": list(wilson_interval(right, total)) if total else None,
            }
        bands.append({
            "similarity_range": [low, high],
            "compounds": count,
            "actual_active": per_class["active"]["compounds"],
            "actual_inactive": per_class["inactive"]["compounds"],
            "model_correct": hits,
            "model_accuracy": float(hits / count) if count else None,
            "accuracy_ci95": [low_ci, high_ci],
            "per_class": per_class,
            "predicted_active": int((predicted[in_band] == "active").sum()),
            "nearest_neighbour_correct": int(neighbour_correct[in_band].sum()),
            "nearest_neighbour_accuracy": (
                float(neighbour_correct[in_band].mean()) if count else None
            ),
            "mean_active_score": float(scores[in_band].mean()) if count else None,
        })

    # Does recall actually depend on distance, or is the band pattern noise?
    # Test at every band edge rather than only the one that looks strongest, so
    # the threshold is not chosen after seeing the result. With four inactives
    # on one side at most, these are small-sample tests: Fisher, not chi-square.
    threshold_tests = []
    for edge in [high for _, high in BANDS[:-1]]:
        near = nearest_similarity >= edge
        row = {"threshold": edge}
        for name in ("active", "inactive"):
            member = actual == name
            near_right = int((correct & member & near).sum())
            near_wrong = int((~correct & member & near).sum())
            far_right = int((correct & member & ~near).sum())
            far_wrong = int((~correct & member & ~near).sum())
            table = [[near_right, near_wrong], [far_right, far_wrong]]
            # Fisher is undefined when a whole margin is empty.
            usable = (near_right + near_wrong) > 0 and (far_right + far_wrong) > 0
            row[name] = {
                "at_or_above": {"correct": near_right, "total": near_right + near_wrong},
                "below": {"correct": far_right, "total": far_right + far_wrong},
                "fisher_p": float(fisher_exact(table)[1]) if usable else None,
            }
        threshold_tests.append(row)

    # The split with the smallest inactive p value, reported as the minimum of
    # several tests rather than as a single pre-chosen threshold. Bonferroni
    # across the splits is stated alongside it in the report.
    scored = [t for t in threshold_tests if t["inactive"]["fisher_p"] is not None]
    best = min(scored, key=lambda t: t["inactive"]["fisher_p"]) if scored else None
    if best is None:
        headline = {"threshold": float("nan"), "fisher_p": None,
                    "below": {"correct": 0, "total": 0},
                    "at_or_above": {"correct": 0, "total": 0},
                    "active_p_at_same_threshold": "n/a",
                    "bonferroni_p": None}
    else:
        active_p = best["active"]["fisher_p"]
        headline = {
            "threshold": best["threshold"],
            "fisher_p": best["inactive"]["fisher_p"],
            "below": best["inactive"]["below"],
            "at_or_above": best["inactive"]["at_or_above"],
            "active_p_at_same_threshold": (
                f"{active_p:.3f}" if active_p is not None else "n/a"
            ),
            "bonferroni_p": min(1.0, best["inactive"]["fisher_p"] * len(threshold_tests)),
            "splits_tested": len(threshold_tests),
        }

    unique_scores, score_counts = np.unique(np.round(scores, 2), return_counts=True)
    ties = {
        float(value): int(count)
        for value, count in zip(unique_scores, score_counts)
        if count > 1
    }

    result = {
        "target": config["name"],
        "question": "Does held-out accuracy depend on distance from the training set?",
        "verified_sha256": verified,
        "fingerprint": {"type": "ECFP4", "bits": int(features.shape[1])},
        "counts": {
            "train": int((~is_test).sum()),
            "test": int(is_test.sum()),
            "test_active": int((actual == "active").sum()),
            "test_inactive": int((actual == "inactive").sum()),
        },
        "nearest_neighbour_similarity": {
            "min": float(nearest_similarity.min()),
            "median": float(np.median(nearest_similarity)),
            "max": float(nearest_similarity.max()),
            "mean": float(nearest_similarity.mean()),
        },
        "overall": {
            "model_accuracy": float(accuracy_score(actual, predicted)),
            "model_balanced_accuracy": float(balanced_accuracy_score(actual, predicted)),
            "model_roc_auc": float(roc_auc_score(actual == "active", scores)),
            "majority_baseline_accuracy": float(accuracy_score(actual, majority)),
            "nearest_neighbour_accuracy": float(accuracy_score(actual, neighbour_labels)),
            "nearest_neighbour_balanced_accuracy": float(
                balanced_accuracy_score(actual, neighbour_labels)
            ),
            "compounds_model_beats_majority_by": int(
                correct.sum() - (majority == actual).sum()
            ),
        },
        "class_asymmetry_fisher_p": float(fisher_exact([
            [int((correct & (actual == "active")).sum()),
             int((~correct & (actual == "active")).sum())],
            [int((correct & (actual == "inactive")).sum()),
             int((~correct & (actual == "inactive")).sum())],
        ])[1]),
        "threshold_tests": threshold_tests,
        "strongest_inactive_split": headline,
        "score_resolution": {
            "distinct_scores_2dp": int(len(unique_scores)),
            "largest_tie": int(score_counts.max()),
            "compounds_in_ties": int(score_counts[score_counts > 1].sum()),
            "tied_scores": ties,
        },
        "bands": bands,
    }

    folder = ROOT / "docs/research"
    (folder / f"{config['slug']}-distance-analysis.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8"
    )

    overall = result["overall"]
    neighbour_stats = result["nearest_neighbour_similarity"]
    lines = [
        f"# {config['name']}: accuracy versus distance from the training set", "",
        f"The frozen Random Forest scored {result['counts']['test']} held-out compounds "
        f"({result['counts']['test_active']} active, {result['counts']['test_inactive']} inactive).",
        "Each compound is placed by its highest ECFP4 Tanimoto similarity to any of the "
        f"{result['counts']['train']} training compounds.",
        "Model and input checksums matched the saved training selection report."
        if verified else
        "This model predates the checksummed selection process, so its provenance "
        "is not verified here.", "",
        "## Reference points", "",
        "| Method | Accuracy | Balanced accuracy |",
        "| --- | ---: | ---: |",
        f"| Predict every compound active | {overall['majority_baseline_accuracy']:.4f} | 0.5000 |",
        f"| Nearest training compound's label | {overall['nearest_neighbour_accuracy']:.4f} | {overall['nearest_neighbour_balanced_accuracy']:.4f} |",
        f"| Random Forest | {overall['model_accuracy']:.4f} | {overall['model_balanced_accuracy']:.4f} |",
        "",
        f"The Random Forest classifies {overall['compounds_model_beats_majority_by']} more "
        "compounds correctly than predicting the majority class for every compound.",
        "", "## Distance to the training set", "",
        f"Nearest-neighbour similarity runs from {neighbour_stats['min']:.3f} to "
        f"{neighbour_stats['max']:.3f}, median {neighbour_stats['median']:.3f}.", "",
        "| Nearest-neighbour Tanimoto | Compounds | Predicted active | Model accuracy | 95% CI | 1-NN accuracy |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for band in bands:
        low, high = band["similarity_range"]
        if band["compounds"] == 0:
            lines.append(f"| {low:.2f}–{high:.2f} | 0 | 0 | — | — | — |")
            continue
        ci_low, ci_high = band["accuracy_ci95"]
        lines.append(
            f"| {low:.2f}–{high:.2f} | {band['compounds']} | {band['predicted_active']} | "
            f"{band['model_accuracy']:.3f} | "
            f"{ci_low:.2f}–{ci_high:.2f} | {band['nearest_neighbour_accuracy']:.3f} |"
        )

    lines.extend([
        "",
        "Aggregate accuracy per band is confounded, because the bands hold "
        "different proportions of inactive compounds and the model predicts "
        f"active for {int((predicted == 'active').sum())} of {len(actual)} compounds. "
        "Per-class recall separates the two effects.",
        "", "## Per-class recall by distance", "",
        "| Nearest-neighbour Tanimoto | Active n | Active recall | Inactive n | Inactive recall |",
        "| --- | ---: | ---: | ---: | ---: |",
    ])
    for band in bands:
        low, high = band["similarity_range"]
        active, inactive = band["per_class"]["active"], band["per_class"]["inactive"]
        active_cell = f"{active['recall']:.3f}" if active["compounds"] else "—"
        inactive_cell = f"{inactive['recall']:.3f}" if inactive["compounds"] else "—"
        lines.append(
            f"| {low:.2f}–{high:.2f} | {active['compounds']} | {active_cell} | "
            f"{inactive['compounds']} | {inactive_cell} |"
        )

    lines.extend([
        "", "## Does recall depend on distance?", "",
        "Each band edge is tested as a split point, so the threshold is not "
        "selected after seeing which one looks strongest. Fisher exact, two-tailed.", "",
        "| Split at Tanimoto | Active recall below / at-or-above | p | Inactive recall below / at-or-above | p |",
        "| --- | ---: | ---: | ---: | ---: |",
    ])
    for test in threshold_tests:
        cells = []
        for name in ("active", "inactive"):
            side = test[name]
            below, above = side["below"], side["at_or_above"]
            cells.append(f"{below['correct']}/{below['total']} → {above['correct']}/{above['total']}")
            cells.append("—" if side["fisher_p"] is None else f"{side['fisher_p']:.3f}")
        lines.append(f"| {test['threshold']:.2f} | " + " | ".join(cells) + " |")

    lines.extend([
        "",
        f"The strongest split for inactive recall is at Tanimoto "
        f"{headline['threshold']:.2f}: {headline['below']['correct']} of "
        f"{headline['below']['total']} inactive compounds below it were recalled, "
        f"against {headline['at_or_above']['correct']} of "
        f"{headline['at_or_above']['total']} at or above "
        f"(p = {headline['fisher_p']:.3f}). The equivalent split for active recall "
        f"gives p = {headline['active_p_at_same_threshold']}."
        if headline["fisher_p"] is not None else
        "No split point separated inactive recall by distance.", "",
        f"The gap between the two classes overall is the larger effect "
        f"(p = {result['class_asymmetry_fisher_p']:.2g}).",
    ])

    resolution = result["score_resolution"]
    lines.extend([
        "", "## Score resolution", "",
        f"The {result['counts']['test']} compounds take only "
        f"{resolution['distinct_scores_2dp']} distinct scores at two decimal places. "
        f"{resolution['compounds_in_ties']} compounds share a score with at least one "
        f"other compound, and the largest tie covers {resolution['largest_tie']}.",
        "Ranking positions inside a tie are decided by the sort tie-breaker, not by the model.",
        "", "## Limits", "",
        f"Only {result['counts']['test_inactive']} inactive compounds are held out in total, "
        f"so one inactive error moves inactive recall by "
        f"{100 / result['counts']['test_inactive']:.1f} percentage points. "
        "The confidence intervals above are Wilson score intervals; bands holding "
        "a handful of compounds cannot distinguish a real effect from sampling noise.",
        f"The distance result for inactive compounds rests on {headline['below']['total']} "
        f"inactive compounds below Tanimoto {headline['threshold']:.2f} and "
        f"{headline['at_or_above']['total']} at or above it, and "
        f"{len(threshold_tests)} split points were tested rather than one. "
        "A Bonferroni correction across those split points multiplies each p value "
        f"by {len(threshold_tests)}.",
        "This analysis describes one frozen split and does not retrain or reselect the model.",
        "",
    ])
    (folder / f"{config['slug']}-distance-analysis.md").write_text(
        "\n".join(lines), encoding="utf-8"
    )
    print("\n".join(lines))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=sorted(TARGETS), default="L858R")
    analyze_distance(parser.parse_args().target)


if __name__ == "__main__":
    main()
