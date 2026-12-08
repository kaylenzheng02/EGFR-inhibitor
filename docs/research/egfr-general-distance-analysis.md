# general EGFR: accuracy versus distance from the training set

The frozen Random Forest scored 320 held-out compounds (279 active, 41 inactive).
Each compound is placed by its highest ECFP4 Tanimoto similarity to any of the 1280 training compounds.
This model predates the checksummed selection process, so its provenance is not verified here.

## Reference points

| Method | Accuracy | Balanced accuracy |
| --- | ---: | ---: |
| Predict every compound active | 0.8719 | 0.5000 |
| Nearest training compound's label | 0.9500 | 0.8465 |
| Random Forest | 0.9563 | 0.8501 |

The Random Forest classifies 27 more compounds correctly than predicting the majority class for every compound.

## Distance to the training set

Nearest-neighbour similarity runs from 0.131 to 0.987, median 0.793.

| Nearest-neighbour Tanimoto | Compounds | Predicted active | Model accuracy | 95% CI | 1-NN accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.00–0.40 | 10 | 2 | 0.800 | 0.49–0.94 | 0.800 |
| 0.40–0.55 | 4 | 3 | 0.750 | 0.30–0.95 | 0.500 |
| 0.55–0.70 | 36 | 34 | 0.917 | 0.78–0.97 | 0.889 |
| 0.70–1.00 | 270 | 250 | 0.970 | 0.94–0.98 | 0.970 |

Aggregate accuracy per band is confounded, because the bands hold different proportions of inactive compounds and the model predicts active for 289 of 320 compounds. Per-class recall separates the two effects.

## Per-class recall by distance

| Nearest-neighbour Tanimoto | Active n | Active recall | Inactive n | Inactive recall |
| --- | ---: | ---: | ---: | ---: |
| 0.00–0.40 | 2 | 0.500 | 8 | 0.875 |
| 0.40–0.55 | 2 | 1.000 | 2 | 0.500 |
| 0.55–0.70 | 31 | 1.000 | 5 | 0.400 |
| 0.70–1.00 | 244 | 0.996 | 26 | 0.731 |

## Does recall depend on distance?

Each band edge is tested as a split point, so the threshold is not selected after seeing which one looks strongest. Fisher exact, two-tailed.

| Split at Tanimoto | Active recall below / at-or-above | p | Inactive recall below / at-or-above | p |
| --- | ---: | ---: | ---: | ---: |
| 0.40 | 1/2 → 276/277 | 0.014 | 7/8 → 22/33 | 0.398 |
| 0.55 | 3/4 → 274/275 | 0.029 | 8/10 → 21/31 | 0.694 |
| 0.70 | 34/35 → 243/244 | 0.236 | 10/15 → 19/26 | 0.730 |

The strongest split for inactive recall is at Tanimoto 0.40: 7 of 8 inactive compounds below it were recalled, against 22 of 33 at or above (p = 0.398). The equivalent split for active recall gives p = 0.014.

The gap between the two classes overall is the larger effect (p = 3.1e-10).

## Score resolution

The 320 compounds take only 54 distinct scores at two decimal places. 291 compounds share a score with at least one other compound, and the largest tie covers 164.
Ranking positions inside a tie are decided by the sort tie-breaker, not by the model.

## Limits

Only 41 inactive compounds are held out in total, so one inactive error moves inactive recall by 2.4 percentage points. The confidence intervals above are Wilson score intervals; bands holding a handful of compounds cannot distinguish a real effect from sampling noise.
The distance result for inactive compounds rests on 8 inactive compounds below Tanimoto 0.40 and 33 at or above it, and 3 split points were tested rather than one. A Bonferroni correction across those split points multiplies each p value by 3.
This analysis describes one frozen split and does not retrain or reselect the model.
