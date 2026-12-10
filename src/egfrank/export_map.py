import argparse
import json

from pathlib import Path

import joblib
import numpy as np
from rdkit import Chem
from rdkit.Chem.Draw import rdMolDraw2D
from sklearn.manifold import TSNE

from .train import load_training_data


STRUCTURE_DIR = "structures"


def write_structure(smiles, compound_id, directory):
    """Draw one compound and return the filename the browser should request.

    These were base64 data URIs inside the export, which made the depictions
    97% of a 2 MB JSON file the register could not render until all of it had
    arrived. As separate files they are fetched only for the rows on screen,
    cached individually, and compressed by the server - the repeated per-path
    style attributes RDKit emits are ideal for gzip and terrible for base64.
    """
    molecule = Chem.MolFromSmiles(smiles)
    if molecule is None:
        raise ValueError(f"Could not render structure: {smiles}")
    drawer = rdMolDraw2D.MolDraw2DSVG(280, 180)
    options = drawer.drawOptions()
    options.clearBackground = False
    options.setBackgroundColour((1, 1, 1, 0))
    rdMolDraw2D.PrepareAndDrawMolecule(drawer, molecule)
    drawer.FinishDrawing()
    name = f"{compound_id}.svg"
    (directory / name).write_text(drawer.GetDrawingText(), encoding="utf-8")
    return f"{STRUCTURE_DIR}/{name}"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", choices=["general", "L858R"], default="general")
    options = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    features, split = load_training_data(options.target)
    test = split["split"].eq("test")
    rows = split.loc[test]
    bits = features[test].astype(np.float64)
    training_rows = split.loc[~test]
    training_bits = features[~test].astype(np.float64)
    model_name = "egfr_random_forest.joblib" if options.target == "general" else "egfr_L858R_random_forest.joblib"
    model = joblib.load(root / "models" / model_name)
    scores = model.predict_proba(bits)[:, list(model.classes_).index("active")]

    overlap = bits @ bits.T
    total = bits.sum(axis=1)
    distance = 1 - overlap / (total[:, None] + total - overlap)
    coords = TSNE(metric="precomputed", init="random", random_state=42,
                  perplexity=15).fit_transform(distance.copy())
    # One divisor for both axes, then centre the shorter one. Normalising each
    # axis to 0..1 separately stretched the layout to fill a square: this run
    # spans 25.8 by 11.9, so the short axis was being inflated 2.17x. The
    # distances here are already not chemical distances, but there is no reason
    # for the picture to misreport its own shape on top of that.
    coords = coords - coords.min(axis=0)
    coords = coords / np.ptp(coords, axis=0).max()
    coords = coords + (1 - np.ptp(coords, axis=0)) / 2
    np.fill_diagonal(distance, np.inf)
    training_overlap = bits @ training_bits.T
    training_totals = training_bits.sum(axis=1)
    training_similarity = training_overlap / (
        total[:, None] + training_totals - training_overlap
    )
    # Rebuilt from scratch each run, so a renamed or dropped compound cannot
    # leave an orphaned depiction behind for the register to link to. The old
    # files go individually rather than with the directory: a dev server
    # watching public/ holds the directory open on Windows, and rmtree fails
    # there without raising when ignore_errors is set.
    structures = root / "frontend/public/data" / STRUCTURE_DIR
    structures.mkdir(parents=True, exist_ok=True)
    for stale in structures.glob("*.svg"):
        stale.unlink()

    compounds = []
    for i, (compound_id, row) in enumerate(rows.iterrows()):
        neighbor_indices = np.argsort(distance[i], kind="stable")[:4]
        analogue_indices = np.argsort(-training_similarity[i], kind="stable")[:3]
        record = dict(
            id=compound_id,
            score=float(scores[i]),
            predictedLabel=str(model.predict(bits[i:i + 1])[0]),
            label=row.label,
            low=float(row.min_ic50_nm),
            high=float(row.max_ic50_nm),
            smiles=row.canonical_smiles,
            structure=write_structure(row.canonical_smiles, compound_id, structures),
            scaffold=row.scaffold,
            evidenceGrade=getattr(row, "evidence_grade", None),
            measurements=int(row.measurements),
            assayIds=str(row.assay_ids).split(";") if getattr(row, "assay_ids", "") else [],
            documentIds=str(row.document_ids).split(";") if getattr(row, "document_ids", "") else [],
            x=float(coords[i, 0]),
            y=float(coords[i, 1]),
            neighbors=neighbor_indices.tolist(),
            neighborSimilarities=[float(1 - distance[i, j]) for j in neighbor_indices],
            trainingAnalogues=[
                {
                    "id": str(training_rows.index[j]),
                    "similarity": float(training_similarity[i, j]),
                    "label": str(training_rows.iloc[j].label),
                }
                for j in analogue_indices
            ],
        )
        compounds.append(record)
    filename = "compound_map.json" if options.target == "general" else "l858r_candidates.json"
    target = root / "frontend/public/data" / filename
    target.write_text(json.dumps(compounds, allow_nan=False), encoding="utf-8")
    print(f"Exported {len(compounds)} {options.target} held-out compounds to {target.name}")


if __name__ == "__main__":
    main()
