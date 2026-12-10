"""Benchmark the selected L858R model against its frozen held-out partition."""
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.metrics import (
    accuracy_score, average_precision_score, balanced_accuracy_score,
    classification_report, confusion_matrix, roc_auc_score,
)

from .train import load_training_data
from .split_data import validate_l858r_split


ROOT = Path(__file__).resolve().parents[2]


def metrics(actual, predicted, scores):
    return {
        "accuracy": float(accuracy_score(actual, predicted)),
        "balanced_accuracy": float(balanced_accuracy_score(actual, predicted)),
        "roc_auc": float(roc_auc_score(actual == "active", scores)),
        "average_precision": float(average_precision_score(actual == "active", scores)),
        "classification_report": classification_report(
            actual, predicted, labels=["inactive", "active"],
            output_dict=True, zero_division=0,
        ),
        "confusion_matrix": confusion_matrix(
            actual, predicted, labels=["inactive", "active"]
        ).tolist(),
    }


def evaluate_l858r():
    selection = json.loads((ROOT / "docs/research/l858r-training-validation.json").read_text())
    model_path = ROOT / "models/egfr_L858R_random_forest.joblib"
    expected = dict(selection["inputs"])
    expected[str(model_path.relative_to(ROOT))] = selection["model_sha256"]
    for name, checksum in expected.items():
        if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != checksum:
            raise ValueError(f"File changed since model selection: {name}")

    features, split = load_training_data("L858R")
    validate_l858r_split(split.reset_index())
    test = split["split"].eq("test").to_numpy()
    output = split.loc[test].copy()
    actual = output.label.to_numpy()
    model = joblib.load(model_path)
    scores = model.predict_proba(features[test])[:, list(model.classes_).index("active")]
    predicted = model.predict(features[test])
    result = {
        "target": "single-mutant EGFR L858R", "test_count": len(output),
        "selected_model": selection["selected"], "verified_sha256": expected,
        "confusion_matrix_label_order": ["inactive", "active"],
        "baseline": metrics(actual, np.repeat("active", len(actual)), np.ones(len(actual))),
        "random_forest": metrics(actual, predicted, scores),
    }
    output["predicted_label"] = predicted
    output["active_score"] = scores
    output.to_csv(ROOT / "data/processed/egfr_L858R_test_predictions.csv")
    folder = ROOT / "docs/research"
    (folder / "l858r-benchmark.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8"
    )
    lines = [
        "# L858R held-out benchmark", "",
        f"The selected {selection['selected']} Random Forest was evaluated on {len(output)} reserved compounds.",
        "Model and input checksums matched the saved training selection report.", "",
        "| Method | Accuracy | Balanced accuracy | ROC-AUC | Average precision |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for name in ["baseline", "random_forest"]:
        score = result[name]
        lines.append(f"| {name} | {score['accuracy']:.4f} | {score['balanced_accuracy']:.4f} | {score['roc_auc']:.4f} | {score['average_precision']:.4f} |")
    matrix = result["random_forest"]["confusion_matrix"]
    lines.extend([
        "", "## Random Forest confusion matrix", "",
        "| Experimental label | Predicted inactive | Predicted active |",
        "| --- | ---: | ---: |",
        f"| Inactive | {matrix[0][0]} | {matrix[0][1]} |",
        f"| Active | {matrix[1][0]} | {matrix[1][1]} |", "",
        "The benchmark measures the project's laboratory IC50 activity label for single-mutant L858R.",
        "Only ten inactive compounds are held out, so one inactive error changes inactive recall by ten percentage points.",
        "These results describe one frozen split. The test results must remain reserved for reporting when making subsequent model-development decisions.",
        "Per-class precision, recall and F1 are recorded in l858r-benchmark.json.", "",
    ])
    (folder / "l858r-benchmark.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    evaluate_l858r()
