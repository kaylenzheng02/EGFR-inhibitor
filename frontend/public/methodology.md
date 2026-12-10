# EGFRank methodology

## Research question

EGFRank tests whether chemical structure can help rank compounds for biochemical inhibition of human EGFR carrying the L858R mutation. Other mutations, mutation combinations, cellular response experiments, binding measurements and clinical outcomes are outside this target.

The activity rule is fixed at an IC50 of 1,000 nM or lower. The model score is a ranking value, not a calibrated probability and not a clinical prediction.

## Source data and traceability

- Source: ChEMBL API activity records for target CHEMBL203 and endpoint IC50
- Snapshot retrieved: November 13, 2026 at 18:49:40 UTC
- ChEMBL release number: not recorded by the snapshot manifest
- Source activity records: 26,600
- Activity identifiers: unique in the preserved snapshot
- Integrity: the recorded snapshot checksum matches the project manifest
- Preserved links: activity, assay, compound and source-document identifiers

## Assay review and filtering

The automated screen found 473 assay descriptions naming L858R. Manual review included 47 assays that matched the exact biochemical target definition. Assays were excluded when they involved additional mutations, cellular growth or viability, a different endpoint, or insufficient target detail.

After assay and activity-quality checks, 343 eligible measurements remained. Measurements required a readable compound structure, a valid IC50 value and a traceable source record.

## Compound labels

Eligible measurements were grouped by compound. A compound was labeled active only when all eligible results were at or below 1,000 nM. The final validated dataset contains:

- 329 compounds
- 281 active compounds
- 48 inactive compounds
- 0 unresolved label conflicts

## Training and held-out evaluation

Chemically connected compounds, identical structures, shared scaffolds and identical model-input groups were kept on one side of the split. This reduces the risk that a close analogue appears in both training and testing.

- Training set: 263 compounds
- Held-out test set: 66 compounds
- Recorded leakage across protected identifiers and chemical groups: 0

The test set was frozen before model selection. Two Random Forest configurations were compared with grouped validation inside the training set. The selected model is a class-balanced, 100-tree Random Forest.

## Model and software version

- Molecular representation: 2,048-bit Morgan fingerprints
- Morgan radius: 2
- Chirality: enabled
- RDKit version: 2026.09.1
- scikit-learn version: 1.9.1
- Split random seed: 42
- Model random seed: 42
- Saved model artifact date: December 4, 2026
- Model version: SHA-256 `6f1895a58a5e203c2109c8f7b8f899c7eb5b72e9a577ca10e81471f1815c15e5`

The model file does not embed a separate training timestamp. The artifact date above is the saved file timestamp.

## Evaluation results

- Correct classifications: 58 of 66
- Active compounds found: 55 of 56
- Inactive compounds found: 3 of 10
- ROC-AUC: 0.783
- Average precision: 0.945

The class imbalance matters: inactive compounds are uncommon, and performance on the inactive class is substantially weaker than performance on the active class.

## Top 12 selection

The displayed Top 12 are held-out historical test compounds sorted by descending model score, with ChEMBL compound ID used as a reproducible tie-breaker. Eleven of the twelve were historically active.

Seven compounds share the cutoff score of 0.98 while only four positions are available. The exact twelve are therefore one reproducible selection, not a uniquely superior set of compounds.

## Limitations

- This is a retrospective benchmark, not a prospective discovery claim.
- The model score is not a probability of laboratory, clinical or patient success.
- Most compound labels are supported by only one eligible measurement.
- The inactive class is small, and inactive-class performance is limited.
- Results apply only to the defined EGFR L858R biochemical endpoint.

## Reproducibility

The [source repository](https://github.com/kaylenzheng02/EGFR-inhibitor) preserves the target specification, assay decisions, processed validation data, split assignments, model artifacts and frontend exports. The [frontend result data](https://github.com/kaylenzheng02/EGFR-inhibitor/blob/main/frontend/public/data/l858r_candidates.json) can be downloaded separately. Automated tests check the data-processing and model workflow.

The frontend candidate export can be regenerated after retraining with:

```text
python -m src.egfrank.export_map --target L858R
```

