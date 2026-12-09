/* The pages state measured numbers in prose. Those numbers are derived from the
   export at render time, which protects against the copy going stale but not
   against the derivation being wrong — and a wrong headline here would read as
   a finding. So this runs the real derivations over the real export and pins
   every number the pages assert.

   These are not regenerated expectations: they are the values confirmed against
   src/egfrank/evaluate.py and src/egfrank/analyze_distance.py. If a retrain or a
   newer ChEMBL snapshot changes them, this test is supposed to fail, so that the
   prose is reread rather than silently re-rendered around new data.

   Three sources, because the pages quote three: the L858R export the app
   loads, the general-EGFR export the overview cites, and the pipeline
   manifests under data/ that hold the counts no export carries. */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTIVE_THRESHOLD, BANDS, buildCsv, csvCell, enrich, labelFromScore, median,
  percent, scoredOutcome, SLOTS, standingOf, summarise, twelveSlotCut,
} from "./analysis";
import type { Candidate } from "./types";

const candidates: Candidate[] = JSON.parse(
  readFileSync(fileURLToPath(new URL("../public/data/l858r_candidates.json", import.meta.url)), "utf8"),
);
const rows = enrich(candidates);
const summary = summarise(rows);

describe("the L858R export", () => {
  it("holds the 66 held-out compounds the findings describe", () => {
    expect(candidates).toHaveLength(66);
  });

  it("gives every compound at least one training analogue", () => {
    for (const candidate of candidates) {
      expect(candidate.trainingAnalogues.length).toBeGreaterThan(0);
    }
  });

  it("writes analogues in descending similarity order, which enrich relies on", () => {
    // enrich() takes trainingAnalogues[0] as the nearest neighbour. If
    // export_map.py ever stopped sorting, the lookup baseline would be wrong
    // in a way nothing else would catch.
    for (const candidate of candidates) {
      const similarities = candidate.trainingAnalogues.map(item => item.similarity);
      expect(similarities).toEqual([...similarities].sort((a, b) => b - a));
    }
  });
});

describe("enrich", () => {
  it("ranks by descending score, breaking ties by ID for a stable order", () => {
    expect(rows.map(row => row.rank)).toEqual(rows.map((_, index) => index + 1));
    for (let index = 1; index < rows.length; index += 1) {
      const previous = rows[index - 1], current = rows[index];
      expect(previous.score).toBeGreaterThanOrEqual(current.score);
      if (previous.score === current.score) {
        expect(previous.id.localeCompare(current.id)).toBeLessThan(0);
      }
    }
  });

  it("counts a tie as every compound sharing a two-decimal score", () => {
    for (const row of rows) {
      const sharing = rows.filter(other => other.score.toFixed(2) === row.score.toFixed(2));
      expect(row.tieCount).toBe(sharing.length);
    }
  });

  /* The compound map resolves each `neighbors` entry through exportIndex. If
     that ever drifted from the file's own order the graph would still draw,
     just wired to the wrong compounds — a wrong picture with no error. */
  it("keeps exportIndex pointing at the compound the export has there", () => {
    expect(rows).toHaveLength(candidates.length);
    for (const row of rows) {
      expect(candidates[row.exportIndex].id).toBe(row.id);
    }
    expect(new Set(rows.map(row => row.exportIndex)).size).toBe(rows.length);
  });

  it("resolves every neighbour index to a different compound in the set", () => {
    const byExportIndex = new Map(rows.map(row => [row.exportIndex, row]));
    for (const row of rows) {
      expect(row.neighbors).toHaveLength(4);
      expect(row.neighborSimilarities).toHaveLength(4);
      for (const index of row.neighbors) {
        const other = byExportIndex.get(index);
        expect(other).toBeDefined();
        expect(other?.id).not.toBe(row.id);
      }
      // export_map.py sorts neighbours by ascending distance.
      expect([...row.neighborSimilarities])
        .toEqual([...row.neighborSimilarities].sort((a, b) => b - a));
    }
  });

  it("scales the layout coordinates without distorting their shape", () => {
    const xs = rows.map(row => row.x), ys = rows.map(row => row.y);
    for (const value of [...xs, ...ys]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    /* One divisor for both axes: the longer fills 0..1 and the shorter keeps
       its true proportion, centred. Normalising each axis to 0..1 separately
       made both spans 1, which inflated the short axis by 2.17x — the layout
       misreporting its own shape on top of already not being a measurement. */
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    // Six places, not more: t-SNE returns float32, so the centring is only
    // exact to about 3e-8. That is nine orders of magnitude below anything
    // that would show as distortion.
    expect(Math.max(spanX, spanY)).toBeCloseTo(1, 6);
    expect(Math.min(spanX, spanY)).toBeLessThan(0.99);
    const short = spanX < spanY ? xs : ys;
    expect(Math.min(...short) + Math.max(...short)).toBeCloseTo(1, 6);
  });
});

/* The map draws a plane at the twelve-slot line and the caption states these
   numbers, so they are pinned like every other number the pages assert. The
   second test is the one that matters: it is the figure's whole claim. */
describe("the twelve-slot cut drawn on the compound map", () => {
  const cut = twelveSlotCut(rows)!;

  it("falls at score 0.98, with 8 compounds above it and 7 tied on it", () => {
    expect(SLOTS).toBe(12);
    expect(cut.key).toBe("0.98");
    expect(cut.above).toBe(8);
    expect(cut.tied).toBe(7);
    expect(cut.slots).toBe(4);
  });

  it("cuts through a tie rather than between two scores", () => {
    // Fewer compounds clear the line than there are slots, and more reach it
    // than there are slots left — so the last places are settled by the sort
    // tie-break, which is the ChEMBL identifier.
    expect(cut.above).toBeLessThan(SLOTS);
    expect(cut.above + cut.tied).toBeGreaterThan(SLOTS);
  });

  it("returns nothing when there are fewer compounds than slots", () => {
    expect(twelveSlotCut(rows.slice(0, SLOTS - 1))).toBeNull();
  });
});

/* The register tells every compound why it was or was not chosen. That text
   is an assertion about the data like any other, so the partition it rests on
   is pinned here: every compound gets exactly one standing, and the three
   groups add up to the whole set. */
describe("why each compound was or was not chosen", () => {
  const cut = twelveSlotCut(rows)!;
  const standings = rows.map(row => standingOf(row, cut)!);
  const of = (kind: string) => standings.filter(item => item.kind === kind);

  it("splits 66 compounds into 8 clear, 7 tied at the cut and 51 out", () => {
    expect(of("clear")).toHaveLength(8);
    expect(of("tied")).toHaveLength(7);
    expect(of("out")).toHaveLength(51);
    expect(standings).toHaveLength(rows.length);
  });

  it("agrees with rank: the clear ones are exactly the top 8", () => {
    for (const row of rows) {
      const kind = standingOf(row, cut)!.kind;
      if (row.rank <= cut.above) expect(kind).toBe("clear");
      if (kind === "clear") expect(row.rank).toBeLessThanOrEqual(cut.above);
    }
  });

  /* The point of the whole page: more compounds reach the cut than there are
     places left on it, so some of the twelve are chosen by accession number.
     If a future model ever separated a clean top twelve this fails, and the
     prose that calls the choice arbitrary has to be reread. */
  it("leaves the last places to be settled by the ChEMBL identifier", () => {
    expect(of("tied").length).toBeGreaterThan(cut.slots);
    for (const standing of of("tied")) {
      expect(standing.sentence).toMatch(/sorts (early|late)/);
    }
  });

  /* A compound at the cut can be in or out, and rank is what already decides
     it. Reporting every tied compound the same way would have said "chosen
     only if it sorts first" to a compound that had already been chosen. */
  it("tells a tied compound that is in from one that is out", () => {
    const tied = rows.filter(row => row.score === cut.score);
    const seated = tied.filter(row => row.rank <= SLOTS);
    expect(seated.length).toBe(cut.slots);
    expect(tied.length - seated.length).toBe(cut.tied - cut.slots);
    for (const row of tied) {
      const standing = standingOf(row, cut)!;
      const wording = row.rank <= SLOTS ? "In only because" : "Out only because";
      expect(standing.sentence.startsWith(wording)).toBe(true);
    }
  });

  /* The explanation is meant to be one short sentence, because it is read
     inside a table row. Nothing enforces that but this. */
  it("says it in one sentence of under twenty-five words", () => {
    for (const standing of standings) {
      expect(standing.sentence.split(" ").length).toBeLessThan(25);
      // A full stop at a word boundary, so the decimals in "0.98" do not count.
      expect(standing.sentence.match(/\.(\s|$)/g) ?? []).toHaveLength(1);
      if (standing.cost) {
        expect(standing.cost.split(" ").length).toBeLessThan(7);
      }
    }
  });

  it("names the cost only where the measurement disputes the choice", () => {
    for (const row of rows) {
      const standing = standingOf(row, cut)!;
      const inside = row.rank <= SLOTS;
      // A slot spent on a compound measured inactive is a slot wasted; an
      // active compound left off the shortlist is the other way round.
      const disputed = inside ? row.label === "inactive" : row.label === "active";
      expect(standing.cost !== null).toBe(disputed);
    }
  });

  it("quotes the compound's own score and identifier, not another's", () => {
    for (const row of rows) {
      const standing = standingOf(row, cut)!;
      if (standing.kind === "tied") expect(standing.sentence).toContain(row.id);
      else expect(standing.sentence).toContain(row.score.toFixed(2));
    }
  });
});

describe("the three baselines", () => {
  it("scores the random forest at 58 of 66", () => {
    expect(summary.model).toBe(58);
    expect(summary.total).toBe(66);
    expect(summary.errors).toBe(8);
  });

  it("scores predicting active for everything at 56", () => {
    expect(summary.majority).toBe(56);
    expect(summary.majority).toBe(summary.activeTotal);
  });

  it("scores copying the nearest training label at 55", () => {
    expect(summary.lookup).toBe(55);
  });

  it("keeps the forest's margin over the majority baseline at 2 compounds", () => {
    // The whole argument of the findings page rests on this being small.
    expect(summary.model - summary.majority).toBe(2);
  });
});

describe("the confusion matrix", () => {
  it("misses one active and calls seven inactives active", () => {
    expect(summary.activeRecall).toBe(55);
    expect(summary.activeTotal).toBe(56);
    expect(summary.inactiveRecall).toBe(3);
    expect(summary.inactiveTotal).toBe(10);
    expect(summary.falseActive).toBe(7);
    expect(summary.falseInactive).toBe(1);
  });

  it("accounts for every compound", () => {
    expect(summary.activeTotal + summary.inactiveTotal).toBe(summary.total);
    expect(summary.falseActive + summary.falseInactive).toBe(summary.errors);
  });
});

describe("score resolution", () => {
  it("resolves 66 compounds into 27 distinct scores, the largest tie 7 deep", () => {
    expect(summary.distinctScores).toBe(27);
    expect(summary.largestTie).toBe(7);
    expect(summary.tied).toBe(54);
  });
});

describe("distance to the training set", () => {
  it("puts the median nearest-neighbour similarity at 0.759", () => {
    expect(summary.medianNearest).toBeCloseTo(0.759, 3);
  });

  it("agrees with the bands analyze_distance.py reports", () => {
    const count = (key: string) =>
      rows.filter(row => BANDS.find(band => band.key === key)!.test(row.nearest.similarity)).length;
    expect(count("far")).toBe(11);
    expect(count("mid")).toBe(12);
    expect(count("near")).toBe(43);
    expect(count("far") + count("mid") + count("near")).toBe(summary.total);
  });

  it("leaves the model and the lookup baseline disagreeing on 5 compounds", () => {
    expect(summary.disagreements).toBe(5);
  });
});

/* The score threshold the general-EGFR derivation depends on. Checked against
   the one export that carries both a score and the model's own predicted
   label, so the rule is confirmed on real data rather than assumed. */
describe("recovering a predicted label from a score", () => {
  it("matches predictedLabel on every compound the L858R export carries", () => {
    expect(ACTIVE_THRESHOLD).toBe(0.5);
    for (const row of rows) {
      expect(labelFromScore(row.score)).toBe(row.predictedLabel);
    }
  });

  it("reproduces the L858R confusion matrix summarise reports", () => {
    const derived = scoredOutcome(rows);
    expect(derived.correct).toBe(summary.model);
    expect(derived.inactiveRecall).toBe(summary.inactiveRecall);
    expect(derived.falseActive).toBe(summary.falseActive);
    expect(derived.falseInactive).toBe(summary.falseInactive);
  });
});

/* The overview states the general-EGFR benchmark's figures as literals, because
   that export is not the one the app loads. Pinning them here is what keeps
   them from drifting out of agreement with the data they describe — the
   164-way tie in particular, since the whole argument about ranking rests on
   it. The export predates predictedLabel, so the confusion matrix is derived
   from the scores through scoredOutcome. */
describe("the general-EGFR export quoted on the overview", () => {
  const general: { id: string; score: number; label: string }[] = JSON.parse(
    readFileSync(fileURLToPath(new URL("../public/data/compound_map.json", import.meta.url)), "utf8"),
  );
  const outcome = scoredOutcome(general);

  it("holds the 320 held-out compounds, 279 active and 41 inactive", () => {
    expect(general).toHaveLength(320);
    expect(general.filter(row => row.label === "active")).toHaveLength(279);
    expect(general.filter(row => row.label === "inactive")).toHaveLength(41);
  });

  it("classifies 306 of 320 correctly — 95.6% against an 87.2% constant guess", () => {
    expect(outcome.correct).toBe(306);
    expect(percent(outcome.correct, outcome.total)).toBe("95.6%");
    // The majority baseline is exactly the active count, as on L858R.
    expect(percent(outcome.activeTotal, outcome.total)).toBe("87.2%");
  });

  it("finds 29 of 41 inactives while keeping 277 of 279 actives", () => {
    // The overview's actual claim about what the model contributes: an
    // inactive correctly flagged is a testing slot not wasted.
    expect(outcome.inactiveRecall).toBe(29);
    expect(outcome.inactiveTotal).toBe(41);
    expect(outcome.activeRecall).toBe(277);
    expect(outcome.activeTotal).toBe(279);
  });

  it("calls 12 inactives active and misses 2 actives", () => {
    expect(outcome.falseActive).toBe(12);
    expect(outcome.falseInactive).toBe(2);
    expect(outcome.falseActive + outcome.falseInactive)
      .toBe(outcome.total - outcome.correct);
  });

  it("gives 164 compounds the same top score of 1.00", () => {
    const top = general.filter(row => Number(row.score.toFixed(2)) === 1);
    expect(top).toHaveLength(164);
  });

  it("resolves 320 compounds into 54 distinct scores, leaving 291 tied", () => {
    const tally = new Map<string, number>();
    for (const row of general) {
      const key = row.score.toFixed(2);
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    expect(tally.size).toBe(54);
    const tied = [...tally.values()].filter(count => count > 1)
      .reduce((sum, count) => sum + count, 0);
    expect(tied).toBe(291);
  });
});

/* The overview's first paragraph and the Method stage table quote the sizes of
   the pipeline's intermediate steps. No frontend export carries them, so they
   are pinned against the pipeline's own manifests and processed files, which
   is where a re-run would change them. Reading up out of frontend/ is
   deliberate: the point is to fail when the data the prose describes moves. */
describe("the pipeline counts the prose quotes", () => {
  const repo = (path: string) =>
    fileURLToPath(new URL(`../../${path}`, import.meta.url));
  const readJson = (path: string) => JSON.parse(readFileSync(repo(path), "utf8"));

  it("sources 26,600 measurements over 14,776 compounds from ChEMBL", () => {
    const manifest = readJson("data/raw/egfr_ic50_20261113T184940536954Z/manifest.json");
    expect(manifest.verified_unique_activity_ids).toBe(26600);
    expect(manifest.reported_total).toBe(manifest.verified_unique_activity_ids);
    expect(manifest.distinct_compounds_with_id).toBe(14776);
  });

  it("labels 1,600 compounds and trains the general model on 1,280", () => {
    const lines = readFileSync(repo("data/processed/egfr_scaffold_split.csv"), "utf8")
      .trimEnd().split("\n");
    // One header row; SMILES hold commas, so rows are counted, not parsed.
    expect(lines.length - 1).toBe(1600);
    // The overview states 1,280 trained, which is the labelled set less the
    // 320 held out. Asserted as the arithmetic so the two cannot drift apart.
    expect(lines.length - 1 - 320).toBe(1280);
  });

  it("validates 329 L858R compounds, 281 active and 48 inactive", () => {
    const l858r = readJson("data/processed/egfr_L858R_summary.json");
    expect(l858r.labeled_compounds).toBe(329);
    expect(l858r.active_compounds).toBe(281);
    expect(l858r.inactive_compounds).toBe(48);
    expect(l858r.active_compounds + l858r.inactive_compounds)
      .toBe(l858r.labeled_compounds);
    // Background's section 01 is built around this number (as CUTOFF_NM in
    // App.tsx), and that whole section's argument depends on it: a re-run that
    // moved the cutoff would leave the page claiming the wrong line was drawn.
    expect(l858r.cutoff_nm).toBe(1000);
  });

  it("trains L858R on 263 compounds, leaving the 66 the app loads", () => {
    const split = readJson("data/processed/egfr_L858R_split_summary.json");
    expect(split.partitions.train.compounds).toBe(263);
    expect(split.partitions.train.compounds + summary.total).toBe(329);
  });
});

describe("median", () => {
  it("averages the middle pair on an even count", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([3, 1, 2])).toBe(2);
  });
});

describe("the CSV export", () => {
  it("quotes only cells that need it, per RFC 4180", () => {
    expect(csvCell("CHEMBL123")).toBe("CHEMBL123");
    expect(csvCell(null)).toBe("");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("writes a BOM, CRLF rows, and one header plus one line per compound", () => {
    const text = buildCsv(rows);
    expect(text.startsWith("﻿")).toBe(true);
    const lines = text.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(rows.length + 1);
    expect(lines[0].split(",")[0]).toBe("rank");
  });

  it("leaves SMILES intact, including the commas spreadsheets would split on", () => {
    const text = buildCsv(rows);
    for (const row of rows) {
      const expected = row.smiles.includes(",") ? `"${row.smiles}"` : row.smiles;
      expect(text).toContain(expected);
    }
  });
});

/* The Background page's section 07 quotes six figures from the split
   comparison, and that comparison is an experiment rather than an export: a
   re-run with a different seed, a different forest or more draws would move
   every one of them. These assertions are the only thing stopping the prose
   from describing a result the repository no longer holds.

   Written as exact values, not tolerances, because the experiment fixes its
   seeds — if a value drifts at all, the page needs rewriting, not rounding. */
describe("the split comparison backs the Background page", () => {
  const report = JSON.parse(readFileSync(
    fileURLToPath(new URL("../../docs/research/split-comparison.json", import.meta.url)),
    "utf8",
  ));

  it("compares the two rules over the same 329 compounds", () => {
    expect(report.compounds).toBe(329);
    expect(report.active).toBe(281);
    expect(report.inactive).toBe(48);
    expect(report.settings.draws).toBe(200);
    expect(report.rules.grouped.draws_used).toBe(200);
    expect(report.rules.random.draws_used).toBe(200);
    // Same data, same features, same model: only the division rule differs.
    expect(report.settings.forest.class_weight).toBe("balanced");
    expect(report.settings.forest.n_estimators).toBe(100);
    expect(report.settings.test_fraction).toBe(0.2);
  });

  it("quotes the two accuracies the page prints to three places", () => {
    expect(report.rules.grouped.accuracy.mean.toFixed(3)).toBe("0.862");
    expect(report.rules.random.accuracy.mean.toFixed(3)).toBe("0.899");
  });

  it("quotes the two inactive-recall figures the page prints", () => {
    expect(report.rules.grouped.inactive_recall.mean.toFixed(3)).toBe("0.530");
    expect(report.rules.random.inactive_recall.mean.toFixed(3)).toBe("0.747");
  });

  it("states the overstatement in percentage points as the page does", () => {
    // "an overstatement of 21.7 percentage points"
    expect((report.overstatement.inactive_recall * 100).toFixed(1)).toBe("21.7");
    // "with balanced accuracy overstated by 11.3"
    expect((report.overstatement.balanced_accuracy * 100).toFixed(1)).toBe("11.3");
  });

  it("keeps the random split the flattering one on every measure", () => {
    // The direction is the claim. If a re-run ever reversed one of these, the
    // page's whole argument for the scaffold split would be wrong, and a
    // sign-only check catches that even if the magnitudes move.
    for (const metric of ["accuracy", "balanced_accuracy", "inactive_recall"]) {
      expect(report.overstatement[metric]).toBeGreaterThan(0);
      expect(report.rules.random[metric].mean)
        .toBeGreaterThan(report.rules.grouped[metric].mean);
    }
  });

  it("keeps the inactive-recall gap the widest of the three", () => {
    // Why the page leads with inactive recall rather than accuracy: headline
    // accuracy hides almost all of the overstatement.
    const { accuracy, balanced_accuracy, inactive_recall } = report.overstatement;
    expect(inactive_recall).toBeGreaterThan(balanced_accuracy);
    expect(balanced_accuracy).toBeGreaterThan(accuracy);
  });
});

/* Background's cutoff table prints 28 numbers straight out of an experiment,
   and the paragraph under it makes the strongest claim on the site: that above
   2,500 nM the model is beaten by guessing. If a re-run moved that sign, the
   page would be asserting the opposite of what the repository holds. */
describe("the cutoff sensitivity backs the Background table", () => {
  const report = JSON.parse(readFileSync(
    fileURLToPath(new URL("../../docs/research/cutoff-sensitivity.json", import.meta.url)),
    "utf8",
  ));
  const at = (cutoff: number) =>
    report.results.find((row: { cutoff_nm: number }) => row.cutoff_nm === cutoff);

  it("re-derives the shipped labels at the shipped cutoff", () => {
    // The script refuses to run if this fails, but asserting it here means a
    // reader of the tests can see that the 1,000 nM row is the real pipeline
    // and not a re-implementation that happens to look similar.
    expect(report.shipped_cutoff_nm).toBe(1000);
    expect(at(1000).active).toBe(281);
    expect(at(1000).inactive).toBe(48);
    expect(at(1000).active + at(1000).inactive).toBe(report.compounds);
  });

  it("prints the seven rows the table shows, to three places", () => {
    const expected = [
      [50, 169, "0.757", "0.557"],
      [100, 203, "0.766", "0.617"],
      [250, 234, "0.824", "0.707"],
      [500, 266, "0.851", "0.806"],
      [1000, 281, "0.865", "0.852"],
      [2500, 296, "0.852", "0.902"],
      [5000, 308, "0.900", "0.936"],
    ] as const;
    for (const [cutoff, active, model, majority] of expected) {
      const row = at(cutoff);
      expect(row.active).toBe(active);
      expect(row.scored.model.mean.toFixed(3)).toBe(model);
      expect(row.scored.majority.mean.toFixed(3)).toBe(majority);
    }
  });

  it("keeps the two benchmarks' constant-guess baselines apart", () => {
    // Background's section 06 used to say that 281 active of 329 is what makes
    // a constant guess score 87.2%. It is not: 87.2% is the broader model's
    // baseline, 279 of 320, and this dataset's is 85.2%. The two numbers are
    // close enough to look interchangeable in prose and are not, so this
    // pins the gap rather than either value alone.
    const broader: { label: string }[] = JSON.parse(
      readFileSync(fileURLToPath(
        new URL("../public/data/compound_map.json", import.meta.url)), "utf8"),
    );
    const broaderBaseline =
      broader.filter(row => row.label === "active").length / broader.length;
    const l858rBaseline = at(1000).scored.majority.mean;

    expect(broaderBaseline.toFixed(3)).toBe("0.872");
    expect(l858rBaseline.toFixed(3)).toBe("0.852");
    expect(l858rBaseline).toBeLessThan(broaderBaseline);
  });

  it("keeps the 10,000 nM line out of the table for having too few inactives", () => {
    // The page says "five at 10,000 nM, which is why that line is in the script
    // but not the table".
    expect(at(10000).inactive).toBe(5);
    expect(at(10000).skipped).toBeTruthy();
    expect(at(10000).scored).toBeUndefined();
  });

  it("holds the shipped margin at the +0.013 the page quotes", () => {
    expect(at(1000).scored.margin.toFixed(3)).toBe("0.013");
    expect(at(50).scored.margin.toFixed(3)).toBe("0.200");
  });

  it("keeps the margin negative above 2,500 nM, as the page claims", () => {
    // The page's sharpest sentence: "Loosen it to 2,500 nM and the margin goes
    // negative: the model is beaten by guessing." A sign flip here would make
    // that false, and no amount of rounding would save it.
    expect(at(2500).scored.margin).toBeLessThan(0);
    expect(at(5000).scored.margin).toBeLessThan(0);
    expect(at(1000).scored.margin).toBeGreaterThan(0);
  });

  it("keeps the margin shrinking as the cutoff loosens, up to 2,500 nM", () => {
    // The shape of the table is the argument: the stricter the line, the more
    // the model adds. Asserted as an ordering so a re-run cannot scramble the
    // table while leaving every individual number plausible.
    //
    // The run stops being monotonic after 2,500 nM: the margin there is -0.050
    // but at 5,000 nM it is -0.036, slightly less bad. That is not a defect in
    // the data, it is thin data — only 21 compounds are inactive at 5,000 nM
    // and 33 at 2,500, so both figures are noisy in a way the stricter rows are
    // not. Asserting monotonicity across all seven would be asserting a
    // precision this experiment does not have.
    const ordered = [50, 100, 250, 500, 1000, 2500];
    for (let i = 1; i < ordered.length; i += 1) {
      expect(at(ordered[i]).scored.margin)
        .toBeLessThan(at(ordered[i - 1]).scored.margin);
    }
    // Past that point the only claim is the sign, which the page does make.
    expect(at(5000).scored.margin).toBeLessThan(0);
    expect(at(5000).inactive).toBe(21);
  });
});

/* The second target. This block exists to keep a negative result from being
   quietly rounded up: the headline 21.7-point overstatement on L858R does not
   appear on ABL1, and the Background page says so. If a re-run ever made the
   two agree, the page's sentence would be wrong and these tests would fail. */
describe("the second target narrows the split-rule claim", () => {
  const report = JSON.parse(readFileSync(fileURLToPath(
    new URL("../../docs/research/second-target-split-comparison.json", import.meta.url)),
    "utf8"));
  const egfr = JSON.parse(readFileSync(fileURLToPath(
    new URL("../../docs/research/split-comparison.json", import.meta.url)), "utf8"));

  it("ran ABL1 through the same procedure as L858R", () => {
    // Not the same curation — the page says so too — but the same settings.
    // If these ever diverge the comparison is between two different things.
    expect(report.target).toBe("ABL1");
    expect(report.target_chembl_id).toBe("CHEMBL1862");
    expect(report.settings.cutoff_nm).toBe(1000);
    expect(report.settings.draws).toBe(egfr.settings.draws);
    expect(report.settings.test_fraction).toBe(egfr.settings.test_fraction);
    expect(report.settings.forest).toEqual(egfr.settings.forest);
  });

  it("holds the 2,087 compounds the page quotes", () => {
    expect(report.compounds).toBe(2087);
    expect(report.active).toBe(1608);
    expect(report.inactive).toBe(479);
    expect(report.active + report.inactive).toBe(report.compounds);
    expect(report.connected_groups).toBe(891);
  });

  it("does not reproduce the inactive-recall overstatement", () => {
    // The whole point of the second target. On L858R a random split overstates
    // inactive recall by 21.7 points; here it understates it by 0.4, which is
    // noise. The page reports this as a failure to generalise.
    const points = report.overstatement.inactive_recall * 100;
    expect(points.toFixed(1)).toBe("-0.4");
    expect(Math.abs(points)).toBeLessThan(1);
    expect(egfr.overstatement.inactive_recall * 100).toBeGreaterThan(20);
  });

  it("prints the other two gaps the page quotes, to one place", () => {
    expect((report.overstatement.accuracy * 100).toFixed(1)).toBe("1.8");
    expect((report.overstatement.balanced_accuracy * 100).toFixed(1)).toBe("1.2");
    expect((egfr.overstatement.accuracy * 100).toFixed(1)).toBe("3.7");
    expect((egfr.overstatement.balanced_accuracy * 100).toFixed(1)).toBe("11.3");
  });

  it("backs the page's explanation with the minority-class sizes", () => {
    // The page attributes the difference to how many inactive compounds a test
    // set holds, not to chemistry. That claim is only honest if the two numbers
    // really are an order of magnitude apart.
    const here = report.rules.grouped.mean_test_inactive;
    const there = egfr.rules.grouped.mean_test_inactive;
    expect(here.toFixed(1)).toBe("95.4");
    expect(there.toFixed(1)).toBe("10.1");
    expect(here).toBeGreaterThan(there * 8);
  });
});

/* Findings quotes four p-values in prose and nothing held them. They are the
   only measured numbers on that page not derived from the export, so a re-run
   of analyze_distance.py could change them and leave the sentence standing. */
describe("the p-values Findings quotes", () => {
  const read = (name: string) => JSON.parse(readFileSync(fileURLToPath(
    new URL(`../../docs/research/${name}`, import.meta.url)), "utf8"));
  const l858r = read("l858r-distance-analysis.json");
  const general = read("egfr-general-distance-analysis.json");

  const exponential = (value: number) => value.toExponential(1);

  it("quotes the class-asymmetry test on both EGFR benchmarks", () => {
    expect(exponential(l858r.class_asymmetry_fisher_p)).toBe("1.2e-6");
    expect(exponential(general.class_asymmetry_fisher_p)).toBe("3.1e-10");
    // The page calls both significant; that is only true well below 0.05.
    expect(l858r.class_asymmetry_fisher_p).toBeLessThan(0.001);
    expect(general.class_asymmetry_fisher_p).toBeLessThan(0.001);
  });

  it("quotes the 0.398 that failed to replicate on the general benchmark", () => {
    const at = (threshold: number) =>
      general.threshold_tests.find((row: { threshold: number }) =>
        row.threshold === threshold);
    expect(at(0.4).inactive.fisher_p.toFixed(3)).toBe("0.398");
    // The page's claim is that none of the general-benchmark thresholds clear
    // the Bonferroni-corrected 0.017, which is why the L858R result is read as
    // noise. If a re-run ever produced one that did, the sentence would be
    // wrong in the other direction.
    for (const row of general.threshold_tests) {
      expect(row.inactive.fisher_p).toBeGreaterThan(0.017);
    }
  });
});
