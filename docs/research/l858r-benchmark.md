# L858R held-out benchmark

The selected balanced Random Forest was evaluated on 66 reserved compounds.
Model and input checksums matched the saved training selection report.

| Method | Accuracy | Balanced accuracy | ROC-AUC | Average precision |
| --- | ---: | ---: | ---: | ---: |
| baseline | 0.8485 | 0.5000 | 0.5000 | 0.8485 |
| random_forest | 0.8788 | 0.6411 | 0.7830 | 0.9453 |

## Random Forest confusion matrix

| Experimental label | Predicted inactive | Predicted active |
| --- | ---: | ---: |
| Inactive | 3 | 7 |
| Active | 1 | 55 |

The benchmark measures the project's laboratory IC50 activity label for single-mutant L858R.
Only ten inactive compounds are held out, so one inactive error changes inactive recall by ten percentage points.
These results describe one frozen split. The test results must remain reserved for reporting when making subsequent model-development decisions.
Per-class precision, recall and F1 are recorded in l858r-benchmark.json.
