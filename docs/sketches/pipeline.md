# Pipeline

From a ChEMBL snapshot to the numbers the frontend states. Counts are for the
L858R target; the general-EGFR path is the same shape with different totals.

```
  ChEMBL web services
          |
          |  src/egfrank/fetch_data.py
          |  writes a dated snapshot + manifest.json with a SHA-256 checksum,
          |  so every downstream count is attributable to exact bytes
          v
  data/raw/egfr_ic50_<timestamp>/egfr_ic50.csv ............. 26,600 records
          |
          |  src/egfrank/review_assays.py          (general EGFR)
          |  src/egfrank/review_mutant_assays.py   (--variant L858R)
          |
          |  Assay-level review, not record-level filtering: each assay is
          |  judged against docs/research/l858r-target-spec.md — right target,
          |  right mutation, biochemical, exact IC50. Decisions are kept in
          |  docs/research/l858r-assay-decisions.csv, SEPARATE from the
          |  regenerated audit, so a re-run cannot overwrite human judgement.
          v
  data/processed/egfr_training.csv .......................... 1,600 compounds
          |                                                   (1,396 active,
          |                                                      204 inactive)
          |  Consistency rule: active only if ALL eligible IC50 <= 1,000 nM.
          |  Compounds whose measurements disagree across papers are written
          |  to a conflicts file and excluded rather than majority-voted.
          |
          |  src/egfrank/validate_l858r_dataset.py
          |  fails loudly on duplicate IDs, unparseable SMILES, labels that
          |  do not follow from the measurements
          v
  src/egfrank/fingerprints.py
          |  RDKit Morgan / ECFP4: 2,048 bits, radius 2, chirality on
          v
  src/egfrank/split_data.py
          |
          |  Murcko scaffold grouping: a scaffold lands entirely on one side.
          |  This is the leakage defence AND the thing bottleneck 3 shows to
          |  be insufficient -- a new scaffold is not new chemistry. Median
          |  held-out compound still sits at 0.759 Tanimoto to training.
          v
      train ----------------------------+------------------ held out
  1,280 compounds (general)             |            320 (general)
                                        |             66 (L858R)
          |                             |
          |  train.py / train_l858r.py  |
          |  100-tree random forest     |
          v                             |
  models/egfr_random_forest.joblib      |
          |                             |
          +-------------+---------------+
                        |
                        |  evaluate.py / evaluate_l858r.py
                        v
        +---------------+----------------+-------------------+
        |               |                |                   |
   forest 58/66   majority 56/66   lookup 55/66      analyze_distance.py
    (87.9%)         (84.8%)          (83.3%)          accuracy by Tanimoto
        |               |                |             band to training set
        +---------------+----------------+-------------------+
                        |
                        |  The three are reported together, always. Reporting
                        |  only the first would make a 2-compound margin look
                        |  like a capability.
                        v
              docs/research/l858r-benchmark.md
              docs/research/l858r-distance-analysis.md
                        |
                        |  src/egfrank/export_map.py --target L858R
                        |  scores, labels, IC50 ranges, evidence grades,
                        |  assay + document IDs, RDKit structure SVGs,
                        |  nearest training analogues (descending similarity),
                        |  2-D map coordinates
                        v
        frontend/public/data/l858r_candidates.json ........... 66 compounds
                        |
                        |  frontend/src/analysis.ts derives every headline
                        |  number at render time; analysis.test.ts pins them
                        |  against this file so a retrain breaks the test
                        |  instead of silently rewriting the argument
                        v
                  /findings   /method   /data
```

## Two properties worth naming

**Provenance is checksummed end to end.** The manifest records the snapshot's
checksum, assay decisions are stored apart from the generated audit, and every
compound in the export carries the assay and document IDs its label came from —
which is what makes the ChEMBL links on `/data` an audit trail rather than a
convenience.

**The baselines are computed in the same place as the model.** They are not a
later robustness check; `evaluate.py` emits all three or none. That ordering is
deliberate, and it is the practice the worldbuilding documents argue the field
is missing.

## Re-running it

See [Run the benchmark in PowerShell](../../README.md#run-the-benchmark-in-powershell).
With the model, fingerprints and split already present, the evaluation step
alone reproduces both classification reports and confusion matrices.
