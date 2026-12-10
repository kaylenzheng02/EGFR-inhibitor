"""Training-only grouped validation for the frozen L858R dataset."""
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import average_precision_score, balanced_accuracy_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold

from .train import load_training_data
from .split_data import validate_l858r_split


ROOT = Path(__file__).resolve().parents[2]


def train_l858r():
    features, split = load_training_data("L858R")
    validate_l858r_split(split.reset_index())
    training = split["split"].eq("train").to_numpy()
    data = split.loc[training]
    X = features[training]
    y = data.label.eq("active").to_numpy()
    groups = data.split_group.to_numpy()
    folds = list(StratifiedGroupKFold(
        n_splits=3, shuffle=True, random_state=42
    ).split(X, y, groups))
    for fit, validation in folds:
        if set(groups[fit]) & set(groups[validation]):
            raise ValueError("Validation groups overlap.")
        if len(np.unique(y[fit])) != 2 or len(np.unique(y[validation])) != 2:
            raise ValueError("Each fold must contain both activity classes.")

    results = []
    predictions = data[["label", "split_group"]].copy()
    for name, weight in [("standard", None), ("balanced", "balanced")]:
        scores = np.empty(len(data))
        metrics = []
        for fold, (fit, validation) in enumerate(folds, start=1):
            model = RandomForestClassifier(
                n_estimators=100, random_state=42, class_weight=weight
            )
            model.fit(X[fit], data.label.iloc[fit])
            score = model.predict_proba(X[validation])[:, list(model.classes_).index("active")]
            scores[validation] = score
            predicted = model.predict(X[validation]) == "active"
            metrics.append(dict(
                fold=fold, training_count=len(fit), validation_count=len(validation),
                inactive_count=int((~y[validation]).sum()),
                average_precision=float(average_precision_score(y[validation], score)),
                baseline_average_precision=float(y[validation].mean()),
                balanced_accuracy=float(balanced_accuracy_score(y[validation], predicted)),
                inactive_recall=float(recall_score(~y[validation], ~predicted)),
            ))
        predictions[name + "_score"] = scores
        results.append(dict(
            name=name, class_weight=weight, folds=metrics,
            mean_average_precision=float(np.mean([m["average_precision"] for m in metrics])),
        ))
    # Fixed selection rule, with the standard forest preferred for exact ties.
    selected = max(results, key=lambda result: result["mean_average_precision"])
    model = RandomForestClassifier(
        n_estimators=100, random_state=42, class_weight=selected["class_weight"]
    )
    model.fit(X, data.label)
    model_path = ROOT / "models/egfr_L858R_random_forest.joblib"
    model_path.parent.mkdir(exist_ok=True)
    joblib.dump(model, model_path)
    restored = joblib.load(model_path)
    np.testing.assert_array_equal(model.predict_proba(X), restored.predict_proba(X))
    files = ["data/processed/egfr_L858R_scaffold_split.csv",
             "data/processed/egfr_L858R_fingerprints.npz"]
    report = dict(
        target="single-mutant EGFR L858R", training_count=len(data),
        selection_rule="Highest mean active-class average precision across three grouped folds",
        threshold="Default classifier decision, without threshold tuning",
        selected=selected["name"], candidates=results,
        sklearn_version=sklearn.__version__,
        inputs={name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in files},
        model_sha256=hashlib.sha256(model_path.read_bytes()).hexdigest(),
        test_predictions_generated=False,
    )
    report_path = ROOT / "docs/research/l858r-training-validation.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    predictions.to_csv(ROOT / "data/processed/egfr_L858R_training_oof.csv")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    train_l858r()
