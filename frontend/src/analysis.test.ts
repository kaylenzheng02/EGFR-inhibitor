/* The pages state measured numbers in prose. Those numbers are derived from the
   export at render time, which protects against the copy going stale but not
   against the derivation being wrong — and a wrong headline here would read as
   a finding. So this runs the real derivations over the real export and pins
   every number the pages assert.

   These are not regenerated expectations: they are the values confirmed against
   src/egfrank/evaluate.py and src/egfrank/analyze_distance.py. If a retrain or a
   newer ChEMBL snapshot changes them, this test is supposed to fail, so that the
   prose is reread rather than silently re-rendered around new data. */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BANDS, buildCsv, csvCell, enrich, median, summarise } from "./analysis";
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
  const SLOTS = 12;
  const score = rows[SLOTS - 1].score;
  const above = rows.filter(row => row.score > score);
  const level = rows.filter(row => row.score === score);

  it("falls at score 0.98, with 8 compounds above it and 7 tied on it", () => {
    expect(score.toFixed(2)).toBe("0.98");
    expect(above).toHaveLength(8);
    expect(level).toHaveLength(7);
    expect(SLOTS - above.length).toBe(4);
  });

  it("cuts through a tie rather than between two scores", () => {
    // Fewer compounds clear the line than there are slots, and more reach it
    // than there are slots left — so the last places are settled by the sort
    // tie-break, which is the ChEMBL identifier.
    expect(above.length).toBeLessThan(SLOTS);
    expect(above.length + level.length).toBeGreaterThan(SLOTS);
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

/* The overview states the general-EGFR benchmark's figures as literals, because
   that export is not the one the app loads. Pinning them here is what keeps
   them from drifting out of agreement with the data they describe — the
   164-way tie in particular, since the whole argument about ranking rests on
   it. The labels in this older export predate predictedLabel, so only the
   counts the page actually cites are checked. */
describe("the general-EGFR export quoted on the overview", () => {
  const general: { id: string; score: number; label: string }[] = JSON.parse(
    readFileSync(fileURLToPath(new URL("../public/data/compound_map.json", import.meta.url)), "utf8"),
  );

  it("holds the 320 held-out compounds, 279 active and 41 inactive", () => {
    expect(general).toHaveLength(320);
    expect(general.filter(row => row.label === "active")).toHaveLength(279);
    expect(general.filter(row => row.label === "inactive")).toHaveLength(41);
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
