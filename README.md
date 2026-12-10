# EGFRank

**A model flags 200 drug candidates for lung cancer. A lab can test twelve. This project asks whether the model can choose which twelve — it cannot.**

That is the scenario the whole project answers. A screening system flags 200 promising compounds overnight, the lab can afford to test **twelve**, and someone has to choose those twelve. EGFRank asks what a prediction tool can honestly contribute to that choice, and how much trust it has earned.

It learns from published EGFR measurements in ChEMBL, then tests the trained model against the baselines it has to beat: predicting the majority class, and copying the activity label of the nearest training compound. Non-small cell lung cancer (NSCLC) motivates the choice of target. The benchmark evaluates laboratory activity. Predicting patient response would require clinical data.

**The headline accuracy is not the result.** Five measured limits are, and each has a script behind it:

- **A lookup does the same job.** A nearest-neighbour label copy reproduces the model's accuracy to within two compounds out of 320.
- **There is no top twelve.** More than half the test set receives an identical score, so most of the ranking is produced by the sort tie-breaker rather than by the model.
- **The split rule moves the result more than the chemistry does.** Dividing the data at random instead of by scaffold overstates inactive recall by 21.7 percentage points.
- **The activity cutoff decides whether the model is worth having.** At the 1,000 nM line this project uses, it beats a constant guess by 1.3 percentage points; loosen the line past 2,500 nM and guessing wins.
- **And the split-rule finding does not generalise.** Repeating that experiment on a second kinase, ABL1, reproduces none of the 21.7-point gap, which places the result in a test set of about ten inactive compounds rather than in the split rule.

The first two were measured for the benchmark and are documented in [Measured limits](#measured-limits). The last three were measured to test assumptions the project had inherited rather than established, including one of its own — see [Inherited assumptions, tested](#inherited-assumptions-tested).

## Demo

Download or open [`demo/EGFRank-Demo.html`](demo/EGFRank-Demo.html) in a browser. It needs no installation. See the [demo instructions](demo/README.md).

This is a frozen snapshot of the earlier **general-EGFR** prototype, kept for the record. It reports the 320-compound general benchmark, not the verified L858R one, and its interface predates the current app and no longer resembles it. For the current work, run the React app described in [Explore the data](#explore-the-data).

## Dataset and model

The [project history](PROJECT_HISTORY.md) documents how 26,600 ChEMBL records yielded 1,600 compounds with consistent activity labels. A compound qualified as active when all its eligible IC50 measurements were at or below 1,000 nM. Of the labeled compounds, 1,396 were active and 204 inactive.

RDKit represents each structure as a 2,048-bit Morgan fingerprint with radius 2 and chirality enabled. A 100-tree Random Forest learns from 1,280 compounds. The remaining 320 form the test set. The split keeps each chemical scaffold (the core molecular framework) entirely on one side so the benchmark tests compounds with scaffolds absent from training.

## First benchmark

| Method | Correct predictions | Accuracy | ROC-AUC | Average precision (active class) |
| --- | ---: | ---: | ---: | ---: |
| Always predict active | 279 / 320 | 87.2% | 0.500 | 0.872 |
| Copy the nearest training compound's label | 304 / 320 | 95.0% | — | — |
| Random Forest | 306 / 320 | 95.6% | 0.929 | 0.981 |

The third row is the result the model has to beat, and it beats it by two
compounds. Copying the activity label of the single most structurally similar
training compound — a nearest-neighbour lookup with no model at all — reproduces
almost all of the Random Forest's accuracy. A label copy produces no ranking
score, so it has no ROC-AUC or average precision. The
[distance analysis](docs/research/egfr-general-distance-analysis.md) records this
comparison and the measurements behind it.

| Experimental label | Predicted inactive | Predicted active |
| --- | ---: | ---: |
| Inactive | 29 | 12 |
| Active | 2 | 277 |

The forest identified 29 of 41 inactive compounds while retaining 277 of 279 active compounds. For the active class, precision was 0.96, recall was 0.99, and F1 was 0.98. ROC-AUC and average precision summarize the ordering of the full test set by score.

## Measured limits

[`src/egfrank/analyze_distance.py`](src/egfrank/analyze_distance.py) scores each
held-out compound by its highest Morgan-fingerprint Tanimoto similarity to any
training compound, then compares the model against both baselines. Run it with
`--target general` or `--target L858R`. Three findings follow.

**The model is close to a nearest-neighbour lookup.** On the general model the
1-NN label copy reaches 95.0% against the forest's 95.6%, and 0.8465 balanced
accuracy against 0.8501 — two compounds out of 320. Median nearest-neighbour
similarity in the test set is 0.793, so most held-out compounds have a close
structural relative in training despite the scaffold split. The split separates
scaffolds, not chemical similarity.

**Rank order is mostly not the model's.** The 320 general-model test compounds
take only 54 distinct scores at two decimal places, and the largest single tie
covers 164 of them. Within a tie, position is decided by whatever the sort falls
back on. For L858R, 27 distinct scores across 66 compounds, largest tie 7. Any
"top N" drawn from these rankings inherits that tie-breaker.

**Errors are concentrated in the minority class.** The general model predicts
active for 289 of 320 compounds and L858R for 62 of 66. The gap between
per-class recall is significant in both (p = 3.1e-10 and p = 1.2e-06, Fisher
exact). Whether that gap widens with distance from the training set is *not*
established: an apparent threshold at Tanimoto 0.70 in the 66-compound L858R
test set (p = 0.033 across three tested splits) did not replicate on the general
model's 41 held-out inactive compounds, where the equivalent tests give p =
0.398, 0.694 and 0.730. Treat the L858R threshold as noise.

Reports: [general EGFR](docs/research/egfr-general-distance-analysis.md) ·
[L858R](docs/research/l858r-distance-analysis.md). The general-EGFR model
predates the checksummed selection process, so its report does not verify
provenance.

## Inherited assumptions, tested

Two decisions underneath every number here were taken from other people's
practice rather than established by this project: splitting by scaffold, and
calling a compound active at 1,000 nM. Neither had a figure in this repository
behind it. Both now do, and a third experiment tests what the first of them is
really evidence for. Each script holds everything else fixed — same compounds,
same fingerprints, same forest — and changes one thing.

**A random split overstates the result, and hides it in the headline.**
[`src/egfrank/compare_splits.py`](src/egfrank/compare_splits.py) draws 200
random splits and 200 scaffold-grouped splits of the same 329 L858R compounds.

| Split rule | Accuracy | Inactive recall |
| --- | ---: | ---: |
| Grouped by scaffold and fingerprint | 0.862 | 0.530 |
| Random, stratified by label | 0.899 | 0.747 |

Headline accuracy moves 3.7 points; inactive recall — the measure that decides
whether a testing slot is wasted — moves **21.7 points**. A result reported only
as accuracy conceals almost all of the difference. Output:
[`docs/research/split-comparison.json`](docs/research/split-comparison.json).

**The activity cutoff decides whether the model beats guessing at all.** No
database sets 1,000 nM; ChEMBL stores measurements, not verdicts, and a search
for a source defending the number rather than merely using it found none.
[`src/egfrank/compare_cutoffs.py`](src/egfrank/compare_cutoffs.py) re-derives the
labels at seven cutoffs and re-trains at each, over 100 draws.

| Cutoff | Active | Model | Guessing | Margin |
| ---: | ---: | ---: | ---: | ---: |
| 50 nM | 169 | 0.757 | 0.557 | **+0.200** |
| 100 nM | 203 | 0.766 | 0.617 | +0.149 |
| 250 nM | 234 | 0.824 | 0.707 | +0.117 |
| 500 nM | 266 | 0.851 | 0.806 | +0.045 |
| **1,000 nM** (shipped) | 281 | 0.865 | 0.852 | **+0.013** |
| 2,500 nM | 296 | 0.852 | 0.902 | **−0.050** |
| 5,000 nM | 308 | 0.900 | 0.936 | −0.036 |

The margin over guessing is the only thing the model contributes, and at the
shipped cutoff it is 1.3 percentage points. At 50 nM it is fifteen times that.
Above 2,500 nM it is negative. Two qualifications: loosening the cutoff leaves
very few inactive compounds — 21 at 5,000 nM, five at 10,000 nM, which the
script records as skipped — so the negative margins reflect thin data as well as
a harder task; and a stricter cutoff would discard compounds that are genuinely
useful inhibitors at micromolar concentrations. The narrow conclusion holds
regardless: the headline margin is a consequence of an undefended convention.
Output:
[`docs/research/cutoff-sensitivity.json`](docs/research/cutoff-sensitivity.json).

The script refuses to run unless re-deriving labels at 1,000 nM reproduces the
shipped 281/48 split, so the rule it tests is the rule the pipeline used.

**The split-rule result does not survive a second target.**
[`src/egfrank/second_target.py`](src/egfrank/second_target.py) runs the first
experiment again on ABL1 (CHEMBL1862), a kinase outside the EGFR family. It
applies this project's eligibility rules and cutoff, then calls the draw and
summary functions from `compare_splits.py` rather than copying them, so the two
runs cannot drift apart. ABL1 yields 2,087 compounds: 1,608 active, 479
inactive, in 891 connected groups.

| How much a random split overstates | EGFR L858R | ABL1 |
| --- | ---: | ---: |
| Inactive recall | **+21.7 pts** | **−0.4 pts** |
| Balanced accuracy | +11.3 | +1.2 |
| Accuracy | +3.7 | +1.8 |

None of the headline gap reappears. The likeliest reason is not chemistry but
how large the minority class is: a grouped L858R test set holds about **10**
inactive compounds, so one error moves inactive recall by roughly ten points,
while the ABL1 test sets hold about **95**. The 21.7-point figure is therefore
better read as what a split rule does to a measurement resting on ten compounds
than as a general property of random splits — a narrower claim than this README
made before the experiment was run.

Two limits on that. ABL1 did not receive the hand assay review the L858R dataset
did, so the two are comparable in procedure and not in curation. And two targets
is not a survey. Output:
[`docs/research/second-target-split-comparison.json`](docs/research/second-target-split-comparison.json).

## The twelve slots

Twelve is not a pessimistic guess. A survey of published virtual-screening
studies found 75% of them tested fewer than 20 compounds and nearly half fewer
than ten, while a 318-target industrial study tested 440 compounds per target
internally against 85 per academic project. Twelve sits inside published
practice, and the tie argument applies hardest to the smallest lab — the one
with the least room to waste a slot. Both sources are cited on the site's
Background page.

Two longer documents work through what follows:

- [**Four measured reasons the ranking cannot choose the twelve**](docs/worldbuilding/bottlenecks.md)
  — each traced to the script that measures it. There is no top twelve, only a
  164-way tie at the highest score. The margin over guessing is small and sits
  entirely in recognising inactives. Accuracy depends on how familiar the
  chemistry is. And the labels are thin and one-sided, because the published
  record remembers successes.
- [**The twelve slots**](docs/worldbuilding/the-twelve-slots.md) — the
  near-future scenario: when the score cannot choose, something else does, and
  in a world allocating research this way that something is often commercial
  expectation. Covers the two central questions — whether AI-driven discovery
  makes healthcare more accessible, and whether profitability should influence
  which diseases get funded. Explicitly speculative.

Both follow one rule, stated in the
[worldbuilding README](docs/worldbuilding/README.md): every claim is either
traced to a measurement in this repository or marked speculative in the text.
The rule exists because the project's own finding is about overclaiming — a
worldbuilding document that extrapolated from the headline 95.6% would
reproduce exactly the error the benchmark was built to detect.

Plain-text diagrams of the pipeline and the interface are in
[`docs/sketches`](docs/sketches/).

## Run the benchmark in PowerShell

Run these commands from the repository root. Every script runs as a module,
`-m src.egfrank.<name>`, not as a file path: the modules import each other
with relative imports, which Python only resolves when the file is loaded as
part of its package. Running one by path raises `ImportError: attempted
relative import with no known parent package`. Running with `-m` also needs
the repository root as the working directory, because that is what puts
`src` on the import path.

For a new environment:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install pandas numpy rdkit scikit-learn joblib
```

Starting with the labeled dataset at `data/processed/egfr_training.csv`, run:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.fingerprints
.\.venv\Scripts\python.exe -m src.egfrank.split_data
.\.venv\Scripts\python.exe -m src.egfrank.train
.\.venv\Scripts\python.exe -m src.egfrank.evaluate
```

Training saves `models/egfr_random_forest.joblib`. If the saved model, fingerprints and split are already present, run just the evaluation command to print both classification reports and confusion matrices.

To rebuild the labels, run `-m src.egfrank.review_assays` with the project Python interpreter. It expects the original local CSV at `data/raw/egfr_ic50_20261113T184940536954Z/egfr_ic50.csv`. The [snapshot manifest](data/raw/egfr_ic50_20261113T184940536954Z/manifest.json) records its checksum. The [downloader](src/egfrank/fetch_data.py) creates a new dated snapshot on each run. To analyze a new snapshot, update the review script’s `SNAPSHOT` path first. A newer ChEMBL release can yield different counts and scores.

## Explore the data

The React app has an overview on `/`, reached from the wordmark, and five pages
in the navigation, grouped by what each one is answerable for. The masthead
carries the same one-sentence premise on all six.

**Not measured here.** `/background` is the biology and the literature: what
EGFR does, how it breaks in NSCLC, what L858R changes structurally, and why the
drugs that work against it stop working after a median 17.2 months. Then what
computational drug discovery has actually delivered, the argument for this
target, and the four inherited choices — each external claim numbered and linked
to a source listed in full at the foot, with a line saying what that source
covers. `/futures` is the near-future scenario: when the score cannot
choose, something else does, and in a world allocating research this way that
something is often commercial expectation. It covers the two central questions,
about access and about profitability. It is a separate page so that nothing on
it has to be marked speculative sentence by sentence — the route says it once.
The longer versions live in [`docs/worldbuilding`](docs/worldbuilding/), which
predates the page and uses the older naming.

**The study.** `/` is the overview and the argument in three sections: what the
model adds against the baseline it has to beat, why there is no top twelve, and
what that asks of a ranking tool. `/findings` and `/method` read as a short
working paper, with a reading measure, numbered sections and three figures.
Figure 1 puts the random forest on the same axis as the two baselines, Figure 2
breaks accuracy down by distance from the training set, and Figure 3 shows how
few distinct scores the model produces. `/method` traces the work from the
26,600-record ChEMBL snapshot through assay review, dataset validation,
scaffold-grouped splitting, training and evaluation, and labels the result a
retrospective benchmark so it is not mistaken for a prospective candidate
library.

**The workspace.** `/data` is an application rather than something to read: all
66 held-out L858R compounds in one sortable table, filterable by predicted
outcome, measured outcome, model–lookup agreement, distance band and evidence
grade. Every row states in one sentence why that compound did or did not make
the twelve — and for the seven tied at the cut, whether it is in or out on its
ChEMBL identifier alone. Opening a row gives the structure depiction, the
evidence in plain words, the nearest training analogue, the three ChEMBL links
and the SMILES. The compound map is a flat scatter: model score against
similarity to the nearest training compound, both measured, with the twelve-slot
cut drawn as one line and tied compounds joined along it. Clicking a dot opens
that compound's row. The current filter selection exports as a CSV.

Every number stated in the prose is derived from the export at render time, and
[`frontend/src/analysis.test.ts`](frontend/src/analysis.test.ts) pins those
derivations against the real data, so a retrain that changes the result fails
the test rather than silently re-rendering the argument around new numbers. Run
it with `npm.cmd test` from `frontend`.

The frontispiece is the MIT-licensed ASCII Magic reaction-diffusion field,
vendored into `frontend/public/vendor/ascii-magic` so the page makes no
third-party request. That piece is used because it contains no text at all, so
no setting can make stray words appear in it, and because a continuous field
cannot be cropped wrongly — the labelled diagram it replaced had a top half, a
bottom half and captions, which a 108-pixel window cut into nonsense. The fonts are self-hosted for the same reason. From the
repository root:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open the local URL printed by Vite. To refresh the pilot from `data/raw/egfr_sample.csv`, run `-m src.egfrank.preprocess` with the project Python interpreter from the repository root. It screens measurements and calculates `pIC50 = 9 - log10(IC50 in nM)`.

[`src/egfrank/export_map.py`](src/egfrank/export_map.py) writes frontend-ready held-out compounds, model scores, experimental evidence, molecular structure SVGs, map coordinates, and nearest training analogues. Regenerate the L858R export after retraining with `python -m src.egfrank.export_map --target L858R`. The earlier general-EGFR export remains available with the default target.

The next milestone is a variant-specific model. The first fixed target is **single-mutant EGFR L858R biochemical inhibition**, using exact IC50 measurements and the existing 1,000 nM activity cutoff. L858R/T790M and every other mutation combination remain separate prediction targets. The [target specification](docs/research/l858r-target-spec.md) defines the endpoint, eligibility rules, exclusions, labeling rule, and modeling gate. [`src/egfrank/review_mutant_assays.py`](src/egfrank/review_mutant_assays.py) is the current automated screen; its L858R assay decisions must be audited before model training.

Run the provisional L858R-only screen from the repository root:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.review_mutant_assays --variant L858R
```

The command writes the generated assay audit to `docs/research/l858r-assay-review.csv` and target-specific training, conflict, exclusion, and summary files under `data/processed`. Reviewed decisions and notes live in `docs/research/l858r-assay-decisions.csv`, so they remain separate from the regenerated audit. All 47 current candidate assays are reviewed and included. Run the command with `--require-reviewed` to verify that no candidate introduced by a future data or parser change remains pending.

Generate the L858R fingerprints and run the pre-benchmark dataset validation with:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.fingerprints --target L858R
.\.venv\Scripts\python.exe -m src.egfrank.validate_l858r_dataset
```

The [validation report](docs/research/l858r-dataset-validation.md) records identity, label, provenance, chemical-scaffold, and fingerprint checks. The dataset passes those checks and is ready for a leakage-safe split. The split must keep both each Murcko scaffold and each identical-fingerprint group entirely on one side; several distinct structures produce the same hashed fingerprint.

Create and validate the frozen L858R benchmark split with:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.split_data --target L858R
```

The [split validation report](docs/research/l858r-split-validation.md) records a 263-compound training partition and a 66-compound held-out test partition. No compound ID, canonical structure, Murcko scaffold, identical-fingerprint group, or connected split group crosses the boundary. The held-out set must not be used for model selection.
## L858R training, benchmark, and predictions

The L858R backend now includes grouped model selection, a saved model, held-out evaluation, and ranked CSV exports. Three training-only grouped folds selected a class-balanced 100-tree Random Forest by mean active-class average precision (0.9708 versus 0.9591 for the standard forest).

On the 66-compound frozen test set, the model correctly classified 58 compounds (87.9%) against the always-active baseline's 56 (84.8%) — a margin of two compounds. It identified 55 of 56 active and three of ten inactive compounds. ROC-AUC was 0.7830 and average precision was 0.9453. Here the nearest-neighbour lookup scores 83.3%, below the always-active baseline, so on this target the forest does beat a label copy; with ten held-out inactive compounds, one error moves inactive recall by ten percentage points. The [benchmark report](docs/research/l858r-benchmark.md) documents the limitations of this small test set, and the [distance analysis](docs/research/l858r-distance-analysis.md) adds the baseline comparison and score-resolution measurements.

The twelve-compound benchmark shortlist includes eleven experimentally active compounds using ChEMBL ID to order tied scores. Seven compounds tie at the selection boundary, giving a possible eleven to twelve active compounds depending on tie selection. [Tie analysis](docs/research/l858r-shortlist.json)

Run from the repository root after generating the validated L858R dataset and frozen split:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.train --target L858R
.\.venv\Scripts\python.exe -m src.egfrank.evaluate --target L858R
.\.venv\Scripts\python.exe -m src.egfrank.rank_l858r
```

Training saves models/egfr_L858R_random_forest.joblib and records input and model checksums in docs/research/l858r-training-validation.json. Evaluation verifies these checksums. Predictions and the ranked test list are saved as egfr_L858R_test_predictions.csv and egfr_L858R_ranked_test.csv under data/processed.

To score a supplied CSV with molecule_chembl_id and canonical_smiles columns:

```powershell
.\.venv\Scripts\python.exe -m src.egfrank.predict_l858r --input candidates.csv --output predictions.csv
```

Use the saved training model to reproduce the benchmark. A prospective candidate library needs its own overlap review against the training and test compounds. Prediction scores represent the model's activity estimate and have not been calibrated as clinical probabilities.

Run the backend regression checks with:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests
```

## References

Every external claim on the site's `/background` page is numbered and linked to
one of these nine sources. Nothing else in this repository rests on outside
literature: all other figures are measured here and pinned by tests.

| # | Source | What it covers |
| ---: | --- | --- |
| 1 | Melosky B, et al. Worldwide prevalence of EGFR mutations in NSCLC: a meta-analysis. *Mol Diagn Ther* 2022;26(1):7–18. [PMC8766385](https://pmc.ncbi.nlm.nih.gov/articles/PMC8766385) | EGFR mutation prevalence in NSCLC by world region |
| 2 | Harrison PT, Vyse S, Huang PH. Rare EGFR mutations in NSCLC. *Semin Cancer Biol* 2020;61:167–179. [PMC7083237](https://pmc.ncbi.nlm.nih.gov/articles/PMC7083237) | Structure, inhibitor generations and resistance — the most load-bearing source on the page |
| 3 | Ayatollahi H, et al. Frequency of the L858R mutation in exon 21 of EGFR. *Iran J Pathol* 2025;21(1):3–10. [PMC12911665](https://pmc.ncbi.nlm.nih.gov/articles/PMC12911665) | A single-centre counterweight to the meta-analytic figures |
| 4 | Stokes JM, et al. A deep learning approach to antibiotic discovery. *Cell* 2020. [MIT News](https://news.mit.edu/2020/artificial-intelligence-identifies-new-antibiotic-0220) · [Broad](https://www.broadinstitute.org/news/artificial-intelligence-yields-new-antibiotic) | **Cited from the press releases, not the paper — the article returned 403** |
| 5 | Wilczok D, Zhavoronkov A. Progress, pitfalls, and impact of AI-driven clinical trials. *Clin Pharmacol Ther* 2024;117(4):887–890. [PMC11924158](https://pmc.ncbi.nlm.nih.gov/articles/PMC11924158/) | What AI drug discovery has so far produced in the clinic |
| 6 | Guo Q, Hernandez-Hernandez S, Ballester PJ. Scaffold splits overestimate virtual screening performance. [arXiv:2406.00873](https://arxiv.org/abs/2406.00873) | **Unreviewed preprint.** Cited partly because it argues this project's own figures are optimistic |
| 7 | Jiang D, et al. Could graph neural networks learn better molecular representation for drug discovery? *J Cheminform* 2021;13:12. [PMC7888189](https://pmc.ncbi.nlm.nih.gov/articles/PMC7888189) | Descriptor-based against graph-based models, and dataset sizes |
| 8 | Zhu T, et al. Hit identification and optimization in virtual screening. *J Med Chem* 2013;56(17):6560–6572. [PMC3772997](https://pmc.ncbi.nlm.nih.gov/articles/PMC3772997) | How few compounds published campaigns tested — **this is what justifies the twelve-slot premise** |
| 9 | The Atomwise AIMS Program. AI is a viable alternative to high throughput screening: a 318-target study. *Sci Rep* 2024;14:7526. [PMC10987645](https://pmc.ncbi.nlm.nih.gov/articles/PMC10987645) | Compounds physically tested per target. Company-run; carries a published correction |

**Reference definitions**, linked from `/method`:
[NCI definition of EGFR](https://www.cancer.gov/publications/dictionaries/cancer-terms/def/egfr) ·
[UniProt P00533, human EGFR](https://www.uniprot.org/uniprotkb/P00533/entry) ·
[FDA approval of osimertinib for EGFR-mutated NSCLC](https://www.fda.gov/drugs/cancer-approvals/fda-approves-osimertinib-chemotherapy-egfr-mutated-non-small-cell-lung-cancer)

**Data.** [ChEMBL CHEMBL203, human EGFR](https://www.ebi.ac.uk/chembl/explore/target/CHEMBL203)
is the target behind every compound here; ABL1 is `CHEMBL1862`, fetched by
[`second_target.py`](src/egfrank/second_target.py). See the
[ChEMBL API documentation](https://www.ebi.ac.uk/chembl/api/data/docs),
[what ChEMBL is](https://www.ebi.ac.uk/training/online/courses/chembl-quick-tour/what-is-chembl/)
and [how it curates data](https://www.ebi.ac.uk/training/online/courses/chembl-quick-tour/what-is-chembl/how-is-chembl-data-curated/).

**Tools.**
[scikit-learn `RandomForestClassifier`](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.RandomForestClassifier.html) ·
[RDKit](https://www.rdkit.org/docs/GettingStartedInPython.html) ·
[pandas](https://pandas.pydata.org/docs/) ·
[NumPy](https://numpy.org/doc/stable/) ·
[React](https://react.dev/learn) ·
[TypeScript](https://www.typescriptlang.org/docs/) ·
[Vite](https://vite.dev/guide/)

### Sources looked for and not used

Recorded because an absent source shaped the work as much as a present one.

- **AI clinical success rates.** The widely repeated "80–90% Phase I" figure traces to a review that was paywalled by all three routes tried, so no version of it appears anywhere on the site.
- **A cost per assay.** The fee schedule consulted timed out twice, so the twelve-slot premise is argued from how many compounds published studies tested (source 8), not from what a test costs.
- **A defence of the 1,000 nM activity cutoff.** The search returned many projects using a micromolar cutoff and none arguing for one. That absence is why [`compare_cutoffs.py`](src/egfrank/compare_cutoffs.py) exists: the convention was tested here instead of cited.
