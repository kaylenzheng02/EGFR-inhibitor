# Four measured bottlenecks

Every number on this page comes from this repository. The point of collecting
them in one place is that they are not four separate problems: they are four
views of one problem, which is that a structure-activity model trained on
published literature mostly learns what the literature already contains.

Target: single-mutant EGFR L858R biochemical inhibition, 1,000 nM activity
cutoff, defined in [l858r-target-spec.md](../research/l858r-target-spec.md).
Held-out set: 66 compounds whose Murcko scaffolds are absent from training.

---

## 1. The baseline is almost the model

| Method | Correct | Accuracy |
| --- | ---: | ---: |
| Predict "active" for every compound | 56 / 66 | 84.8% |
| Copy the nearest training compound's label | 55 / 66 | 83.3% |
| Random forest on Morgan fingerprints | 58 / 66 | 87.9% |

The model wins. It wins by **two compounds** over a rule that requires no model,
no fingerprints and no training — and by three over a lookup that requires no
model either. On the earlier general-EGFR benchmark the margin is thinner still:
306/320 for the forest against 304/320 for the label copy, a difference of two
compounds out of 320.

Evidence: [l858r-benchmark.md](../research/l858r-benchmark.md),
`src/egfrank/evaluate.py`.

**Why it is a bottleneck.** A two-compound margin is not a capability you can
build a pipeline on. It is within the range that a different random seed, a
slightly different split, or ten more published measurements could erase. Any
future that assumes "the model ranks candidates" needs a margin large enough to
survive the data changing, and this one is not.

---

## 2. The model cannot tell most compounds apart

66 compounds receive **27 distinct scores**. The largest group sharing a single
score holds **7 compounds**, and **54 of the 66** share their score with at
least one other compound.

Evidence: derived in `frontend/src/analysis.ts`, pinned in
`frontend/src/analysis.test.ts`.

**Why it is a bottleneck.** The output is called a ranking, and a ranking is
what a chemist would act on — the top ten get synthesised. But within a tie the
order is produced by whatever the sort falls back on, which here is the compound
identifier. For most of this list, "rank 12" means "somewhere in a group of
seven" and the specific position is an artefact of alphabetical order. A world
where models triage candidate libraries needs models that *discriminate*, and
accuracy does not measure discrimination.

---

## 3. Accuracy is a function of distance from the training set

| Nearest-neighbour Tanimoto | Compounds | Accuracy |
| ---: | ---: | ---: |
| < 0.55 | 11 | 81.8% |
| 0.55 – 0.70 | 12 | 58.3% |
| ≥ 0.70 | 43 | 97.7% |

The median held-out compound sits at **0.759** similarity to its nearest
training compound. The scaffold-grouped split guarantees the *scaffold* is new;
it does not make the *chemistry* new, and most of this "held-out" set is close
kin to something the model has already seen.

The honest caveat: with 66 compounds these band differences do not clear a
Bonferroni-corrected significance threshold, and the middle band's 58.3% rests
on 12 compounds. The pattern should be read as consistent with interpolation,
not as a demonstrated law.

Evidence: [l858r-distance-analysis.md](../research/l858r-distance-analysis.md),
`src/egfrank/analyze_distance.py`.

**Why it is a bottleneck.** The compounds a model is useful for are the ones far
from anything measured — that is what discovery means. Those are the compounds
where this model's accuracy is worst and least certain. The model is most
trustworthy exactly where it is least needed.

---

## 4. The labels are thin, and the data only records successes

**Class imbalance.** 1,396 of 1,600 labeled compounds are active; 56 of the 66
held out are active. The literature records what worked. Inhibitors that failed
were largely never published, so the model's idea of "inactive" is built from a
small, unrepresentative residue — 10 held-out inactives in total.

**Which errors happen.** 7 of the model's 8 errors are inactive compounds called
active. In a screening pipeline those are the expensive errors: synthesis and
assay time spent on compounds that do not work.

**Evidence depth.** 65 of the 66 held-out compounds carry evidence grade C,
meaning their activity label rests on a *single* eligible measurement. One
carries grade A. The benchmark's ground truth is, for almost every compound, one
number from one paper.

**Yield.** 26,600 ChEMBL records reduced to 1,600 usable labeled compounds,
roughly 6%, after assay review and consistency screening
([PROJECT_HISTORY.md](../../PROJECT_HISTORY.md)).

Evidence: [l858r-dataset-validation.md](../research/l858r-dataset-validation.md),
`src/egfrank/review_mutant_assays.py`, per-compound grades in
`frontend/public/data/l858r_candidates.json`.

**Why it is a bottleneck.** This is the deepest of the four, because the other
three are downstream of it. A model cannot learn a decision boundary from one
side of it. No architecture change fixes a dataset that contains almost no
measured failures, and no amount of compute manufactures the negative results
that were never written down.

---

## What the four add up to

The usual framing is that computational drug discovery is bottlenecked by
models. These measurements point somewhere else: the binding constraint is the
**measurement record** — its coverage, its balance, its depth per compound, and
the fact that it is a publication record rather than an experimental one.

That reframing is what the scenarios in [two-futures.md](two-futures.md) turn
on, and it is also why this project reports baselines next to every result. A
field whose benchmarks omit the majority-class baseline cannot tell the
difference between a model that works and a dataset that is 87% one class.
