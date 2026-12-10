# Research outputs

What is in this folder, and which files a script will overwrite.

Three kinds of file live here and they are not interchangeable. Most are
written by a script and will be replaced the next time it runs. One is
maintained by hand and is read as an input. Two are documents.

Check this list before editing anything here. An edit to a generated file
survives until the next run of the script that writes it, and then it is
gone without a warning.

## Generated

Written by a script. Do not edit; change the script, or the data it reads,
and run it again.

| File | Written by |
| --- | --- |
| `cutoff-sensitivity.json` | `compare_cutoffs.py` |
| `egfr-general-distance-analysis.json` | `analyze_distance.py --target general` |
| `egfr-general-distance-analysis.md` | `analyze_distance.py --target general` |
| `l858r-assay-review.csv` | `review_mutant_assays.py --variant L858R` |
| `l858r-benchmark.json` | `evaluate_l858r.py` |
| `l858r-benchmark.md` | `evaluate_l858r.py` |
| `l858r-dataset-validation.md` | `validate_l858r_dataset.py` |
| `l858r-distance-analysis.json` | `analyze_distance.py --target L858R` |
| `l858r-distance-analysis.md` | `analyze_distance.py --target L858R` |
| `l858r-shortlist.json` | `rank_l858r.py` |
| `l858r-split-validation.md` | `split_data.py` |
| `l858r-training-validation.json` | `train_l858r.py` |
| `mutant-assay-review.csv` | `review_mutant_assays.py` (all variants) |
| `phase2-assay-review.csv` | `review_assays.py` |
| `second-target-split-comparison.json` | `second_target.py` |
| `split-comparison.json` | `compare_splits.py` |

Two of these are read back as well as written. `l858r-training-validation.json`
records the selected model and its checksum, and `evaluate_l858r.py` and
`predict_l858r.py` refuse to run against a model that does not match it. So
deleting it does not just lose a report, it breaks evaluation and prediction
until `train_l858r.py` has run again.

## Maintained by hand

| File | Read by |
| --- | --- |
| `l858r-assay-decisions.csv` | `review_mutant_assays.py`, `validate_l858r_dataset.py` |

This is the reviewed decision for every candidate L858R assay, and it is an
input: no script writes it. It is deliberately a different file from
`l858r-assay-review.csv`, which is the regenerated audit beside it, so that
rerunning the screen never overwrites a judgement made by a person. The two
names are one word apart, which is the reason this file exists.

`review_mutant_assays.py --variant L858R --require-reviewed` stops unless
every candidate assay the screen found has a decision recorded here.

## Documents

Written and edited by hand. No script reads or writes them.

| File | What it is |
| --- | --- |
| `l858r-target-spec.md` | The fixed prediction target: endpoint, eligibility, exclusions, labelling rule, modelling gate |
| `egfr-sample-assays.md` | The assay review behind the 100-measurement pilot sample |
