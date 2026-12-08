import json
import math
from pathlib import Path

import pandas as pd
from rdkit import Chem
from rdkit.Chem import AllChem


COMPOUND_ID = "CHEMBL4087243"
COLUMNS = 92
ROWS = 34
FRAME_COUNT = 48


def draw_line(grid, start, end, character):
    x0, y0 = start
    x1, y1 = end
    dx = abs(x1 - x0)
    sx = 1 if x0 < x1 else -1
    dy = -abs(y1 - y0)
    sy = 1 if y0 < y1 else -1
    error = dx + dy
    while True:
        if 0 <= y0 < ROWS and 0 <= x0 < COLUMNS and grid[y0][x0] == " ":
            grid[y0][x0] = character
        if x0 == x1 and y0 == y1:
            break
        doubled = 2 * error
        if doubled >= dy:
            error += dy
            x0 += sx
        if doubled <= dx:
            error += dx
            y0 += sy


def render_frame(atoms, bonds, angle_y):
    angle_x = -0.28
    rotated = []
    for atom in atoms:
        x1 = atom["x"] * math.cos(angle_y) + atom["z"] * math.sin(angle_y)
        z1 = -atom["x"] * math.sin(angle_y) + atom["z"] * math.cos(angle_y)
        y1 = atom["y"] * math.cos(angle_x) - z1 * math.sin(angle_x)
        z2 = atom["y"] * math.sin(angle_x) + z1 * math.cos(angle_x)
        perspective = 1 / (1 + z2 * 0.025)
        rotated.append((x1 * perspective, y1 * perspective, z2))
    x_range = max(max(abs(point[0]) for point in rotated), 1)
    y_range = max(max(abs(point[1]) for point in rotated), 1)
    points = [(
        round((point[0] / x_range * 0.43 + 0.5) * (COLUMNS - 1)),
        round((-0.42 * point[1] / y_range + 0.5) * (ROWS - 1)),
        point[2],
    ) for point in rotated]
    grid = [[" " for _ in range(COLUMNS)] for _ in range(ROWS)]
    for bond in sorted(bonds, key=lambda item: points[item["start"]][2] + points[item["end"]][2]):
        draw_line(
            grid,
            points[bond["start"]][:2],
            points[bond["end"]][:2],
            "=" if bond["order"] > 1 else ".",
        )
    for index in sorted(range(len(atoms)), key=lambda item: points[item][2]):
        column, row, _ = points[index]
        label = atoms[index]["symbol"]
        for offset, character in enumerate(label):
            if 0 <= row < ROWS and 0 <= column + offset < COLUMNS:
                grid[row][column + offset] = character
    return "\n".join("".join(row) for row in grid)


def main():
    root = Path(__file__).resolve().parents[2]
    ranked_path = root / "data" / "processed" / "egfr_L858R_ranked_test.csv"
    output_path = root / "frontend" / "public" / "data" / "hero_molecule.json"

    ranked = pd.read_csv(ranked_path)
    matches = ranked.loc[ranked["molecule_chembl_id"].eq(COMPOUND_ID)]
    if len(matches) != 1:
        raise ValueError(f"Expected one ranked row for {COMPOUND_ID}")
    row = matches.iloc[0]

    molecule = Chem.MolFromSmiles(row["canonical_smiles"])
    if molecule is None:
        raise ValueError(f"Could not parse {COMPOUND_ID}")
    molecule = Chem.AddHs(molecule)
    result = AllChem.EmbedMolecule(molecule, randomSeed=42)
    if result != 0:
        raise ValueError(f"Could not generate a 3D conformer for {COMPOUND_ID}")
    AllChem.MMFFOptimizeMolecule(molecule, maxIters=500)
    molecule = Chem.RemoveHs(molecule)
    conformer = molecule.GetConformer()

    points = [conformer.GetAtomPosition(index) for index in range(molecule.GetNumAtoms())]
    center = [sum(getattr(point, axis) for point in points) / len(points) for axis in ("x", "y", "z")]
    atoms = []
    for atom, point in zip(molecule.GetAtoms(), points):
        atoms.append({
            "symbol": atom.GetSymbol(),
            "x": point.x - center[0],
            "y": point.y - center[1],
            "z": point.z - center[2],
        })
    bonds = [{
        "start": bond.GetBeginAtomIdx(),
        "end": bond.GetEndAtomIdx(),
        "order": int(bond.GetBondTypeAsDouble()),
    } for bond in molecule.GetBonds()]

    payload = {
        "compoundId": COMPOUND_ID,
        "score": float(row["active_score"]),
        "smiles": row["canonical_smiles"],
        "atoms": atoms,
        "bonds": bonds,
        "frames": [
            render_frame(atoms, bonds, 2 * math.pi * frame / FRAME_COUNT)
            for frame in range(FRAME_COUNT)
        ],
        "frameRate": 8,
        "method": "RDKit ETKDG 3D conformer, random seed 42, MMFF optimization",
    }
    output_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(atoms)} atoms and {len(bonds)} bonds for {COMPOUND_ID}")


if __name__ == "__main__":
    main()
