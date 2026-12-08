# single-mutant EGFR L858R: accuracy versus distance from the training set

The frozen Random Forest scored 66 held-out compounds (56 active, 10 inactive).
Each compound is placed by its highest ECFP4 Tanimoto similarity to any of the 263 training compounds.
Model and input checksums matched the saved training selection report.

## Reference points

| Method | Accuracy | Balanced accuracy |
| --- | ---: | ---: |
| Predict every compound active | 0.8485 | 0.5000 |
| Nearest training compound's label | 0.8333 | 0.5321 |
| Random Forest | 0.8788 | 0.6411 |

The Random Forest classifies 2 more compounds correctly than predicting the majority class for every compound.

## Distance to the training set

Nearest-neighbour similarity runs from 0.293 to 0.990, median 0.759.

| Nearest-neighbour Tanimoto | Compounds | Predicted active | Model accuracy | 95% CI | 1-NN accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.00–0.40 | 4 | 4 | 0.750 | 0.30–0.95 | 0.750 |
| 0.40–0.55 | 7 | 7 | 0.857 | 0.49–0.97 | 0.857 |
| 0.55–0.70 | 12 | 11 | 0.583 | 0.32–0.81 | 0.667 |
| 0.70–1.00 | 43 | 40 | 0.977 | 0.88–1.00 | 0.884 |

Aggregate accuracy per band is confounded, because the bands hold different proportions of inactive compounds and the model predicts active for 62 of 66 compounds. Per-class recall separates the two effects.

## Per-class recall by distance

| Nearest-neighbour Tanimoto | Active n | Active recall | Inactive n | Inactive recall |
| --- | ---: | ---: | ---: | ---: |
| 0.00–0.40 | 3 | 1.000 | 1 | 0.000 |
| 0.40–0.55 | 6 | 1.000 | 1 | 0.000 |
| 0.55–0.70 | 8 | 0.875 | 4 | 0.000 |
| 0.70–1.00 | 39 | 1.000 | 4 | 0.750 |

## Does recall depend on distance?

Each band edge is tested as a split point, so the threshold is not selected after seeing which one looks strongest. Fisher exact, two-tailed.

| Split at Tanimoto | Active recall below / at-or-above | p | Inactive recall below / at-or-above | p |
| --- | ---: | ---: | ---: | ---: |
| 0.40 | 3/3 → 52/53 | 1.000 | 0/1 → 3/9 | 1.000 |
| 0.55 | 9/9 → 46/47 | 1.000 | 0/2 → 3/8 | 1.000 |
| 0.70 | 16/17 → 39/39 | 0.304 | 0/6 → 3/4 | 0.033 |

The strongest split for inactive recall is at Tanimoto 0.70: 0 of 6 inactive compounds below it were recalled, against 3 of 4 at or above (p = 0.033). The equivalent split for active recall gives p = 0.304.

The gap between the two classes overall is the larger effect (p = 1.2e-06).

## Score resolution

The 66 compounds take only 27 distinct scores at two decimal places. 54 compounds share a score with at least one other compound, and the largest tie covers 7.
Ranking positions inside a tie are decided by the sort tie-breaker, not by the model.

## Limits

Only 10 inactive compounds are held out in total, so one inactive error moves inactive recall by 10.0 percentage points. The confidence intervals above are Wilson score intervals; bands holding a handful of compounds cannot distinguish a real effect from sampling noise.
The distance result for inactive compounds rests on 6 inactive compounds below Tanimoto 0.70 and 4 at or above it, and 3 split points were tested rather than one. A Bonferroni correction across those split points multiplies each p value by 3.
This analysis describes one frozen split and does not retrain or reselect the model.
