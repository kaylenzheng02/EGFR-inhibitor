# EGFRank

EGFRank uses chemical structures to rank compounds by their likelihood of inhibiting human EGFR in laboratory assays. Non-small cell lung cancer (NSCLC) motivates the choice of target. The model learns from published EGFR measurements in ChEMBL, and its benchmark evaluates laboratory activity. Predicting patient response would require clinical data.

## Demo

Download or open [`demo/EGFRank-Demo.html`](demo/EGFRank-Demo.html) in a browser. This standalone snapshot preserves the earlier general-EGFR prototype and needs no installation. The current React app is the L858R evidence and decision workspace described below. See the [demo instructions](demo/README.md).

## Dataset and model

The [project history](PROJECT_HISTORY.md) documents how 26,600 ChEMBL records yielded 1,600 compounds with consistent activity labels. A compound qualified as active when all its eligible IC50 measurements were at or below 1,000 nM. Of the labeled compounds, 1,396 were active and 204 inactive.

RDKit represents each structure as a 2,048-bit Morgan fingerprint with radius 2 and chirality enabled. A 100-tree Random Forest learns from 1,280 compounds. The remaining 320 form the test set. The split keeps each chemical scaffold (the core molecular framework) entirely on one side so the benchmark tests compounds with scaffolds absent from training.

## First benchmark

| Method | Correct predictions | Accuracy | ROC-AUC | Average precision (active class) |
| --- | ---: | ---: | ---: | ---: |
| Always predict active | 279 / 320 | 87.2% | 0.500 | 0.872 |
| Random Forest | 306 / 320 | 95.6% | 0.929 | 0.981 |

| Experimental label | Predicted inactive | Predicted active |
| --- | ---: | ---: |
| Inactive | 29 | 12 |
| Active | 2 | 277 |

The forest identified 29 of 41 inactive compounds while retaining 277 of 279 active compounds. For the active class, precision was 0.96, recall was 0.99, and F1 was 0.98. ROC-AUC and average precision summarize the ordering of the full test set by score. The number of experimentally active compounds among the top 12 remains to be calculated.

## Run the benchmark in PowerShell

Run these commands from the repository root. For a new environment:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install pandas numpy rdkit scikit-learn joblib
```

Starting with the labeled dataset at `data/processed/egfr_training.csv`, run:

```powershell
.\.venv\Scripts\python.exe src/egfrank/fingerprints.py
.\.venv\Scripts\python.exe src/egfrank/split_data.py
.\.venv\Scripts\python.exe src/egfrank/train.py
.\.venv\Scripts\python.exe src/egfrank/evaluate.py
```

Training saves `models/egfr_random_forest.joblib`. If the saved model, fingerprints and split are already present, run just the evaluation command to print both classification reports and confusion matrices.

To rebuild the labels, run `src/egfrank/review_assays.py` with the project Python interpreter. It expects the original local CSV at `data/raw/egfr_ic50_20261113T184940536954Z/egfr_ic50.csv`. The [snapshot manifest](data/raw/egfr_ic50_20261113T184940536954Z/manifest.json) records its checksum. The [downloader](src/egfrank/fetch_data.py) creates a new dated snapshot on each run. To analyze a new snapshot, update the review script’s `SNAPSHOT` path first. A newer ChEMBL release can yield different counts and scores.

## Explore the data

The React app opens with a plain-language explanation of the verified L858R benchmark and a Python-generated 3D ASCII rotation of a real ranked compound. It shows real RDKit structure depictions, explains model scores and historical lab outcomes, lets a visitor inspect the closest training analogues, and builds an understandable twelve-compound example list. A Research process section traces the work from the 26,600-record ChEMBL snapshot through assay review, dataset validation, leakage-safe splitting, training, and evaluation. Scientific metadata stays behind an optional details control, and the interface labels the results as a retrospective benchmark so they are not confused with a prospective candidate library. From the repository root:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open the local URL printed by Vite. To refresh the pilot from `data/raw/egfr_sample.csv`, run `src/egfrank/preprocess.py` with the project Python interpreter from the repository root. It screens measurements and calculates `pIC50 = 9 - log10(IC50 in nM)`.

[`src/egfrank/export_map.py`](src/egfrank/export_map.py) writes frontend-ready held-out compounds, model scores, experimental evidence, molecular structure SVGs, map coordinates, and nearest training analogues. Regenerate the L858R export after retraining with `python src/egfrank/export_map.py --target L858R`. The earlier general-EGFR export remains available with the default target.

[`src/egfrank/export_hero_molecule.py`](src/egfrank/export_hero_molecule.py) generates a seeded RDKit 3D conformer for a real ranked L858R compound and exports 48 pre-rendered ASCII rotation frames for the home-page background. Run it after changing the representative compound.

The next milestone is a variant-specific model. The first fixed target is **single-mutant EGFR L858R biochemical inhibition**, using exact IC50 measurements and the existing 1,000 nM activity cutoff. L858R/T790M and every other mutation combination remain separate prediction targets. The [target specification](docs/research/l858r-target-spec.md) defines the endpoint, eligibility rules, exclusions, labeling rule, and modeling gate. [`src/egfrank/review_mutant_assays.py`](src/egfrank/review_mutant_assays.py) is the current automated screen; its L858R assay decisions must be audited before model training.

Run the provisional L858R-only screen from the repository root:

```powershell
.\.venv\Scripts\python.exe src/egfrank/review_mutant_assays.py --variant L858R
```

The command writes the generated assay audit to `docs/research/l858r-assay-review.csv` and target-specific training, conflict, exclusion, and summary files under `data/processed`. Reviewed decisions and notes live in `docs/research/l858r-assay-decisions.csv`, so they remain separate from the regenerated audit. All 47 current candidate assays are reviewed and included. Run the command with `--require-reviewed` to verify that no candidate introduced by a future data or parser change remains pending.

Generate the L858R fingerprints and run the pre-benchmark dataset validation with:

```powershell
.\.venv\Scripts\python.exe src/egfrank/fingerprints.py --target L858R
.\.venv\Scripts\python.exe src/egfrank/validate_l858r_dataset.py
```

The [validation report](docs/research/l858r-dataset-validation.md) records identity, label, provenance, chemical-scaffold, and fingerprint checks. The dataset passes those checks and is ready for a leakage-safe split. The split must keep both each Murcko scaffold and each identical-fingerprint group entirely on one side; several distinct structures produce the same hashed fingerprint.

Create and validate the frozen L858R benchmark split with:

```powershell
.\.venv\Scripts\python.exe src/egfrank/split_data.py --target L858R
```

The [split validation report](docs/research/l858r-split-validation.md) records a 263-compound training partition and a 66-compound held-out test partition. No compound ID, canonical structure, Murcko scaffold, identical-fingerprint group, or connected split group crosses the boundary. The held-out set must not be used for model selection.
## L858R training, benchmark, and predictions

The L858R backend now includes grouped model selection, a saved model, held-out evaluation, and ranked CSV exports. Three training-only grouped folds selected a class-balanced 100-tree Random Forest by mean active-class average precision (0.9708 versus 0.9591 for the standard forest).

On the 66-compound frozen test set, the model correctly classified 58 compounds (87.9%) against the always-active baseline's 56 (84.8%). It identified 55 of 56 active and three of ten inactive compounds. ROC-AUC was 0.7830 and average precision was 0.9453. The [benchmark report](docs/research/l858r-benchmark.md) documents the limitations of this small test set.

The twelve-compound benchmark shortlist includes eleven experimentally active compounds using ChEMBL ID to order tied scores. Seven compounds tie at the selection boundary, giving a possible eleven to twelve active compounds depending on tie selection. [Tie analysis](docs/research/l858r-shortlist.json)

Run from the repository root after generating the validated L858R dataset and frozen split:

```powershell
.\.venv\Scripts\python.exe src/egfrank/train.py --target L858R
.\.venv\Scripts\python.exe src/egfrank/evaluate.py --target L858R
.\.venv\Scripts\python.exe src/egfrank/rank_l858r.py
```

Training saves models/egfr_L858R_random_forest.joblib and records input and model checksums in docs/research/l858r-training-validation.json. Evaluation verifies these checksums. Predictions and the ranked test list are saved as egfr_L858R_test_predictions.csv and egfr_L858R_ranked_test.csv under data/processed.

To score a supplied CSV with molecule_chembl_id and canonical_smiles columns:

```powershell
.\.venv\Scripts\python.exe src/egfrank/predict_l858r.py --input candidates.csv --output predictions.csv
```

Use the saved training model to reproduce the benchmark. A prospective candidate library needs its own overlap review against the training and test compounds. Prediction scores represent the model's activity estimate and have not been calibrated as clinical probabilities.

Run the backend regression checks with:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests
```
