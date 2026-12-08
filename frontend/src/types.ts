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
  structure: string;
  scaffold: string;
  evidenceGrade: "A" | "B" | "C";
  measurements: number;
  assayIds: string[];
  documentIds: string[];
  x: number;
  y: number;
  neighbors: number[];
  neighborSimilarities: number[];
  trainingAnalogues: TrainingAnalogue[];
};
