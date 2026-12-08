# Four measured reasons the ranking cannot choose the twelve

The lab has twelve testing slots and 200 candidates. The obvious use of a
prediction tool is to take the top twelve. Every number on this page comes from
this repository, and together they say that the top twelve is not a thing this
model produces.

Two benchmarks are cited, because the project ran two:

- **General EGFR** — 320 held-out compounds, scaffold-grouped split. This is
  the benchmark in the project write-up.
  [egfr-general-distance-analysis.md](../research/egfr-general-distance-analysis.md)
- **L858R** — 66 held-out compounds, the single-mutant target with verified
  provenance and graded evidence. Narrower and better documented.
  [l858r-benchmark.md](../research/l858r-benchmark.md)

---

## 1. There is no top twelve. There is a 164-way tie.

Of the 320 held-out compounds, **164 receive the single highest score of 1.00**.
The model produces only 54 distinct scores for 320 compounds, and **291 of the
320 are tied** with at least one other compound.

On the narrower L858R benchmark the same thing holds at smaller scale: 66
compounds, **27 distinct scores**, the largest tie **7** deep, **54 of 66**
tied.

Evidence: `frontend/public/data/compound_map.json` and
`frontend/public/data/l858r_candidates.json`; the L858R figures are pinned in
`frontend/src/analysis.test.ts`.

**What this does to the scenario.** Asking this model for twelve compounds
returns twelve names drawn from a group of 164 that it considers
indistinguishable. The prototype orders them by ChEMBL identifier, which is
honest about being arbitrary but is still arbitrary: it means the twelve
compounds that get tested are, in effect, the ones whose database IDs sort
first. The ranking is not choosing. Something else is choosing, and the score
is providing cover for it.

This is the finding that generates the rest of the project. A tie of 164 is not
a limitation to be engineered away before the tool is useful — it is the thing
a researcher most needs the interface to tell them.

---

## 2. The margin over guessing is small, and sits in one place

| General EGFR (320 compounds) | Correct | Accuracy |
| --- | ---: | ---: |
| Predict "active" for every compound | 279 / 320 | 87.2% |
| Copy the nearest training compound's label | 304 / 320 | 95.0% |
| Random forest | 306 / 320 | 95.6% |

| L858R (66 compounds) | Correct | Accuracy |
| --- | ---: | ---: |
| Predict "active" for every compound | 56 / 66 | 84.8% |
| Copy the nearest training compound's label | 55 / 66 | 83.3% |
| Random forest | 58 / 66 | 87.9% |

95.6% is a good-sounding number until the row above it is printed. A rule that
requires no model, no fingerprints and no training gets 87.2%, and a
nearest-neighbour label copy — still no model — gets 95.0%, two compounds
behind the forest.

Evidence: `src/egfrank/evaluate.py`,
[egfr-general-distance-analysis.md](../research/egfr-general-distance-analysis.md).

**Where the real contribution is.** It is not in finding actives. Guessing
finds those. The forest identifies **29 of the 41 inactive** compounds while
keeping **277 of the 279 actives**, and *that* is worth something to a lab with
twelve slots: an inactive correctly flagged is a slot not wasted. It also calls
**twelve inactive compounds active** and misses two actives. Those two error
types cost different things — one burns a testing slot, the other quietly drops
a candidate — and a tool meant to inform allocation has to show both.

---

## 3. Accuracy depends on how familiar the chemistry is

L858R accuracy by nearest-neighbour Tanimoto similarity to the training set:

| Similarity | Compounds | Accuracy |
| ---: | ---: | ---: |
| < 0.55 | 11 | 81.8% |
| 0.55 – 0.70 | 12 | 58.3% |
| ≥ 0.70 | 43 | 97.7% |

The median held-out compound sits at **0.759** similarity to a compound the
model already trained on. The scaffold-grouped split guarantees the *scaffold*
is new; it does not make the *chemistry* new.

Honest caveat: with 66 compounds these band differences do not clear a
Bonferroni-corrected significance threshold, and the middle band rests on 12
compounds. Read it as consistent with interpolation, not as a demonstrated law.

Evidence: [l858r-distance-analysis.md](../research/l858r-distance-analysis.md),
`src/egfrank/analyze_distance.py`.

**What this does to the scenario.** The candidates worth a testing slot are
often the unfamiliar ones — a compound resembling nothing already published is
where a lab might learn something new. Those are precisely the compounds this
model is least reliable about. Its confidence is highest where its answer is
least needed, which inverts the ranking's usefulness for exploratory choices.

---

## 4. The labels are thin, and the record only remembers successes

**Imbalance.** 1,396 of 1,600 labelled compounds are active. The literature
records what worked; inhibitors that failed were largely never published. The
model's idea of "inactive" is built from a small, unrepresentative residue —
204 compounds overall, 41 in the general test set, 10 in the L858R one.

**Depth.** 65 of the 66 L858R compounds carry evidence grade C, meaning their
activity label rests on a **single** eligible measurement from a single paper.
One carries grade A. The ground truth is, for almost every compound, one number.

**Yield.** 26,600 ChEMBL measurements covering 14,776 compounds reduced to
1,600 usable labelled compounds after assay review and a consistency rule —
active only if *all* eligible IC50 values fall at or below 1,000 nM, with
compounds whose measurements straddle the cutoff set aside.

Evidence: [l858r-dataset-validation.md](../research/l858r-dataset-validation.md),
`src/egfrank/review_mutant_assays.py`,
[PROJECT_HISTORY.md](../../PROJECT_HISTORY.md).

**What this does to the scenario.** This is the deepest of the four, because
the other three follow from it. A model cannot learn where the boundary is from
one side of it, and no architecture change manufactures the negative results
that were never written down. A lab deciding between twelve candidates is
asking a question the published record was never assembled to answer.

---

## What the four add up to

The model is a real instrument and it does real work: 29 inactives identified
is 29 testing slots a lab might not waste. What it does not do is rank. It
sorts candidates into a few large groups, is confident mainly about the
familiar ones, and draws its idea of failure from a record that barely contains
any.

So the twelve slots cannot be filled by a score. They get filled by whatever
fills the gap the score leaves — chemical diversity, cost, what the lab could
learn, or, in the world [the-twelve-slots.md](the-twelve-slots.md) describes,
by commercial expectation. The measured bottleneck is not the model's accuracy.
It is that a ranking precise enough to allocate resources does not exist, while
the demand to allocate them does.
