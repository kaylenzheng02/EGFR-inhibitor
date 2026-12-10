"""Score a supplied compound CSV using the saved L858R model."""
import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from .fingerprints import generate_fingerprints


ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.input.resolve() == args.output.resolve():
        raise ValueError("Choose a separate output file.")
    data = pd.read_csv(args.input)
    required = ["molecule_chembl_id", "canonical_smiles"]
    if not set(required).issubset(data.columns):
        raise ValueError(f"Input requires columns {required}")
    if data.empty or data[required].isna().any().any():
        raise ValueError("Supply at least one compound with an ID and SMILES.")
    if data.molecule_chembl_id.duplicated().any():
        raise ValueError("Compound IDs must be unique.")
    model_path = ROOT / "models/egfr_L858R_random_forest.joblib"
    selection = json.loads((ROOT / "docs/research/l858r-training-validation.json").read_text())
    if hashlib.sha256(model_path.read_bytes()).hexdigest() != selection["model_sha256"]:
        raise ValueError("Model differs from the recorded L858R training run.")
    features = generate_fingerprints(data)
    model = joblib.load(model_path)
    data["active_score"] = model.predict_proba(features)[:, list(model.classes_).index("active")]
    data["predicted_label"] = model.predict(features)
    data["score_rank"] = data.active_score.rank(method="min", ascending=False).astype(int)
    data["score_tie_size"] = data.groupby("active_score").active_score.transform("size")
    data = data.sort_values(["active_score", "molecule_chembl_id"], ascending=[False, True])
    args.output.parent.mkdir(parents=True, exist_ok=True)
    data.to_csv(args.output, index=False)
    print(f"Saved {len(data)} predictions to {args.output}")


if __name__ == "__main__":
    main()
