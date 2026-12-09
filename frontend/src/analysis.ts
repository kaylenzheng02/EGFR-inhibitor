/* Every number the pages assert is derived here, from the export, rather than
   written into the copy. That is only a safeguard if the derivation itself is
   checked, so this module holds no React and no DOM: it is plain functions over
   the exported candidates, and analysis.test.ts runs them against the real
   l858r_candidates.json. Regenerating the export after a retrain will fail that
   test rather than quietly leave the prose stating something false. */

import type { Candidate, TrainingAnalogue } from "./types";

/** A held-out compound plus the things the findings turn on: its closest
 *  training compound, how many compounds share its score, and its rank. */
export type Enriched = Candidate & {
  nearest: TrainingAnalogue;
  tieCount: number;
  rank: number;
  /** Position in the export file, which is what `neighbors` indexes into.
   *  `rank` is not: enrich sorts by score, so resolving a neighbour through
   *  rank would silently link the map to the wrong compounds. */
  exportIndex: number;
};

/** Distance bands, matching src/egfrank/analyze_distance.py. */
export const BANDS: { key: string; label: string; test: (value: number) => boolean }[] = [
  { key: "all", label: "All", test: () => true },
  { key: "far", label: "< 0.55", test: value => value < 0.55 },
  { key: "mid", label: "0.55–0.70", test: value => value >= 0.55 && value < 0.7 },
  { key: "near", label: "≥ 0.70", test: value => value >= 0.7 },
];

/** The current ChEMBL interface; the older report_card paths 301-redirect. */
export function chemblUrl(kind: "compound" | "assay" | "document", id: string) {
  return `https://www.ebi.ac.uk/chembl/explore/${kind}/${id}`;
}

export function formatIC50(candidate: Candidate) {
  return candidate.low === candidate.high
    ? `${candidate.low.toLocaleString()} nM`
    : `${candidate.low.toLocaleString()}–${candidate.high.toLocaleString()} nM`;
}

export function percent(part: number, whole: number) {
  return whole === 0 ? "—" : `${((part / whole) * 100).toFixed(1)}%`;
}

/** A random forest's predicted class is whichever side of 0.5 its score falls
 *  on, so a predicted label can be recovered from a score alone. That matters
 *  because the general-EGFR export predates `predictedLabel` and the overview
 *  cites its confusion matrix: rather than write those six numbers into the
 *  prose, they are derived through here. analysis.test.ts checks the rule
 *  against the L858R export, which carries both, so the assumption is tested
 *  on real data and not just asserted in this comment. */
export const ACTIVE_THRESHOLD = 0.5;

export function labelFromScore(score: number): "active" | "inactive" {
  return score >= ACTIVE_THRESHOLD ? "active" : "inactive";
}

/** The confusion matrix for any set of scored compounds, including ones whose
 *  export carries no predicted label. `summarise` covers the loaded L858R set;
 *  this is the smaller derivation the general-EGFR benchmark needs. */
export function scoredOutcome(data: { score: number; label: string }[]) {
  const actives = data.filter(item => item.label === "active");
  const inactives = data.filter(item => item.label === "inactive");
  const predicts = (item: { score: number }) => labelFromScore(item.score);
  return {
    total: data.length,
    correct: data.filter(item => predicts(item) === item.label).length,
    activeTotal: actives.length,
    inactiveTotal: inactives.length,
    activeRecall: actives.filter(item => predicts(item) === "active").length,
    inactiveRecall: inactives.filter(item => predicts(item) === "inactive").length,
    falseActive: inactives.filter(item => predicts(item) === "active").length,
    falseInactive: actives.filter(item => predicts(item) === "inactive").length,
  };
}

export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function enrich(data: Candidate[]): Enriched[] {
  const tally = new Map<string, number>();
  for (const candidate of data) {
    const key = candidate.score.toFixed(2);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return data
    .map((candidate, exportIndex) => ({ candidate, exportIndex }))
    .sort((a, b) =>
      b.candidate.score - a.candidate.score
      || a.candidate.id.localeCompare(b.candidate.id))
    .map(({ candidate, exportIndex }, index) => ({
      ...candidate,
      // export_map.py writes analogues in descending similarity order.
      nearest: candidate.trainingAnalogues[0],
      tieCount: tally.get(candidate.score.toFixed(2)) ?? 1,
      rank: index + 1,
      exportIndex,
    }));
}

/** Every headline number is derived from the data rather than written in, so
 *  regenerating the export cannot leave the copy stating something false. */
export function summarise(data: Enriched[]) {
  const actives = data.filter(item => item.label === "active");
  const inactives = data.filter(item => item.label === "inactive");
  const modelRight = data.filter(item => item.predictedLabel === item.label);
  const lookupRight = data.filter(item => item.nearest.label === item.label);
  return {
    total: data.length,
    model: modelRight.length,
    // Predicting "active" for everything scores exactly the active count.
    majority: actives.length,
    lookup: lookupRight.length,
    errors: data.length - modelRight.length,
    disagreements: data.filter(item => item.nearest.label !== item.predictedLabel).length,
    activeRecall: actives.filter(item => item.predictedLabel === "active").length,
    activeTotal: actives.length,
    inactiveRecall: inactives.filter(item => item.predictedLabel === "inactive").length,
    inactiveTotal: inactives.length,
    falseActive: inactives.filter(item => item.predictedLabel === "active").length,
    falseInactive: actives.filter(item => item.predictedLabel === "inactive").length,
    distinctScores: new Set(data.map(item => item.score.toFixed(2))).size,
    largestTie: Math.max(...data.map(item => item.tieCount)),
    tied: data.filter(item => item.tieCount > 1).length,
    medianNearest: median(data.map(item => item.nearest.similarity)),
  };
}

export type Summary = ReturnType<typeof summarise>;

/* === The twelve slots =====================================================
   The project's premise: a screening run flags far more candidates than the
   lab can run, and twelve is what it can run. Both the compound map's cut
   plane and the register's per-compound explanation read from here, so there
   is one definition of where the line falls and what it means for a compound
   to be above or below it. */

export const SLOTS = 12;

export type Cut = {
  /** The twelfth-placed score — the height the line is drawn at. */
  score: number;
  /** Compounds scoring strictly higher, so in on the model's say-so. */
  above: number;
  /** Compounds sharing the cut score, competing for what is left. */
  tied: number;
  /** Slots left for them once the clear ones are seated. */
  slots: number;
  key: string;
};

/** Where the twelve-slot line falls on a ranked set. enrich has already
 *  sorted by score with the ChEMBL identifier as the tie-break, which is the
 *  point: at the cut, position comes from an accession number. Derived rather
 *  than written down, so a retrain moves the line instead of leaving a false
 *  one drawn. */
export function twelveSlotCut(data: Enriched[]): Cut | null {
  if (data.length < SLOTS) return null;
  const score = data[SLOTS - 1].score;
  const above = data.filter(item => item.score > score).length;
  return {
    score,
    above,
    tied: data.filter(item => item.score === score).length,
    slots: SLOTS - above,
    key: score.toFixed(2),
  };
}

export type Standing = {
  /** "clear" above the line, "tied" on it, or "out" below it. */
  kind: "clear" | "tied" | "out";
  /** Four words for the collapsed row. */
  short: string;
  /** The answer to "was this chosen, and what chose it". */
  headline: string;
  /** Why, in plain words, for a reader who has not read the overview. */
  why: string;
  /** What the measured label makes of that choice, where it says something.
   *  Null when the choice and the measurement agree and there is nothing to
   *  add — a note on every row would be noise rather than information. */
  cost: string | null;
};

/** Why one compound is or is not in the twelve. This is the question the
 *  premise asks of every row, and for a third of them the honest answer is
 *  that the model did not decide it. */
export function standingOf(item: Enriched, cut: Cut | null): Standing | null {
  if (!cut) return null;
  const score = item.score.toFixed(2);
  const others = cut.tied - 1;

  if (item.score > cut.score) {
    return {
      kind: "clear",
      short: `in the ${SLOTS}`,
      headline: `In the ${SLOTS} — on its score`,
      why: `It scored ${score}, above the ${cut.key} that the ${SLOTS}th place `
        + `falls on, so it is one of the ${cut.above} compounds the model puts `
        + `inside the shortlist outright.`,
      cost: item.label === "inactive"
        ? "It is measured inactive, so a slot spent here is a slot spent on a "
          + "compound that does not work."
        : null,
    };
  }

  if (item.score === cut.score) {
    return {
      kind: "tied",
      short: `tied at the cut`,
      headline: "At the cut line — settled by its ID, not by the model",
      why: `${cut.tied} compounds all scored ${cut.key}, and after the `
        + `${cut.above} that scored higher there ${cut.slots === 1 ? "is" : "are"} `
        + `${cut.slots} ${cut.slots === 1 ? "slot" : "slots"} left for them. `
        + `Whether this one is tested comes down to where ${item.id} sorts `
        + `against the other ${others} accession ${others === 1 ? "number" : "numbers"}. `
        + `The model rates them identically and is not choosing between them.`,
      cost: null,
    };
  }

  return {
    kind: "out",
    short: `not in the ${SLOTS}`,
    headline: `Not in the ${SLOTS}`,
    why: `It scored ${score}, below the ${cut.key} the ${SLOTS}th place falls `
      + `on, so it is not on the shortlist.`,
    cost: item.label === "active"
      ? "It is measured active, so the shortlist leaves a compound that does "
        + "work untested."
      : null,
  };
}

/** RFC 4180 quoting. SMILES and scaffolds are written verbatim: mangling a
 *  structure to defend a spreadsheet would be the worse failure. */
export function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_COLUMNS: { header: string; get: (item: Enriched) => unknown }[] = [
  { header: "rank", get: item => item.rank },
  { header: "molecule_chembl_id", get: item => item.id },
  { header: "model_score", get: item => item.score },
  { header: "predicted_label", get: item => item.predictedLabel },
  { header: "measured_label", get: item => item.label },
  { header: "model_correct", get: item => item.predictedLabel === item.label },
  { header: "ic50_low_nm", get: item => item.low },
  { header: "ic50_high_nm", get: item => item.high },
  { header: "nearest_training_id", get: item => item.nearest.id },
  { header: "nearest_training_similarity", get: item => item.nearest.similarity },
  { header: "lookup_label", get: item => item.nearest.label },
  { header: "model_agrees_with_lookup", get: item => item.nearest.label === item.predictedLabel },
  { header: "score_tie_size", get: item => item.tieCount },
  { header: "evidence_grade", get: item => item.evidenceGrade },
  { header: "eligible_measurements", get: item => item.measurements },
  { header: "assay_chembl_ids", get: item => item.assayIds.join(";") },
  { header: "document_chembl_ids", get: item => item.documentIds.join(";") },
  { header: "murcko_scaffold", get: item => item.scaffold },
  { header: "canonical_smiles", get: item => item.smiles },
];

/** The exported file's text, separated from the download so it can be tested
 *  without a DOM. CRLF and a leading BOM are what spreadsheets expect. */
export function buildCsv(rows: Enriched[]) {
  const lines = [
    CSV_COLUMNS.map(column => column.header).join(","),
    ...rows.map(row => CSV_COLUMNS.map(column => csvCell(column.get(row))).join(",")),
  ];
  return "﻿" + lines.join("\r\n") + "\r\n";
}
