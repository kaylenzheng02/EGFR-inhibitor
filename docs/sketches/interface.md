# Interface

The app is two things on purpose. A paper makes an argument; a workspace lets
someone check it against the data. Trying to do both in one layout produced a
page that read like marketing and worked like nothing, so the two were split by
route and given different measures.

The overview at `/` is the first of the two: it carries the project's whole
argument, measurement and scenarios together, with the point where measurement
stops marked in the text. The scenarios briefly lived on a `/futures` route of
their own, which was the wrong call — the near-future question is the project,
not an appendix to it, so putting it one click away buried the thing a reader
came for. That route now redirects to `/`.

They share one design system — IBM Plex Serif for prose, IBM Plex Mono for every
measured value, three colours, one radius, six type steps — so they still look
like one project.

## The paper: `/findings` and `/method`

```
  |<------------------------ 68rem ------------------------>|
  |          |<--------- 38rem (~76 chars) --------->|      |
  +----------+---------------------------------------+------+
             |  01  WHAT THE MODEL ADDS              |
             |  ----------------------------------   |
             |  Prose at a reading measure. Every    |
             |  measured value is set in mono, so a  |
             |  number is visibly distinct from the  |
  +----------+  argument about it: 58 of 66. --------+------+
  |                                                         |
  |   FIGURE 1   Predict active for all  ########### 56     |
  |              Copy nearest label      ##########  55     |
  |              Random forest           ############ 58    |
  |                                      ¦  +2             |
  |                                 majority baseline       |
  |   Bars are near-identical on purpose. That is the       |
  |   finding, so the chart is not scaled to flatter it.    |
  +----------+---------------------------------------+------+
             |  Figures break out of the text        |
             |  column; prose returns to 38rem.      |
             +---------------------------------------+
```

Three figures, numbered sections, hairline rules, no cards and no metric tiles.
The reading measure is 38rem rather than a full-width column because prose
carrying measured claims has to be readable; the breakout grid gives figures and
tables the extra width instead.

One detail worth recording, because it was a bug: SVG `font-size` is in viewBox
user units, not screen pixels, so chart labels scale with the figure. Widening
the figure column silently enlarged every label. The charts now render at the
text measure, and narrow viewports get compensating sizes.

## The workspace: `/data`

```
  |<----------------------------- 84rem ----------------------------->|
  +-------------------------------------------------------------------+
  |  [ search id / smiles / scaffold ]                                |
  |  predicted  [all][active][inactive]    measured [all][act][inact] |
  |  agreement  [all][agrees][differs]     distance [all][<.55][...]  |
  |  grade      [all][A][C]                          [ export CSV ]   |
  |  showing 43 of 66 compounds                        (only filled   |
  +-------------------------------------------------------------------+
  |  #   COMPOUND        SCORE  NEAREST  IC50      MEASURED PREDICTED |
  |  --------------------------------------------------------------   |
  |  11  CHEMBL3622142   0.98    0.812   3 nM      [active] [active]  |
  |  12  CHEMBL4074766   0.98    0.789   1,400 nM  (inactive)[active] |
  |      +-----------------------------------------------------+      |
  |      | [RDKit structure]  IC50 1,400 nM   grade C, 1 meas. |      |
  |      | scaffold  c1ccc2...                         [copy]  |      |
  |      | SMILES    COc1cc2...                        [copy]  |      |
  |      | nearest   CHEMBL3545234  0.789  active              |      |
  |      | assays    CHEMBL4041413 -> ebi.ac.uk/chembl/...     |      |
  |      | papers    CHEMBL4038351 -> ebi.ac.uk/chembl/...     |      |
  |      +-----------------------------------------------------+      |
  |  13  CHEMBL4074771   0.98    0.771   8 nM      [active] [active]  |
```

Wide and dense, because the job is comparison across many compounds rather than
reading one. Six independent filters, seven sortable columns, rank as the stable
tie-break so the order never jitters.

Three decisions that matter more than the layout:

- **Every identifier links to ChEMBL.** Compound, assay and document IDs all
  resolve to `ebi.ac.uk/chembl/explore/...`. A label can be disputed at its
  source, which is the difference between showing data and being accountable
  for it.
- **The export button is the only filled button on the page**, because exporting
  is the one action a researcher came here to perform. The CSV carries 19
  columns — including the nearest analogue, the tie size and the evidence
  grade — so the ties and the thin labels travel with the numbers instead of
  being an artefact of this interface.
- **Active and inactive are distinguished by fill, not hue**: solid for active,
  dashed outline for inactive. Colour alone would fail for anyone who cannot
  separate the two, in a table whose entire purpose is that distinction.

The frontispiece animation is suppressed here. It belongs on a page someone is
arriving at, not on one they are working in.

## What is not built

A chemical-space map. `export_map.py` writes 2-D coordinates and neighbour lists
for all 66 compounds and nothing consumes them. The honest argument for it is
bottleneck 3: accuracy depends on distance from the training set, and a map is
the one view that makes that visible at a glance rather than as a table of
bands. The argument against is that a 2-D projection of 2,048-bit fingerprints
invites conclusions the projection cannot support.
