"""Repeat the split-rule comparison on a second kinase.

compare_splits.py established that, on EGFR L858R, scoring a random split
instead of a scaffold-separated one overstates inactive recall by about 22
points. One target cannot tell you whether that is a fact about this dataset
or a fact about how these datasets are built, and the difference matters: the
first is a caveat, the second is a finding.

So this script runs the same comparison again, changing one thing. It fetches
IC50 records for a different target, applies the project's own eligibility
rules and its 1,000 nM activity cutoff, builds the same 2,048-bit Morgan
fingerprints, forms the same connected groups from Murcko scaffolds and
identical fingerprints, and then calls the same draw_many/summarise functions
compare_splits uses — imported, not copied, so the two runs cannot drift apart.

The default second target is ABL1 (CHEMBL1862): a kinase outside the EGFR
family, inhibited by a different chemical lineage, with its own gatekeeper
resistance mutation. If the overstatement is a property of scaffold-rich
medicinal-chemistry datasets rather than of EGFR, it should appear here too.

WHAT THIS IS NOT. The L858R dataset was assembled from a hand-reviewed list of
assays, each read to confirm it measured the single mutant. No such review was
done here: this takes every human biochemical IC50 assay ChEMBL reports for
the target. That makes this dataset noisier than the one the site ships, and
it is the reason this result is reported as a replication of the *split-rule
effect* and not as a benchmark of anything. A second target tests whether the
effect travels. It does not make either dataset better.

Run:  python src/egfrank/second_target.py
      python src/egfrank/second_target.py --target-chembl-id CHEMBL301 --name CDK2
Out:  data/raw/<target>_ic50.csv  (cached download)
      docs/research/second-target-split-comparison.json
"""

import argparse
import csv
import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import pandas as pd
import sklearn
from rdkit import Chem, rdBase

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_splits import DRAWS, FOREST, TEST_FRACTION, draw_many, summarise  # noqa: E402
from fingerprints import generate_fingerprints  # noqa: E402
from split_data import connected_split_groups, get_scaffold  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "data/raw"
OUTPUT = ROOT / "docs/research/second-target-split-comparison.json"
EGFR_REPORT = ROOT / "docs/research/split-comparison.json"

API = "https://www.ebi.ac.uk/chembl/api/data/"
PAGE = 1000
FIELDS = (
    "activity_id molecule_chembl_id canonical_smiles standard_type standard_relation "
    "standard_value standard_units assay_chembl_id target_chembl_id document_chembl_id "
    "assay_type assay_description target_organism data_validity_comment "
    "potential_duplicate"
).split()

# The project's activity line, unchanged. compare_cutoffs.py showed how much
# rests on it; moving it here as well would confound two questions.
CUTOFF_NM = 1000
# Below this there is no point reporting a mean over draws: the test set would
# hold a handful of inactive compounds and one error would swing the recall.
MIN_CLASS = 30


# --- Fetching --------------------------------------------------------------

def get_json(url):
    """Retry the transient HTTP failures the EBI endpoint produces under load."""
    for attempt in range(5):
        try:
            with urlopen(url, timeout=180) as response:
                return json.load(response)
        except HTTPError as exc:
            if exc.code not in {408, 429, 500, 502, 503, 504} or attempt == 4:
                raise
        except (URLError, TimeoutError, ConnectionError) as exc:
            if attempt == 4:
                raise
            print(f"Retrying after {exc}", file=sys.stderr, flush=True)
        time.sleep(2 ** attempt)
    raise RuntimeError("unreachable")


def download(target_id, destination):
    """Page through every biochemical IC50 record ChEMBL holds for the target."""
    query = urlencode({
        "target_chembl_id": target_id,
        "standard_type": "IC50",
        "assay_type": "B",
        "order_by": "activity_id",
        "limit": PAGE,
        "only": ",".join(FIELDS),
    })
    url = API + "activity.json?" + query
    seen, total, written = set(), None, 0
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, FIELDS, extrasaction="ignore")
        writer.writeheader()
        while url:
            if url in seen:
                raise ValueError("ChEMBL returned a pagination loop")
            seen.add(url)
            page = get_json(url)
            meta = page["page_meta"]
            if total is None:
                total = meta["total_count"]
                print(f"{total} records to fetch", flush=True)
            elif meta["total_count"] != total:
                raise ValueError(
                    "The record count changed mid-download; the snapshot would "
                    "not be internally consistent. Delete the file and retry."
                )
            for row in page["activities"]:
                writer.writerow({field: row.get(field) for field in FIELDS})
                written += 1
            nxt = meta.get("next")
            url = ("https://www.ebi.ac.uk" + nxt) if nxt else None
    if written != total:
        raise ValueError(f"Wrote {written} records but ChEMBL reported {total}")
    print(f"Saved {written} records to {destination.relative_to(ROOT)}", flush=True)
    return written


def fetch(target_id, refresh=False):
    path = RAW_DIR / f"{target_id}_ic50.csv"
    if path.exists() and not refresh:
        print(f"Using cached {path.relative_to(ROOT)}", flush=True)
    else:
        download(target_id, path)
    return path


# --- The project's eligibility rules, applied to a different target ---------

def eligible_rows(data):
    """Keep the measurements review_mutant_assays.py would have kept.

    Same six activity-level tests, in the same order, with the one addition
    that the target here is a protein rather than a reviewed mutant assay
    list: the record must be a human measurement.
    """
    value = pd.to_numeric(data.standard_value, errors="coerce")
    duplicate = pd.to_numeric(data.potential_duplicate, errors="coerce").fillna(0)
    keep = (
        data.standard_type.eq("IC50")
        & data.standard_relation.eq("=")
        & data.standard_units.eq("nM")
        & data.assay_type.eq("B")
        & data.target_organism.eq("Homo sapiens")
        & value.gt(0) & np.isfinite(value)
        & data.data_validity_comment.isna()
        & duplicate.eq(0)
        & data.molecule_chembl_id.notna()
        & data.canonical_smiles.notna()
    )
    rows = data[keep].copy()
    rows["ic50_nm"] = value[keep]
    return rows


def build_compounds(rows):
    """One row per compound: the label rule the shipped dataset uses.

    Active when every eligible measurement is at or below the cutoff, inactive
    when every one is above it, and dropped when the measurements straddle it
    — the same three-way rule as validate_l858r_dataset.expected_label, so a
    compound the evidence disagrees about is never silently assigned a side.
    """
    grouped = rows.groupby("molecule_chembl_id")
    compounds = pd.DataFrame({
        "low": grouped.ic50_nm.min(),
        "high": grouped.ic50_nm.max(),
        "measurements": grouped.ic50_nm.size(),
        # ChEMBL can carry more than one SMILES string for a compound across
        # records; take the commonest rather than whichever sorted first.
        "canonical_smiles": grouped.canonical_smiles.agg(
            lambda values: values.mode().iat[0]
        ),
    }).reset_index()

    active = compounds.high <= CUTOFF_NM
    inactive = compounds.low > CUTOFF_NM
    conflicted = int((~active & ~inactive).sum())
    compounds = compounds[active | inactive].copy()
    compounds["label"] = np.where(compounds.high <= CUTOFF_NM, "active", "inactive")
    return compounds.reset_index(drop=True), conflicted


def add_structure_columns(compounds):
    """Canonicalise, scaffold and fingerprint, dropping what RDKit cannot read."""
    canonical, scaffold, keep = [], [], []
    for smiles in compounds.canonical_smiles:
        molecule = Chem.MolFromSmiles(smiles)
        if molecule is None:
            canonical.append(None)
            scaffold.append(None)
            keep.append(False)
            continue
        canonical.append(Chem.MolToSmiles(molecule))
        scaffold.append(get_scaffold(smiles))
        keep.append(True)
    compounds = compounds.assign(
        rdkit_canonical_smiles=canonical, scaffold=scaffold
    )
    unreadable = int((~np.array(keep)).sum())
    compounds = compounds[keep].reset_index(drop=True)

    # The same two-stage identity the shipped split uses: a compound is tied
    # to another if they share a framework, or if their model inputs are
    # bit-for-bit identical. Both ties must be honoured, or a held-out
    # compound can be a training compound under a different accession.
    fingerprints = generate_fingerprints(compounds)
    compounds["fingerprint_group"] = [
        hashlib.sha256(row.tobytes()).hexdigest()[:16] for row in fingerprints
    ]

    duplicates = compounds.duplicated("rdkit_canonical_smiles", keep="first")
    if duplicates.any():
        compounds = compounds[~duplicates].reset_index(drop=True)
        fingerprints = fingerprints[~duplicates.to_numpy()]
    return compounds, fingerprints, unreadable, int(duplicates.sum())


# --- Reporting -------------------------------------------------------------

def read_egfr_overstatement():
    """The L858R result this run is being compared against, if it is present."""
    if not EGFR_REPORT.exists():
        return None
    saved = json.loads(EGFR_REPORT.read_text(encoding="utf-8"))
    return {
        "target": saved["target"],
        "compounds": saved["compounds"],
        "active_fraction": saved["active"] / saved["compounds"],
        "overstatement": saved["overstatement"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target-chembl-id", default="CHEMBL1862")
    parser.add_argument("--name", default="ABL1")
    parser.add_argument("--refresh", action="store_true",
                        help="Re-download even if a cached snapshot exists.")
    options = parser.parse_args()

    path = fetch(options.target_chembl_id, refresh=options.refresh)
    raw = pd.read_csv(path, low_memory=False)
    rows = eligible_rows(raw)
    compounds, conflicted = build_compounds(rows)
    compounds, features, unreadable, duplicated = add_structure_columns(compounds)

    labels = compounds.label.to_numpy()
    counts = {
        "active": int((labels == "active").sum()),
        "inactive": int((labels != "active").sum()),
    }
    smaller = min(counts.values())
    if smaller < MIN_CLASS:
        raise ValueError(
            f"{options.name} yields only {smaller} compounds in its smaller "
            f"class, below the {MIN_CLASS} this comparison needs for a mean "
            "over draws to mean anything. Choose a better-populated target."
        )

    compounds["split_group"] = connected_split_groups(compounds)
    groups = compounds.split_group.to_numpy()

    print(
        f"{options.name}: {len(compounds)} compounds "
        f"({counts['active']} active, {counts['inactive']} inactive) in "
        f"{compounds.split_group.nunique()} connected groups",
        flush=True,
    )

    rules = {}
    for rule in ("grouped", "random"):
        started = time.monotonic()
        results, skipped = draw_many(features, labels, groups, rule)
        rules[rule] = summarise(results, skipped)
        print(
            f"{rule:>8}  acc {rules[rule]['accuracy']['mean']:.3f}"
            f"   bal {rules[rule]['balanced_accuracy']['mean']:.3f}"
            f"   inactive recall {rules[rule]['inactive_recall']['mean']:.3f}"
            f"   ({rules[rule]['draws_used']} draws, {skipped} skipped,"
            f" {time.monotonic() - started:.0f}s)",
            flush=True,
        )

    overstatement = {
        metric: float(
            rules["random"][metric]["mean"] - rules["grouped"][metric]["mean"]
        )
        for metric in ("accuracy", "balanced_accuracy", "inactive_recall")
    }

    report = {
        "question": (
            "Does the overstatement a random split produces on EGFR L858R "
            "appear on an unrelated kinase under the same procedure?"
        ),
        "limitation": (
            "The EGFR L858R dataset was built from a hand-reviewed assay list; "
            "this one takes every human biochemical IC50 assay ChEMBL reports "
            "for the target, without that review. The two datasets are "
            "comparable in procedure, not in curation."
        ),
        "target": options.name,
        "target_chembl_id": options.target_chembl_id,
        "fetched": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "compounds": int(len(compounds)),
        **counts,
        "active_fraction": float((labels == "active").mean()),
        "connected_groups": int(compounds.split_group.nunique()),
        "scaffolds": int(compounds.scaffold.nunique()),
        "excluded": {
            "records_fetched": int(len(raw)),
            "records_eligible": int(len(rows)),
            "compounds_straddling_cutoff": conflicted,
            "compounds_rdkit_could_not_read": unreadable,
            "compounds_duplicate_structure": duplicated,
        },
        "settings": {
            "cutoff_nm": CUTOFF_NM,
            "draws": DRAWS,
            "test_fraction": TEST_FRACTION,
            "forest": FOREST,
            "sklearn_version": sklearn.__version__,
            "rdkit_version": rdBase.rdkitVersion,
        },
        "rules": rules,
        "overstatement": overstatement,
        "egfr_l858r": read_egfr_overstatement(),
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print("\noverstatement (random minus grouped):")
    for metric, value in overstatement.items():
        egfr = report["egfr_l858r"]
        against = f"   EGFR L858R {egfr['overstatement'][metric]:+.3f}" if egfr else ""
        print(f"  {metric:>18} {value:+.3f}{against}")
    print(f"\nSaved {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
