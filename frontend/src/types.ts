export type TrainingAnalogue = {
  id: string;
  similarity: number;
  label: "active" | "inactive";
};

export type Candidate = {
  id: string;
  score: number;
  predictedLabel: "active" | "inactive";
  label: "active" | "inactive";
  low: number;
  high: number;
  smiles: string;
  /** Filename of the depiction under `public/data/structures`, not a data
   *  URI: see `write_structure` in src/egfrank/export_map.py. */
  structure: string;
  scaffold: string;
  evidenceGrade: "A" | "B" | "C";
  measurements: number;
  assayIds: string[];
  documentIds: string[];
  /** Layout position only: a seeded t-SNE of the test-test Tanimoto distance
   *  matrix, min-max normalised to 0..1. Distances on this plane are NOT
   *  chemical similarity — t-SNE cluster sizes and gaps are artifacts. The
   *  real similarities are `neighborSimilarities` and `trainingAnalogues`. */
  x: number;
  y: number;
  /** Indices into this same array: the four nearest test compounds by
   *  Tanimoto, with their similarities. */
  neighbors: number[];
  neighborSimilarities: number[];
  trainingAnalogues: TrainingAnalogue[];
};
