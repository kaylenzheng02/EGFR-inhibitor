"""Summarize the frozen benchmark shortlist without optimizing its selection."""
from pathlib import Path
import json

import pandas as pd


ROOT = Path(__file__).resolve().parents[2]


def main():
    data = pd.read_csv(ROOT / "data/processed/egfr_L858R_test_predictions.csv")
    data = data.sort_values(["active_score", "molecule_chembl_id"], ascending=[False, True])
    k = min(12, len(data))
    if k == 0:
        raise ValueError("No held-out predictions found.")
    data["score_rank"] = data.active_score.rank(method="min", ascending=False).astype(int)
    data["score_tie_size"] = data.groupby("active_score").active_score.transform("size")
    cutoff = data.iloc[k - 1].active_score
    above = data[data.active_score > cutoff]
    tied = data[data.active_score == cutoff]
    slots = k - len(above)
    active_above = int(above.label.eq("active").sum())
    active_tied = int(tied.label.eq("active").sum())
    result = dict(
        target="single-mutant EGFR L858R", test_count=len(data), shortlist_size=k,
        tie_break="Descending score, then ascending ChEMBL ID as text",
        selected_active=int(data.head(k).label.eq("active").sum()),
        cutoff_score=float(cutoff), cutoff_tie_count=len(tied), slots_from_tie=slots,
        minimum_active_within_ties=active_above + max(0, slots - (len(tied) - active_tied)),
        maximum_active_within_ties=active_above + min(slots, active_tied),
        expected_active_random_tie_break=active_above + slots * active_tied / len(tied),
        expected_active_random_selection=k * float(data.label.eq("active").mean()),
    )
    data.to_csv(ROOT / "data/processed/egfr_L858R_ranked_test.csv", index=False)
    (ROOT / "docs/research/l858r-shortlist.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
