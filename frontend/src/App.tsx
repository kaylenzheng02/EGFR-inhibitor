import { useEffect, useMemo, useState } from "react";
import {
  HashRouter, NavLink, Route, Routes, useLocation, useNavigate,
} from "react-router-dom";
import type { Candidate } from "./types";
import {
  BANDS, buildCsv, chemblUrl, enrich, formatIC50, percent, SLOTS, standingOf,
  summarise, twelveSlotCut,
} from "./analysis";
import type { Cut, Enriched, Standing, Summary } from "./analysis";
import "./App.css";

/* ===========================================================================
   EGFRank has two halves, and they are deliberately different.

   /findings and /method are a paper: a reading measure, figures with captions,
   prose that argues from the measurements.

   /data is an application: wide, dense, sortable, filterable, exportable, with
   every identifier linked back to ChEMBL so a claim can be audited.

   Shared typefaces and palette keep them one project.
   =========================================================================== */

/* The derivations the pages depend on live in analysis.ts, which has no React
   and no DOM so analysis.test.ts can run them against the real export. */

/** The mark is Figure 1 at 18px: the three baselines as bars on one scale,
 *  the model's in accent. They come out almost the same length, which is the
 *  entire finding — so the logo states the result rather than the field it
 *  belongs to. The hexagon it replaced looked like a specific skeletal
 *  structure but was not one, and the dataset has no representative molecule
 *  to draw anyway: 31 distinct Murcko scaffolds across the 66 held-out
 *  compounds, the largest group only 12.
 *
 *  The lengths are derived from the export, for the same reason every other
 *  number on the site is. The scale is zero-based, which is why the bars come
 *  out nearly equal; a truncated axis would exaggerate the margin here
 *  exactly as it would in Figure 1, and the figure refuses to. The literals
 *  are only for the moment before the data loads. */
function Wordmark({ summary }: { summary: Summary | null }) {
  const values = summary
    ? [summary.majority, summary.lookup, summary.model]
    : [56, 55, 58];
  const longest = Math.max(...values);
  return <svg viewBox="0 0 32 32" aria-hidden="true">
    {values.map((value, index) => <rect key={index}
      className={index === values.length - 1 ? "bar is-model" : "bar"}
      x="3" y={3 + index * 10} height="6"
      width={(value / longest) * 26} />)}
  </svg>;
}

/** A measured value inside prose, set in mono so it reads as data. */
function N({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return <span className={accent ? "num accent" : "num"}>{children}</span>;
}

function SectionMark({ ordinal, title, id }: { ordinal: string; title: string; id?: string }) {
  return <div className="section-mark">
    <span className="ordinal" aria-hidden="true">{ordinal}</span>
    <h2 id={id}>{title}</h2>
  </div>;
}

/* === Figures (paper half) =================================================
 *
 * One frame for all three figures. Each is drawn into the same 640x200
 * viewBox with the same insets, so `.figure svg { width: 100% }` renders
 * them at identical size and their axes land on the same lines down the
 * page. Where a single chart needs room the others do not, it adapts inside
 * the frame rather than growing it. */
const FIG = {
  width: 640,
  height: 200,
  left: 40, // room for the widest y-axis tick label ("100%")
  top: 14, // headroom for a value label above a full-height bar
  bottom: 54, // two label rows under the axis, plus a legend
  bar: 22, // standard bar thickness; a chart may go thinner, never thicker
};
const PLOT_W = FIG.width - FIG.left;
const PLOT_H = FIG.height - FIG.top - FIG.bottom;
const AXIS_Y = FIG.top + PLOT_H;

/** Figure 1. The three baselines on a common zero-based axis. The bars are
 *  near-identical on purpose: that similarity is the finding. */
function BaselineChart({ summary }: { summary: Summary }) {
  const rows = [
    { label: "Predict active for all", value: summary.majority, model: false },
    { label: "Copy nearest label", value: summary.lookup, model: false },
    { label: "Random forest", value: summary.model, model: true },
  ];
  // Row labels sit above their bars rather than in a left gutter, so this
  // chart's plot can run the full frame width like the other two.
  const pitch = 44;
  const scale = (value: number) => (value / summary.total) * PLOT_W;
  const baseline = FIG.left + scale(summary.majority);
  const modelEnd = FIG.left + scale(summary.model);
  const margin = summary.model - summary.majority;

  return <svg viewBox={`0 0 ${FIG.width} ${FIG.height}`} role="img"
    aria-label={`Correct classifications out of ${summary.total}: predicting active for every compound ${summary.majority}, copying the nearest training compound's label ${summary.lookup}, the random forest ${summary.model}.`}>
    {rows.map((row, index) => {
      const barY = FIG.top + index * pitch + 14;
      return <g key={row.label}>
        <text className="chart-label" x={FIG.left} y={barY - 6}>{row.label}</text>
        <rect className="bar-track" x={FIG.left} y={barY}
          width={PLOT_W} height={FIG.bar} />
        <rect className={row.model ? "bar-model" : "bar-base"}
          x={FIG.left} y={barY} width={scale(row.value)} height={FIG.bar} />
        <text className={row.model ? "chart-value accent" : "chart-value"}
          x={FIG.left + scale(row.value) + 8} y={barY + FIG.bar / 2 + 4}>
          {row.value}/{summary.total}
        </text>
      </g>;
    })}

    {/* The majority baseline carried across all three bars, so the forest's
        overhang past it is the entire visible contribution of the model. */}
    <line className="chart-rule-firm" x1={baseline} y1={FIG.top}
      x2={baseline} y2={AXIS_Y} strokeDasharray="2 3" />

    <line className="chart-rule-firm" x1={FIG.left} y1={AXIS_Y}
      x2={FIG.width} y2={AXIS_Y} />
    <text className="chart-axis" x={FIG.left} y={AXIS_Y + 14}>0</text>
    <text className="chart-axis" x={FIG.width} y={AXIS_Y + 14}
      textAnchor="end">{summary.total}</text>

    <path className="bracket" d={`M${baseline} ${AXIS_Y + 24}
      L${baseline} ${AXIS_Y + 30} L${modelEnd} ${AXIS_Y + 30} L${modelEnd} ${AXIS_Y + 24}`} />
    <text className="chart-value accent" x={modelEnd + 8} y={AXIS_Y + 34}>
      {margin >= 0 ? `+${margin}` : margin}
    </text>
  </svg>;
}

/** Figure 2. How many compounds share each distinct score. */
function TieChart({ data, summary }: { data: Enriched[]; summary: Summary }) {
  const groups = useMemo(() => {
    const tally = new Map<string, number>();
    for (const item of data) {
      const key = item.score.toFixed(2);
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    return [...tally.entries()]
      .map(([score, count]) => ({ score: Number(score), count }))
      .sort((a, b) => b.score - a.score);
  }, [data]);

  const step = PLOT_W / groups.length;
  const barWidth = Math.max(2, Math.min(FIG.bar, step - 3));
  const peak = Math.max(...groups.map(group => group.count));

  return <svg viewBox={`0 0 ${FIG.width} ${FIG.height}`} role="img"
    aria-label={`${summary.total} compounds take ${summary.distinctScores} distinct scores. The largest group shares one score among ${summary.largestTie} compounds.`}>
    {[0, Math.ceil(peak / 2), peak].map(tick => {
      const y = AXIS_Y - (tick / peak) * PLOT_H;
      return <g key={tick}>
        <line className="chart-rule" x1={FIG.left} y1={y} x2={FIG.width} y2={y} />
        <text className="chart-axis" x={FIG.left - 6} y={y + 3}
          textAnchor="end">{tick}</text>
      </g>;
    })}
    {groups.map((group, index) => {
      const barH = (group.count / peak) * PLOT_H;
      return <rect key={group.score} className={group.count === peak ? "bar-model" : "bar-base"}
        x={FIG.left + index * step + (step - barWidth) / 2} y={AXIS_Y - barH}
        width={barWidth} height={barH} />;
    })}
    <line className="chart-rule-firm" x1={FIG.left} y1={AXIS_Y}
      x2={FIG.width} y2={AXIS_Y} />
    <text className="chart-axis" x={FIG.left} y={AXIS_Y + 14}>
      score {groups[0]?.score.toFixed(2)}
    </text>
    <text className="chart-axis" x={FIG.width} y={AXIS_Y + 14} textAnchor="end">
      {groups[groups.length - 1]?.score.toFixed(2)}
    </text>
    <text className="chart-label" x={FIG.left} y={AXIS_Y + 30}>
      {summary.distinctScores} distinct scores · tallest bar = {summary.largestTie} compounds
    </text>
  </svg>;
}

/** Figure 3. Accuracy and inactive recall by distance band. */
function BandChart({ data }: { data: Enriched[] }) {
  const bands = useMemo(() => BANDS.filter(band => band.key !== "all").map(band => {
    const inBand = data.filter(item => band.test(item.nearest.similarity));
    const inactives = inBand.filter(item => item.label === "inactive");
    return {
      label: band.label,
      total: inBand.length,
      right: inBand.filter(item => item.predictedLabel === item.label).length,
      inactiveTotal: inactives.length,
      inactiveRight: inactives.filter(item => item.predictedLabel === "inactive").length,
    };
  }), [data]);

  const slot = PLOT_W / bands.length;
  const barWidth = Math.min(FIG.bar, slot * 0.46);

  return <svg viewBox={`0 0 ${FIG.width} ${FIG.height}`} role="img"
    aria-label={bands.map(band =>
      `Band ${band.label}: ${band.total} compounds, accuracy ${percent(band.right, band.total)}, ${band.inactiveRight} of ${band.inactiveTotal} inactive compounds found.`).join(" ")}>
    {[0, 50, 100].map(tick => {
      const y = AXIS_Y - (tick / 100) * PLOT_H;
      return <g key={tick}>
        <line className="chart-rule" x1={FIG.left} y1={y} x2={FIG.width} y2={y} />
        <text className="chart-axis" x={FIG.left - 6} y={y + 3}
          textAnchor="end">{tick}%</text>
      </g>;
    })}
    {bands.map((band, index) => {
      const centre = FIG.left + index * slot + slot / 2;
      const accH = (band.total ? band.right / band.total : 0) * PLOT_H;
      const recH = (band.inactiveTotal ? band.inactiveRight / band.inactiveTotal : 0) * PLOT_H;
      return <g key={band.label}>
        <rect className="bar-base" x={centre - barWidth - 3} y={AXIS_Y - accH}
          width={barWidth} height={accH} />
        <text className="chart-value" x={centre - barWidth / 2 - 3}
          y={AXIS_Y - accH - 6} textAnchor="middle">
          {percent(band.right, band.total)}
        </text>
        <rect className="bar-model" x={centre + 3} y={AXIS_Y - recH}
          width={barWidth} height={recH} />
        <text className="chart-value accent" x={centre + barWidth / 2 + 3}
          y={AXIS_Y - recH - 6} textAnchor="middle">
          {band.inactiveRight}/{band.inactiveTotal}
        </text>
        <text className="chart-label" x={centre} y={AXIS_Y + 18} textAnchor="middle">
          {band.label}
        </text>
        <text className="chart-axis" x={centre} y={AXIS_Y + 32} textAnchor="middle">
          n = {band.total}
        </text>
      </g>;
    })}
    <line className="chart-rule-firm" x1={FIG.left} y1={AXIS_Y}
      x2={FIG.width} y2={AXIS_Y} />
    <g transform={`translate(${FIG.left} ${FIG.height - 8})`}>
      <rect className="bar-base" x={0} y={-9} width={11} height={11} />
      <text className="chart-label" x={17} y={0}>overall accuracy</text>
      <rect className="bar-model" x={150} y={-9} width={11} height={11} />
      <text className="chart-label" x={167} y={0}>inactive compounds found</text>
    </g>
  </svg>;
}

/* === Shell ================================================================ */

function App() {
  return <HashRouter>
    <Shell />
  </HashRouter>;
}

function Shell() {
  const [data, setData] = useState<Enriched[]>([]);
  const [failed, setFailed] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/l858r_candidates.json`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Data unavailable");
        return response.json() as Promise<Candidate[]>;
      })
      .then(loaded => setData(enrich(loaded)))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  // Without this a route change keeps the previous page's scroll offset.
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const summary = useMemo(() => (data.length ? summarise(data) : null), [data]);

  return <div className="site-shell">
    <header className="masthead">
      <NavLink className="wordmark" to="/" aria-label="EGFRank home">
        <Wordmark summary={summary} />
        EGFRank
      </NavLink>
      {/* Five pages needs grouping, and the honest grouping is by what the
          page is answerable for. Background is what was known before this
          project and Future worlds is what follows after it: neither is
          measured here. Findings, Method and Data are the study itself, and
          every number in them is derived and pinned. The rule between the two
          groups says that, without spending two labels on saying it. */}
      <nav aria-label="Main navigation">
        <span className="nav-group">
          <NavLink to="/background">Background</NavLink>
          <NavLink to="/futures">Future worlds</NavLink>
        </span>
        <span className="nav-group">
          <NavLink to="/findings">Findings</NavLink>
          <NavLink to="/method">Method</NavLink>
          <NavLink to="/data">Data</NavLink>
        </span>
      </nav>
    </header>

    {/* Only the reading half gets the frontispiece. The application does not
        spend 108 vertical pixels on decoration. */}
    {pathname !== "/data" && <div className="frontispiece" aria-hidden="true">
      {/* Reaction-diffusion: a chemical pattern-formation field. It contains
          no text at all — not a single label in the source — so no setting can
          make words appear, which the two pieces before it could not promise.

          `look="dots"` matters: the piece is drawn in the block shading ramp
          (shade characters), and the dots look maps that onto round dots, so
          the texture is gradient rather than blocky. `mono` keeps it one
          colour for the CSS to set. No `all` is needed, there being no text or
          line work to convert. At size 18 it renders 867 x 540px, larger than
          the band on purpose — see the crop note in App.css. */}
      <ascii-art piece="reaction-diffusion" look="dots" size="18" speed="0.3" mono />
    </div>}

    {failed ? <main className="paper"><p className="message" role="alert">
        The project data could not be loaded.
      </p></main>
      : !summary ? <main className="paper"><p className="message" role="status">
          Loading the measurements…
        </p></main>
      : <Routes>
          <Route path="/" element={<HomePage summary={summary} />} />
          <Route path="/background" element={<BackgroundPage />} />
          <Route path="/findings" element={<FindingsPage data={data} summary={summary} />} />
          <Route path="/method" element={<MethodPage summary={summary} />} />
          {/* The scenario moved on and off the overview before landing here.
              It is its own route because the overview was having to warn the
              reader where measurement stopped — a page that needs a disclaimer
              about its own structure is two pages. */}
          <Route path="/futures" element={<FuturesPage summary={summary} />} />
          <Route path="/data" element={<DataPage data={data} summary={summary} />} />
          <Route path="*" element={<NotFound />} />
        </Routes>}
  </div>;
}

function NotFound() {
  const navigate = useNavigate();
  return <main className="paper">
    <div className="message" role="alert">
      <p>That page does not exist.</p>
      <button onClick={() => navigate("/")}>Back to the overview →</button>
    </div>
  </main>;
}

/* === Background ===========================================================
   The literature half, and the one page on the site that cannot be pinned.

   Every other page states numbers that are derived from a file on disk, and
   analysis.test.ts fails if a re-run moves one. A citation has no equivalent:
   nothing on this machine can check that a paper says what a sentence claims
   it says. So this page is built around that weakness rather than hiding it.
   Each section states an inherited choice, and each ends with a <Gap> naming
   the source it does not yet have AND what would change if that source
   contradicted the claim. An uncited claim with its stakes written down is
   honest; an uncited claim dressed as settled is not.

   The one number here, the 1,000 nM activity cutoff, is read from
   egfr_L858R_summary.json's `cutoff_nm` through CUTOFF_NM and pinned in
   analysis.test.ts, so the prose cannot drift from the pipeline that used it.

   Only three links are live, and all three are tool documentation — what
   ChEMBL, Morgan fingerprints and a random forest ARE. No empirical or
   literature claim on this page is linked, because none has been read.
   ========================================================================= */

/* Pinned in analysis.test.ts against data/processed/egfr_L858R_summary.json. */
const CUTOFF_NM = 1000;

/* A citation this page does not have. It is a box rather than a footnote on
   purpose: a footnote marker implies the source exists. */
function Gap({ children }: { children: React.ReactNode }) {
  return <div className="gap" role="note">
    <p className="gap-head">Not yet cited</p>
    <p>{children}</p>
  </div>;
}

function BackgroundPage() {
  return <main className="paper">
    <p className="running-head">
      Background · Prior work · Five inherited choices
    </p>
    <h1>The choices this project did not invent</h1>

    <p className="lede">
      Five decisions sit underneath every number on this site: what counts as
      active, how the data was split, which model is the one to beat, how many
      compounds a lab can test, and where the bottleneck actually is. None of
      them originated here. This page records where each came from — and, where
      the source has not been read yet, says so in place of pretending.
    </p>

    <SectionMark ordinal="01" title={`Why ${CUTOFF_NM.toLocaleString()} nM counts as active`} id="cutoff" />

    <p>
      The validation stage calls a compound active only when every eligible
      measurement of it was at or below <N>{CUTOFF_NM.toLocaleString()} nM</N>.
      That threshold is a convention borrowed from published kinase-activity
      datasets, adopted so that a label here means roughly what the same label
      means elsewhere. It is not a measurement and not a biological constant: it
      is a line drawn through a continuous quantity.
    </p>

    <p>
      It also does more work than any other choice on this list.{" "}
      <N>281</N> of the <N>329</N> validated compounds fall on the active side
      of it, and that imbalance is the entire reason a constant guess already
      scores <N>87.2%</N> — the baseline the model has to beat is a consequence
      of where this line was drawn. Move the cutoff and both the baseline and
      the model's apparent contribution move with it.
    </p>

    <Gap>
      The source that established a micromolar cutoff as standard for IC50
      activity classification, and whether anyone defends the number or merely
      repeats it. If it turns out to be convention with no argument behind it,
      that is itself the finding, and this section should say so plainly rather
      than cite around it. What would settle it: a sensitivity check at 100 nM
      and 10,000 nM, which this project could run and has not.
    </Gap>

    <SectionMark ordinal="02" title="Why the split is by scaffold" id="split" />

    <p>
      A random train/test split would let two compounds differing by a single
      methyl group sit on opposite sides of the division, so the model would be
      scored partly on compounds it had effectively already seen. The split here
      instead groups compounds by their Murcko scaffold — the ring system left
      after the side chains are stripped — and keeps whole groups together, so
      the held-out compounds are structurally unfamiliar.
    </p>

    <p>
      The reason to prefer that is inherited rather than measured. This project
      never ran a random split, so it has no in-house figure for how much one
      would have flattered the model.
    </p>

    <Gap>
      The work that first showed random splits overstate performance on
      structure-activity data, and by how much on datasets of this size. This is
      the most checkable gap on the page: running the same training code against
      a random split would produce the comparison directly, and until that is
      run the argument for the scaffold split is borrowed.
    </Gap>

    <SectionMark ordinal="03" title="Why a forest over fingerprints is the thing to beat" id="model" />

    <p>
      The model is a random forest over Morgan fingerprints: each compound's
      substructures are hashed into a fixed-length bit vector, and an ensemble of
      decision trees learns from those vectors. Both halves are standard, and
      deliberately unambitious — the project's claim is about what a ranking can
      and cannot decide, so the model needs to be representative rather than
      competitive.
    </p>

    <p className="sources">
      <a className="text-link" href="https://www.ebi.ac.uk/chembl/"
        target="_blank" rel="noreferrer">ChEMBL ↗</a>
      <a className="text-link" href="https://www.rdkit.org/docs/"
        target="_blank" rel="noreferrer">RDKit fingerprints ↗</a>
      <a className="text-link"
        href="https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.RandomForestClassifier.html"
        target="_blank" rel="noreferrer">scikit-learn forest ↗</a>
      <span className="sources-note">
        what these are · not evidence that they are the right choice
      </span>
    </p>

    <Gap>
      The benchmark comparisons that put fingerprints and forests against
      message-passing graph networks on datasets of a few thousand compounds,
      and the training-set size at which the newer models start to win. The case
      for the simple model rests entirely on <N>1,280</N> being small, and that
      is an assertion here, not a citation.
    </Gap>

    <SectionMark ordinal="04" title="Why twelve slots" id="slots" />

    <p>
      Two hundred compounds flagged and twelve testable is the premise the whole
      site answers, and it is a stated assumption rather than a figure taken
      from anywhere. It was chosen because it is the regime where ties matter:
      with twelve slots and a <N>164</N>-way tie at the top score, the model is
      not ranking, it is shuffling.
    </p>

    <Gap>
      What a biochemical IC50 confirmation actually costs a mid-size academic
      lab in reagent spend, instrument time and person-weeks, and how many
      compounds a published campaign of this kind typically tests. This gap has
      a direction: if the real capacity is fifty, the tie argument weakens
      considerably; if it is four, it gets sharper. The premise should be
      replaced with a sourced number or restated explicitly as a scenario.
    </Gap>

    <SectionMark ordinal="05" title="What the bottleneck is said to be" id="bottleneck" />

    <p>
      The project's framing is that the limit on computational drug discovery is
      not model accuracy but everything around it: how many compounds can be
      confirmed, how traceable the labels are, and whether a researcher can
      disagree with a score. That framing decided what this site measures, which
      makes it the most consequential uncited claim here.
    </p>

    <Gap>
      The published arguments about where the real constraint sits — assay
      throughput, data quality, or predictive accuracy — including at least one
      that disagrees with the answer above. A background section that cites only
      agreement is advocacy with references attached.
    </Gap>

    <SectionMark ordinal="→" title="How to read a gap" />
    <p>
      Every box above names a source this page does not have and what it would
      change. They are deliberately unlike the rest of the site: each number
      elsewhere is derived from a file in this repository, and a test fails if a
      re-run moves it, so the prose cannot quietly go stale. Nothing can do that
      for a citation. These boxes mark exactly where that guarantee stops, and
      the page is more useful listing five real gaps than twenty references
      nobody opened.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/">Overview →</NavLink>
      <NavLink to="/method">Method →</NavLink>
      <NavLink to="/findings">Findings →</NavLink>
    </nav>
  </main>;
}

/* === Home =================================================================
   The overview IS the project. The scenario it was designed around is the
   allocation problem — a screening run flags 200 promising compounds and the
   lab can test twelve — so that is the headline, and the benchmark appears as
   the evidence that decides whether a ranking can answer it.

   Measurement comes first and stays here (01, 02), then what the measurements
   ask of the tool (03). The near-future scenario those sections set up lives
   on /futures: the overview was spending a whole framing block warning the
   reader where measurement stopped, and the route boundary says it better than
   the disclaimer did.

   Numbers from the loaded L858R export are derived through `summary`. The
   general-EGFR figures and the pipeline's own counts are written as literals,
   because neither source is loaded on this page — but every one of them is
   pinned in analysis.test.ts against the file it came from: the benchmark's
   confusion matrix through scoredOutcome over compound_map.json, and the
   26,600/14,776/1,600/1,280 provenance counts against the pipeline manifests
   in data/. A re-run that moves any of them fails the test rather than
   quietly leaving this paragraph stating something false.
   ========================================================================= */

function HomePage({ summary }: { summary: Summary }) {
  const margin = summary.model - summary.majority;
  return <main className="paper">
    <p className="running-head">
      EGFRank · A near-future study · EGFR inhibition · Biochemical IC50
    </p>
    <h1>Two hundred candidates, twelve testing slots</h1>

    <p className="lede">
      A screening system flags 200 promising compounds overnight. The lab can
      afford to test twelve. Someone has to choose those twelve — and this
      project measures how much of that choice a prediction model can actually
      take off their hands.
    </p>

    <SectionMark ordinal="01" title="What the model adds" id="measurement" />

    <p>
      EGFR is a protein that tells cells to grow, and changes in it drive some
      cases of non-small cell lung cancer. A compound that reduces its activity
      is an inhibitor. From <N>26,600</N> published ChEMBL measurements covering{" "}
      <N>14,776</N> compounds, <N>1,600</N> had consistent enough evidence to
      label active or inactive against a single rule, and a random forest over
      Morgan fingerprints learned from <N>1,280</N> of them.
    </p>

    <p>
      Tested on <N>320</N> compounds whose scaffolds were held out of training,
      it classified <N>306</N> correctly — about <N>95.6%</N>. But most
      compounds in the record are active, so predicting “active” every time
      already scores <N>87.2%</N>. The model's real contribution is narrower and
      more useful than the headline: it identifies <N accent>29</N> of the{" "}
      <N>41</N> inactive compounds while keeping <N>277</N> of <N>279</N>{" "}
      actives. For a lab with twelve slots, an inactive correctly flagged is a
      slot not wasted. It also calls <N>12</N> inactives active and misses{" "}
      <N>2</N> actives, and those two errors cost different things.
    </p>

    <figure className="figure">
      <BaselineChart summary={summary} />
      <figcaption>
        <b>Figure 1</b>
        The same comparison on the narrower L858R benchmark — {summary.total}{" "}
        held-out compounds for the single mutant, each label traced back to the
        published measurement behind it. The forest is correct {summary.model} times, a
        nearest-neighbour label copy {summary.lookup} times, and a constant
        guess {summary.majority} times: a margin of {margin}. The bars are
        nearly the same length, and that is the finding.
      </figcaption>
    </figure>

    <SectionMark ordinal="02" title="There is no top twelve" id="ties" />

    <p>
      This is the result that matters for the decision. Of the <N>320</N>{" "}
      held-out compounds, <N accent>164</N> receive the same highest score of{" "}
      <N>1.00</N>. The model produces only <N>54</N> distinct scores for 320
      compounds, and <N>291</N> of them are tied with something else. On the
      L858R benchmark the same pattern holds at smaller scale:{" "}
      <N>{summary.distinctScores}</N> distinct scores for {summary.total}{" "}
      compounds, the largest tie <N>{summary.largestTie}</N> deep,{" "}
      <N>{summary.tied}</N> compounds tied.
    </p>

    <p>
      So asking this model for twelve compounds returns twelve names drawn from
      a group of 164 it considers indistinguishable. Ordering them by ChEMBL
      identifier, as the prototype does, is honest about being arbitrary but is
      still arbitrary: the compounds that get tested are the ones whose database
      IDs happen to sort first. The ranking is not choosing. Something else is,
      and the score is providing cover for it.
    </p>

    <p>
      Two further measurements say why. Accuracy depends on how familiar the
      chemistry is — on L858R the median held-out compound sits at{" "}
      <N>{summary.medianNearest.toFixed(3)}</N> similarity to a training
      compound, and accuracy falls in the bands further out, so the model is
      least informative about exactly the unfamiliar candidates an exploratory
      experiment would target. And the labels are thin: <N>65</N> of the{" "}
      {summary.total} L858R compounds rest on a single eligible measurement from
      a single paper.{" "}
      <NavLink className="text-link" to="/findings">Findings</NavLink> sets out
      each of these with its uncertainty.
    </p>

    <SectionMark ordinal="03" title="What this asks of the tool" id="asks" />

    <p>
      The conclusion is not that ranking tools should not be built. It is a
      short list of things one has to do before it is trusted with twelve slots.
      Print the baseline beside the result, because 95.6% means nothing without
      87.2% next to it. Show the ties, so a researcher can see that the twelfth
      and thirteenth compounds scored the same. Report distance from the
      evidence, because a prediction about unfamiliar chemistry is a different
      object from one about a close analogue. Make the ground truth traceable to
      the assay and the paper it came from. And keep what was measured visibly
      apart from what was estimated — a scientist measured the IC50, the model
      estimated a likelihood — because that is what lets a researcher disagree
      with the model.
    </p>

    <p>
      None of the five improves the prediction. All five preserve the
      researcher's ability to make the decision, which, given a 164-way tie, is
      where the decision actually lives. They are also the whole specification
      for the <NavLink className="text-link" to="/data">Data</NavLink> page, and
      the only claim this project can really support.
    </p>

    <p>
      One limit worth stating plainly: this is early-stage research, and the
      model answers one narrow question — whether a compound meets a laboratory
      cutoff for EGFR inhibition. Whether it could help someone with NSCLC would
      need evidence about its behaviour in cells, its safety, and its behaviour
      in the body.
    </p>

    <SectionMark ordinal="→" title="Where the rest of it is" />
    <p>
      The other four pages come in two groups, and the division is what each one
      is answerable for.
    </p>
    <p>
      <strong>Not measured here.</strong>{" "}
      <NavLink className="text-link" to="/background">Background</NavLink> is
      what was decided before this project started — the activity cutoff, the
      split, the model, the twelve slots — with the source for each, or an
      explicit note where there is not one yet.{" "}
      <NavLink className="text-link" to="/futures">Future worlds</NavLink> is
      what follows after: who ends up choosing the twelve once the score has
      stopped choosing, and what that does to which diseases get worked on. It
      is a near-future scenario, and it is a separate page for that reason.
    </p>
    <p>
      <strong>The study itself.</strong>{" "}
      <NavLink className="text-link" to="/findings">Findings</NavLink> and{" "}
      <NavLink className="text-link" to="/method">Method</NavLink> report the
      measurements behind sections 01 and 02 in full, with the limits of each
      claim and how it was produced.{" "}
      <NavLink className="text-link" to="/data">Data</NavLink> is the working
      half: all {summary.total} held-out L858R compounds, sortable and
      filterable, with every ChEMBL compound, assay and source-publication
      identifier linked, and a CSV export of whatever you have filtered to.
      Start there to check a specific compound rather than read the argument.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/background">Background →</NavLink>
      <NavLink to="/futures">Future worlds →</NavLink>
      <NavLink to="/findings">Findings →</NavLink>
      <NavLink to="/method">Method →</NavLink>
      <NavLink to="/data">Data →</NavLink>
      <a href="https://github.com/kaylenzheng02/EGFR-inhibitor"
        target="_blank" rel="noreferrer">Source ↗</a>
    </nav>
  </main>;
}

/* === Future worlds ========================================================
   The near-future half, and the only page on the site that argues past its
   own measurements. That is why it is a page: on the overview it needed a
   framing block to announce where the evidence stopped, and three separate
   in-text markers to keep announcing it. A route says it once, in the running
   head, and the reader knows what they opened.

   Nothing here is derived from the export except through the overview's
   sections, which are linked rather than restated. The general-EGFR literals
   (164, 320) are pinned by analysis.test.ts against the export on disk.
   ========================================================================= */

function FuturesPage({ summary }: { summary: Summary }) {
  return <main className="paper">
    <p className="running-head">
      Future worlds · Near-future scenario · Not measured
    </p>
    <h1>Who chooses the twelve once the score has stopped choosing</h1>

    <p className="lede">
      The measurements stop at a 164-way tie. The decision does not. This is
      what moves into the space the score leaves, and what it does to which
      diseases get worked on.
    </p>

    <div className="notice">
      <p>
        <b>This page is speculation, and rests on three measured results.</b>{" "}
        The model beats a constant guess by{" "}
        <N>{summary.model - summary.majority}</N> compounds; it produces a
        164-way tie at its highest score; and it is least reliable about the
        chemistry least like what it was trained on.{" "}
        <NavLink className="text-link" to="/">The overview</NavLink> derives all
        three, and <NavLink className="text-link" to="/findings">Findings</NavLink>{" "}
        gives each its uncertainty. Everything below extends past them.
      </p>
    </div>

    <SectionMark ordinal="01" title="Monday morning" id="scenario" />

    <p>
      A researcher opens her dashboard. Overnight the integrated system has
      worked through 8,000 candidates and classified about 200 as promising. Her
      lab can test twelve. Before committing weeks of work to the first twelve
      names on the screen, she wants to know what earned these compounds their
      scores, and how often a ranking like this has been right.
    </p>

    <p>
      The second question has an answer, and it is not the one the interface
      implies. The first has no answer at all, because her top twelve is twelve
      names pulled from a 164-way tie. She is not being given a ranking. She is
      being given a shortlist that looks like one, and the difference is
      invisible unless somebody builds an interface that admits it.
    </p>

    <SectionMark ordinal="02" title="What fills the gap" id="gap" />

    <p>
      A tie of 164 does not stop a decision being made. Twelve compounds still
      get tested on Monday. The score simply stops being what decides, and
      something else moves into the space it leaves: chemical diversity, so each
      experiment teaches more; cost and convenience; what the lab already
      believes, because a confirming result is easier to publish; or expected
      commercial return. Nothing in the score distinguishes between these. All
      four produce twelve compounds from the same tie, all equally consistent
      with the model's output.
    </p>

    <p>
      Say two candidates reach the dashboard. One has a high score and targets a
      common cancer. The other scores lower and targets a rare cancer with
      almost no existing options. The system recommends the first: stronger
      computational evidence, greater commercial potential. The second is
      deprioritised.
    </p>

    <p>
      The recommendation is not wrong on its own terms — the first candidate
      does have more supporting data. But the measurements say why it has more:
      the model is most confident about chemistry resembling compounds already
      published, and compounds get published when someone funded the work.
      Common diseases attract funding, funding produces measurements,
      measurements produce confidence, and that confidence is then presented as
      a scientific reason to fund the common disease again. The rare-disease
      candidate scores lower partly <i>because</i> it has been neglected. No one
      in that loop has to make a mistake; it only needs confidence to be
      mistaken for evidence.
    </p>

    <SectionMark ordinal="03" title="The two questions" id="questions" />

    <p>
      <b>Will AI-driven discovery make healthcare more accessible?</b> Partly,
      and not automatically. The measured upside is real: 29 inactives
      identified is 29 slots a lab does not waste, and cheaper triage lowers the
      cost of asking a question, which helps small labs more than large ones.
      But the same measurements point the other way — a tool most reliable where
      the record is densest, deployed to decide what gets funded, concentrates
      attention rather than spreading it. Access is not a property of the model.
      It depends on whether the record it learns from is broadened on purpose.
    </p>

    <p>
      <b>Should profitability influence which diseases get funded?</b> It
      already does, so the sharper question is whether it should be allowed to
      operate <i>through</i> a confidence score, where it stops being visible as
      a value judgement. That has a defensible answer of no, and it does not
      require settling the larger funding argument. A lab that picks the
      common-cancer candidate for commercial reasons has made a decision it can
      be held to. A system that surfaces the same candidate as higher-scoring
      has made the same decision while presenting it as a measurement. The
      disguise is the part worth refusing.
    </p>

    <SectionMark ordinal="→" title="Back to the evidence" />
    <p>
      None of this is a reason not to build the tool. The overview's section 03
      lists what one has to do before it is trusted with twelve slots, and all
      five are things this page's failure modes ask for: print the baseline,
      show the ties, report the distance, keep the ground truth traceable, and
      keep what was measured apart from what was estimated.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/">Overview →</NavLink>
      <NavLink to="/findings">Findings →</NavLink>
      <NavLink to="/data">Data →</NavLink>
    </nav>
  </main>;
}

/* === Findings (paper half) ================================================ */

function FindingsPage({ data, summary }: { data: Enriched[]; summary: Summary }) {
  const margin = summary.model - summary.majority;

  return <main className="paper">
    <p className="running-head">Findings · {summary.total} held-out compounds</p>
    <h1>What the model adds, and where it stops</h1>
    <p className="lede">
      Four measurements on the frozen L858R test set, each compared against the
      baseline it has to beat.
    </p>

    <SectionMark ordinal="01" title="The margin over guessing" />
    <p>
      The model classifies <N>{summary.model}</N> of <N>{summary.total}</N>{" "}
      compounds correctly. Predicting “active” for every compound classifies{" "}
      <N>{summary.majority}</N> correctly, because <N>{summary.activeTotal}</N>{" "}
      of the held-out compounds are active. The margin is{" "}
      <N accent>{margin}</N> compounds.
    </p>
    <p>
      A second baseline needs no model at all: give each compound the activity
      label of the training compound it most resembles. On this test set that
      lookup scores <N>{summary.lookup}</N> — below the constant guess, so here
      the forest does beat a label copy. On the larger 320-compound
      general-EGFR model it does not: the lookup reaches 95.0% against the
      forest's 95.6%, two compounds out of 320.
    </p>

    <table className="data-table wide">
      <caption>
        <b>Table 1</b>
        Each predictor on the same {summary.total} compounds. The two baselines
        require no trained model; the lookup requires no scoring function and so
        produces no ranking.
      </caption>
      <thead>
        <tr>
          <th scope="col">Predictor</th>
          <th scope="col" className="numeric">Correct</th>
          <th scope="col" className="numeric">Accuracy</th>
          <th scope="col" className="numeric">Ranks</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Predict active for everything</th>
          <td className="numeric">{summary.majority}/{summary.total}</td>
          <td className="numeric">{percent(summary.majority, summary.total)}</td>
          <td className="numeric">No</td>
        </tr>
        <tr>
          <th scope="row">Copy the nearest compound's label</th>
          <td className="numeric">{summary.lookup}/{summary.total}</td>
          <td className="numeric">{percent(summary.lookup, summary.total)}</td>
          <td className="numeric">No</td>
        </tr>
        <tr className="is-highlight">
          <th scope="row">Random forest</th>
          <td className="numeric">{summary.model}/{summary.total}</td>
          <td className="numeric">{percent(summary.model, summary.total)}</td>
          <td className="numeric">Yes</td>
        </tr>
      </tbody>
    </table>

    <p>
      The two predictors disagree on only <N>{summary.disagreements}</N>{" "}
      compounds. Where the model and a one-line lookup agree this closely, the
      accuracy figure is largely a statement about the test set's structural
      overlap with training, not about what was learned. Those{" "}
      {summary.disagreements} compounds are filterable in{" "}
      <NavLink className="text-link" to="/data">Data</NavLink>.
    </p>

    <SectionMark ordinal="02" title="Rank order is mostly not the model's" />
    <p>
      These <N>{summary.total}</N> compounds take only{" "}
      <N>{summary.distinctScores}</N> distinct scores at two decimal places.{" "}
      <N>{summary.tied}</N> of them share a score with at least one other
      compound, and the largest single group holds{" "}
      <N accent>{summary.largestTie}</N>. Inside a tie, position comes from the
      sort tie-breaker — here the ChEMBL identifier — and not from the model.
    </p>

    <figure className="figure">
      <TieChart data={data} summary={summary} />
      <figcaption>
        <b>Figure 2</b>
        Compounds per distinct score, ordered from the highest score on the
        left. Any “top N” drawn from this ranking inherits the tie-breaker: the
        boundary of a shortlist usually falls inside one of these bars rather
        than between them.
      </figcaption>
    </figure>

    <SectionMark ordinal="03" title="Errors concentrate in the minority class" />
    <p>
      The model recovers <N>{summary.activeRecall}</N> of{" "}
      <N>{summary.activeTotal}</N> active compounds but only{" "}
      <N accent>{summary.inactiveRecall}</N> of <N>{summary.inactiveTotal}</N>{" "}
      inactive ones. It is far better at agreeing that a compound is active
      than at ruling one out. The gap between per-class recall is significant
      on both targets — <N>p = 1.2e-06</N> for L858R and{" "}
      <N>p = 3.1e-10</N> for general EGFR, by Fisher's exact test.
    </p>

    <table className="data-table wide">
      <caption>
        <b>Table 2</b>
        Predicted against measured labels. With only {summary.inactiveTotal}{" "}
        held-out inactive compounds, one error moves inactive recall by{" "}
        {(100 / summary.inactiveTotal).toFixed(0)} percentage points, so this
        column is fragile.
      </caption>
      <thead>
        <tr>
          <th scope="col">Measured</th>
          <th scope="col" className="numeric">Predicted inactive</th>
          <th scope="col" className="numeric">Predicted active</th>
          <th scope="col" className="numeric">Recall</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Inactive</th>
          <td className="numeric">{summary.inactiveRecall}</td>
          <td className="numeric">{summary.falseActive}</td>
          <td className="numeric">{percent(summary.inactiveRecall, summary.inactiveTotal)}</td>
        </tr>
        <tr>
          <th scope="row">Active</th>
          <td className="numeric">{summary.falseInactive}</td>
          <td className="numeric">{summary.activeRecall}</td>
          <td className="numeric">{percent(summary.activeRecall, summary.activeTotal)}</td>
        </tr>
      </tbody>
    </table>

    <SectionMark ordinal="04" title="Distance from the training set" />
    <p>
      Each compound's distance is the Tanimoto similarity of its closest
      training compound on Morgan fingerprints. The median across this test set
      is <N>{summary.medianNearest.toFixed(3)}</N>: the scaffold-grouped split
      separates scaffolds, but it does not separate chemical similarity. Most
      held-out compounds still have a close structural relative in training.
    </p>

    <figure className="figure">
      <BandChart data={data} />
      <figcaption>
        <b>Figure 3</b>
        Overall accuracy and inactive compounds correctly identified, by
        distance band. Accuracy tracks band composition rather than difficulty,
        which is why the two series are shown together: the middle band looks
        worst largely because it holds proportionally more inactive compounds.
      </figcaption>
    </figure>

    <p>
      Whether the class gap widens with distance is <em>not</em> established.
      An apparent threshold at Tanimoto 0.70 in this {summary.total}-compound
      test set reached <N>p = 0.033</N> across three tested splits, but it did
      not replicate on the general model's 41 held-out inactive compounds,
      where the equivalent tests give <N>p = 0.398</N>, <N>0.694</N> and{" "}
      <N>0.730</N>. With three splits tested, the Bonferroni-corrected
      threshold is 0.017, and the L858R result does not clear it either. It
      should be read as noise.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/data">Work with the data →</NavLink>
      <NavLink to="/method">Method →</NavLink>
    </nav>
  </main>;
}

/* === Data (application half) ============================================== */

type SortKey = "rank" | "id" | "score" | "nearest" | "ic50" | "measured" | "predicted";

const SORT_LABELS: Record<SortKey, string> = {
  rank: "#", id: "Compound", score: "Score", nearest: "Nearest",
  ic50: "IC50", measured: "Measured", predicted: "Predicted",
};

/** The file's text is built in analysis.ts; this is only the download. */
function exportCsv(rows: Enriched[]) {
  const blob = new Blob([buildCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `egfrank-l858r-${rows.length}-compounds.csv`;
  // Firefox has historically ignored click() on a link outside the document,
  // and revoking the URL in the same tick can race the download, so the link
  // is attached, clicked, and cleaned up once the browser has had the frame.
  link.style.display = "none";
  document.body.append(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 0);
}

/** navigator.clipboard only exists in a secure context, so it is absent over
 *  plain http — which is how this gets demonstrated on a LAN. Falling back to
 *  a hidden selection and the legacy copy command covers that, and a failure
 *  says so rather than looking like a button that does nothing. */
async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Permission denied or no focus; try the legacy path before giving up.
    }
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;top:-100vh;opacity:0";
  document.body.append(field);
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  return copied;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);

  return <button className="copy-button" aria-label={`Copy ${label}`}
    onClick={() => { void copyText(value).then(ok => setState(ok ? "copied" : "failed")); }}>
    <span aria-live="polite">
      {state === "copied" ? "copied" : state === "failed" ? "select it" : "copy"}
    </span>
  </button>;
}

/** Depictions are separate files under public/data/structures rather than
 *  data URIs in the export, so only the rows on screen fetch one. */
function structureUrl(file: string) {
  return `${import.meta.env.BASE_URL}data/${file}`;
}

function ChemblLinks({ kind, ids }: { kind: "compound" | "assay" | "document"; ids: string[] }) {
  return <span className="id-list">
    {ids.map(id => <a key={id} href={chemblUrl(kind, id)} target="_blank" rel="noreferrer">
      {id}
    </a>)}
  </span>;
}

/* === Compound map =========================================================
   The 66 held-out compounds as a plain two-dimensional scatter that forms
   itself and then holds still. It is a figure, not an instrument: hovering a
   compound reads it and clicking one opens its row in the register below,
   which is where a reader does anything with the data.

   It used to be a three-dimensional plot over a t-SNE floor, and the reason
   it is not any more is the project's own honesty rule. Two of those three
   dimensions carried no measurement, and the one that did — the score — was
   the hardest to read, because perspective projects equal heights to unequal
   screen positions. The perspective had to be weakened to half a realistic
   value to stop tie groups spreading across 25 pixels. A figure fighting its
   own projection to show its only measurement is the wrong figure.

   BOTH AXES ARE MEASUREMENTS now, which is the whole point:

   - ACROSS is Tanimoto similarity between Morgan fingerprints, from this
     compound to the closest one the model trained on. The full 0 to 1 range
     is drawn even though nothing falls below 0.29, because the empty left
     third is itself a finding: the scaffold-grouped split separated
     scaffolds and did not separate chemistry.
   - UP is the model's activity score, zero-based.
   - The faint vertical rules are the band edges analyze_distance.py uses, so
     this figure and Figure 3 on Findings cut the data the same way.
   - The dashed horizontal line is the twelve-slot cut, at the score where it
     actually falls. Compounds tied on it sit exactly on the line.

   What it no longer draws: the t-SNE layout, and the nearest-neighbour links.
   The links are redundant here — the across axis already states each
   compound's nearest-neighbour similarity as a number, which is what the line
   weight was encoding.

   Ties read as horizontal rows, joined by a hairline so that "these are the
   same score" is visible rather than inferred. The connector is not a second
   encoding: it joins points that are equal on the vertical axis. */

const MAP = {
  width: 820, height: 440,
  left: 54, right: 20, top: 24, bottom: 58,
};
const PLOT = {
  w: MAP.width - MAP.left - MAP.right,
  h: MAP.height - MAP.top - MAP.bottom,
};

/* Sweep then rise: dots arrive left to right, each growing from the baseline
   to its score, so the figure forms the way the frontispiece does and then
   stops. Nothing moves after FORM_TOTAL. */
const FORM = { sweep: 460, rise: 620 };
const FORM_TOTAL = FORM.sweep + FORM.rise;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const easeOut = (value: number) => 1 - (1 - value) ** 3;

const TICKS = [0, 0.25, 0.5, 0.75, 1];
/** The band edges in BANDS, which come from analyze_distance.py. */
const BAND_EDGES = [0.55, 0.7];

function CompoundMap({ data, shown, picked, onPick }: {
  data: Enriched[]; shown: Set<string>; picked: string; onPick: (id: string) => void;
}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [elapsed, setElapsed] = useState(reduceMotion ? FORM_TOTAL : 0);
  const [hoverId, setHoverId] = useState("");

  useEffect(() => {
    if (reduceMotion) return;
    let raf = 0;
    const start = performance.now();
    const run = (now: number) => {
      const time = now - start;
      setElapsed(Math.min(time, FORM_TOTAL));
      if (time < FORM_TOTAL) raf = requestAnimationFrame(run);
    };
    raf = requestAnimationFrame(run);
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion]);

  /* The field the compounds form out of, standing in for the frontispiece.
     Memoised as an element so React skips the whole subtree on every frame
     instead of reconciling a thousand unchanged circles. */
  const halftone = useMemo(() => {
    const dots: { key: string; x: number; y: number; r: number }[] = [];
    const step = 18;
    for (let y = step / 2; y < MAP.height; y += step) {
      for (let x = step / 2; x < MAP.width; x += step) {
        const field =
          Math.sin(x * 0.028 + y * 0.013) * Math.cos(y * 0.031 - x * 0.009)
          + 0.5 * Math.sin((x + y) * 0.018);
        dots.push({ key: `${x}-${y}`, x, y, r: 1 + Math.max(0, field) * 2.5 });
      }
    }
    return <g className="map-field">
      {dots.map(dot => <circle key={dot.key} cx={dot.x} cy={dot.y} r={dot.r} />)}
    </g>;
  }, []);

  const counts = useMemo(() => ({
    active: data.filter(node => node.label === "active").length,
    inactive: data.filter(node => node.label === "inactive").length,
    wrong: data.filter(node => node.predictedLabel !== node.label).length,
  }), [data]);

  // Shared with the register, so the line and every row's explanation agree.
  const cut = useMemo(() => twelveSlotCut(data), [data]);

  /* Compounds sharing a score, so each tie can be drawn as the row it is.
     Keyed on the same two-decimal string enrich counts ties by. */
  const tieRows = useMemo(() => {
    const byScore = new Map<string, Enriched[]>();
    for (const node of data) {
      const key = node.score.toFixed(2);
      byScore.set(key, [...(byScore.get(key) ?? []), node]);
    }
    return [...byScore.entries()]
      .filter(([, group]) => group.length > 1)
      .map(([key, group]) => ({ key, group }));
  }, [data]);

  /* "What is this dot" is the question the picture creates and cannot answer,
     so pointing at one reads it and clicking one opens its row in the
     register below. A click also pins the readout, which is the only way this
     works on a touch screen, where there is no hover to begin with. */
  const activeId = hoverId || picked;
  const hovered = data.find(node => node.id === activeId) ?? null;
  const standing = hovered ? standingOf(hovered, cut) : null;

  const fieldOpacity = 1 - clamp((elapsed - 220) / 520, 0, 1);
  const lateOpacity = clamp((elapsed - FORM.sweep) / FORM.rise, 0, 1);

  const atX = (similarity: number) => MAP.left + similarity * PLOT.w;
  const atY = (score: number) => MAP.top + (1 - score) * PLOT.h;

  /* During the formation a dot grows from the baseline to its score, keyed to
     its own position across, so the figure fills left to right. */
  const riseOf = (node: Enriched) => {
    const delay = node.nearest.similarity * FORM.sweep;
    const grown = easeOut(clamp((elapsed - delay) / FORM.rise, 0, 1));
    return atY(node.score * grown);
  };

  const hoveredAt = hovered
    ? { x: atX(hovered.nearest.similarity), y: riseOf(hovered) }
    : null;

  return <figure className="map-figure">
    {/* Said once, in plain words, before any of the vocabulary. Someone who
        reads only this still reads the picture correctly. */}
    <p className="map-lede">
      Every dot is a compound the lab has measured and the model never saw.{" "}
      <b>Up is the model's score. Across is how much it resembles something
      the model trained on.</b> The dashed line is the {SLOTS} slots the lab
      actually has. Point at a compound to read it, or{" "}
      <b>click it to open its row below</b>.
    </p>

    <div className="map-frame">
    <svg className="map" viewBox={`0 0 ${MAP.width} ${MAP.height}`} role="img"
      aria-label={`Scatter plot of ${data.length} held-out compounds. Across is Tanimoto similarity to the nearest training compound, up is the model's activity score. A dashed line marks where the ${SLOTS} testing slots run out${cut ? `, at score ${cut.key}, with ${cut.above} compounds above it and ${cut.tied} tied on it` : ""}. The register below holds the same data as a table.`}>

      {fieldOpacity > 0.001 && <g style={{ opacity: fieldOpacity }}>{halftone}</g>}

      {/* Horizontal rules at the score ticks. */}
      <g className="map-grid">
        {TICKS.map(tick => <line key={tick}
          x1={MAP.left} y1={atY(tick)} x2={MAP.left + PLOT.w} y2={atY(tick)} />)}
      </g>

      {/* The band edges, so this figure and Figure 3 cut the data alike. The
          labels sit just above the axis: no compound scores below 0.28, so
          the bottom strip is the one place in the plot nothing occupies. */}
      <g className="map-bands" style={{ opacity: lateOpacity }}>
        {BAND_EDGES.map(edge => <g key={edge}>
          <line x1={atX(edge)} y1={MAP.top} x2={atX(edge)} y2={atY(0)} />
          <text x={atX(edge) + 4} y={atY(0) - 6}>band {edge.toFixed(2)}</text>
        </g>)}
      </g>

      {/* Both axes, both labelled, both zero-based. */}
      <g className="map-axis">
        <line x1={MAP.left} y1={MAP.top} x2={MAP.left} y2={atY(0)} />
        <line x1={MAP.left} y1={atY(0)} x2={MAP.left + PLOT.w} y2={atY(0)} />
        {TICKS.map(tick => <text key={`y${tick}`} className="tick-label"
          x={MAP.left - 8} y={atY(tick) + 3} textAnchor="end">
          {tick.toFixed(2)}
        </text>)}
        {TICKS.map(tick => <text key={`x${tick}`} className="tick-label"
          x={atX(tick)} y={atY(0) + 16} textAnchor="middle">
          {tick.toFixed(2)}
        </text>)}
        <text className="axis-title" x={MAP.left} y={MAP.top - 10}>
          model score ↑
        </text>
        <text className="axis-title" x={MAP.left + PLOT.w} y={atY(0) + 34}
          textAnchor="end">
          similarity to nearest training compound →
        </text>
      </g>

      {/* Each tie as the row it is: a hairline joining points that are equal
          on the vertical axis. Not a second encoding — it states equality,
          which is the one thing the eye has to be helped to see here. */}
      <g className="map-ties" style={{ opacity: lateOpacity }}>
        {tieRows.map(({ key, group }) => {
          const xs = group.map(node => atX(node.nearest.similarity));
          const y = atY(group[0].score);
          const atCut = cut && group[0].score === cut.score;
          return <line key={key} className={atCut ? "is-cut" : ""}
            x1={Math.min(...xs)} y1={y} x2={Math.max(...xs)} y2={y} />;
        })}
      </g>

      {/* The twelve-slot line, at the score where it actually falls. */}
      {cut && <g className="map-cut" style={{ opacity: lateOpacity }}>
        <line x1={MAP.left} y1={atY(cut.score)}
          x2={MAP.left + PLOT.w} y2={atY(cut.score)} />
        {/* Left end, not right: the cut falls high on the score axis, and at
            the right end the label would sit among the top-scoring dots.
            Nothing is less than 0.29 similar to training, so the left margin
            of the plot is empty at every height. */}
        <text x={MAP.left + 6} y={atY(cut.score) - 8}>
          the {SLOTS} slots run out at {cut.key}
        </text>
      </g>}

      {/* A dropline to each axis from the compound being read, so its two
          values can be found on the scales rather than estimated. */}
      {hovered && hoveredAt && <g className="map-drop">
        <line x1={hoveredAt.x} y1={hoveredAt.y} x2={hoveredAt.x} y2={atY(0)} />
        <line x1={hoveredAt.x} y1={hoveredAt.y} x2={MAP.left} y2={hoveredAt.y} />
      </g>}

      <g className="map-nodes">
        {data.map(node => {
          const classes = ["map-node", `is-${node.label}`];
          if (node.predictedLabel !== node.label) classes.push("is-wrong");
          if (!shown.has(node.id)) classes.push("is-dim");
          // The row the cut passes through, marked permanently rather than on
          // hover: without it the reader has to be told the line is standing
          // on seven compounds instead of seeing it.
          if (cut && node.score === cut.score) classes.push("is-tied");
          if (hovered && node.id !== hovered.id
            && node.score === hovered.score) classes.push("is-peer");
          if (node.id === activeId) classes.push("is-current");
          if (node.id === picked) classes.push("is-picked");
          return <g key={node.id} className={classes.join(" ")}
            transform={`translate(${atX(node.nearest.similarity)} ${riseOf(node)})`}>
            <circle className="ring" r={11} />
            <circle className="dot" r={6} />
            {/* The click target, well clear of the dot so a small one is
                still catchable, and a button rather than decoration because
                it opens the compound's row below. */}
            <circle className="hit" r={14}
              role="button" tabIndex={0}
              aria-label={`${node.id}, score ${node.score.toFixed(2)}, measured ${node.label}. Open its row in the register.`}
              onPointerEnter={() => setHoverId(node.id)}
              onPointerLeave={() => setHoverId("")}
              onFocus={() => setHoverId(node.id)}
              onBlur={() => setHoverId("")}
              onClick={() => onPick(node.id)}
              onKeyDown={event => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onPick(node.id);
              }} />
          </g>;
        })}
      </g>

      {/* The key, drawn in the picture rather than described in the caption
          below it. Bottom left, which no compound reaches: nothing is less
          than 0.29 similar to training and nothing scores below 0.28. */}
      <g className="map-key" transform={`translate(${MAP.left + 14} ${atY(0) - 76})`}>
        <rect x={-10} y={-16} width={198} height={74} />
        <g>
          <circle className="dot" r={5} />
          <text x={16} y={4}>measured active ({counts.active})</text>
        </g>
        <g transform="translate(0 22)">
          <circle className="dot is-hollow" r={5} />
          <text x={16} y={4}>measured inactive ({counts.inactive})</text>
        </g>
        <g transform="translate(0 44)">
          <circle className="ring" r={8} />
          <circle className="dot" r={5} />
          <text x={16} y={4}>model was wrong ({counts.wrong})</text>
        </g>
      </g>
    </svg>

    {/* The popup is HTML over the SVG rather than drawn inside it, so the type
        is the page's own and the lines wrap. It is placed as a percentage of
        the viewBox, which needs no measuring of the rendered element, and it
        flips side near the edges so it is never clipped. pointer-events are
        off, or it would steal the hover that opened it. */}
    {hovered && hoveredAt && <div className="map-pop" role="tooltip"
      style={{
        left: `${(hoveredAt.x / MAP.width) * 100}%`,
        top: `${(hoveredAt.y / MAP.height) * 100}%`,
        transform: `translate(${hoveredAt.x > MAP.width * 0.62 ? "calc(-100% - 14px)" : "14px"}, ${hoveredAt.y < MAP.height * 0.34 ? "12px" : "calc(-100% - 12px)"})`,
      }}>
      <p className="map-pop-id">{hovered.id}</p>
      <dl>
        <div><dt>rank</dt><dd>{hovered.rank} of {data.length}</dd></div>
        <div><dt>score</dt><dd>{hovered.score.toFixed(2)}</dd></div>
        <div><dt>ties</dt><dd>
          {hovered.tieCount > 1
            ? `${hovered.tieCount} compounds share this score`
            : "no other compound at this score"}
        </dd></div>
        <div><dt>measured</dt><dd>
          {hovered.label} · IC50 {formatIC50(hovered)}
        </dd></div>
        <div><dt>model said</dt><dd>
          {hovered.predictedLabel}
          {hovered.predictedLabel !== hovered.label && <b> — wrong</b>}
        </dd></div>
        <div><dt>nearest in training</dt><dd>
          {hovered.nearest.similarity.toFixed(3)} · {hovered.nearest.id}
        </dd></div>
      </dl>
      {standing && <p className={`map-pop-stand is-${standing.kind}`}>
        {standing.sentence}
      </p>}
      <p className="map-pop-hint">
        {hovered.id === picked ? "open below" : "click to open its row"}
      </p>
    </div>}
    </div>

    {/* What the lede does not say, and only what it does not say. */}
    <figcaption>
      <b>Compound map</b>
      <strong>Both axes are measurements</strong>, which is why both carry a
      zero-based scale. The empty left third is not a gap in the figure: no
      held-out compound is less than 0.29 similar to a training compound, so
      the scaffold split separated scaffolds without separating chemistry.
      The faint rules are the distance bands Figure 3 on Findings uses.{" "}
      {cut && <>Compounds sharing a score are joined, and the {cut.tied} on
      the dashed line are competing for {cut.slots} places that the sort
      settles by ChEMBL identifier. </>}
      Filters dim rather than hide.
    </figcaption>
  </figure>;
}


function DataPage({ data, summary }: { data: Enriched[]; summary: Summary }) {
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState("all");
  const [agreement, setAgreement] = useState("all");
  const [measured, setMeasured] = useState("all");
  const [band, setBand] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "rank", dir: 1 });
  const [openId, setOpenId] = useState("");
  const [mapOpen, setMapOpen] = useState(false);

  const bandTest = (BANDS.find(item => item.key === band) ?? BANDS[0]).test;
  // One definition of the twelve-slot line for the map's plane and every
  // row's explanation of why it is or is not inside it.
  const cut = useMemo(() => twelveSlotCut(data), [data]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = data.filter(item => {
      if (!bandTest(item.nearest.similarity)) return false;
      if (outcome === "correct" && item.predictedLabel !== item.label) return false;
      if (outcome === "wrong" && item.predictedLabel === item.label) return false;
      const agrees = item.nearest.label === item.predictedLabel;
      if (agreement === "agree" && !agrees) return false;
      if (agreement === "disagree" && agrees) return false;
      if (measured !== "all" && item.label !== measured) return false;
      if (needle && !(
        item.id.toLowerCase().includes(needle) ||
        item.smiles.toLowerCase().includes(needle) ||
        item.scaffold.toLowerCase().includes(needle) ||
        item.assayIds.some(id => id.toLowerCase().includes(needle)) ||
        item.documentIds.some(id => id.toLowerCase().includes(needle))
      )) return false;
      return true;
    });

    const compare = (a: Enriched, b: Enriched) => {
      switch (sort.key) {
        case "id": return a.id.localeCompare(b.id);
        case "score": return a.score - b.score;
        case "nearest": return a.nearest.similarity - b.nearest.similarity;
        case "ic50": return a.low - b.low;
        case "measured": return a.label.localeCompare(b.label);
        case "predicted": return a.predictedLabel.localeCompare(b.predictedLabel);
        default: return a.rank - b.rank;
      }
    };
    // Rank is the stable fallback so equal keys never reorder arbitrarily.
    return rows.sort((a, b) => compare(a, b) * sort.dir || a.rank - b.rank);
  }, [data, query, outcome, agreement, measured, sort, bandTest]);

  const shownIds = useMemo(() => new Set(filtered.map(item => item.id)), [filtered]);

  const toggleSort = (key: SortKey) => setSort(current =>
    current.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: 1 });

  const ariaSort = (key: SortKey) =>
    sort.key !== key ? "none" : sort.dir === 1 ? "ascending" : "descending";

  const reset = () => {
    setQuery(""); setOutcome("all"); setAgreement("all");
    setMeasured("all"); setBand("all");
  };

  /* Clicking a dot on the map opens that compound's row. The filters dim
     rather than hide on the map, so a clicked compound can be one the filters
     have excluded from the table — in that case the filters are cleared,
     because scrolling to a row that is not rendered would look broken. */
  const pickFromMap = (id: string) => {
    if (!shownIds.has(id)) reset();
    setOpenId(id);
    // After the row has been rendered and expanded, not before.
    window.requestAnimationFrame(() => {
      document.getElementById(`compound-${id}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  };
  const filtersOn = query !== "" || outcome !== "all" || agreement !== "all"
    || measured !== "all" || band !== "all";

  return <main className="bench">
    <div className="bench-head">
      <div>
        <p className="running-head">
          Dataset · frozen L858R test partition · {summary.total} compounds
        </p>
        <h1>Compound register</h1>
      </div>
      {/* Three, in words a reader of this page can act on. "compounds" was
          the same number as the running head directly above it; "vs lookup"
          and "median sim." were terms of art explained nowhere here, and
          both are still available — one as a filter with its own count, the
          other on Findings, where there is room to say what it means. */}
      <dl className="bench-stats">
        <div><dt>model errors</dt><dd>{summary.errors}</dd></div>
        <div><dt>measured inactive</dt><dd>{summary.inactiveTotal}</dd></div>
        {cut && <div>
          <dt>tied at the cut</dt><dd>{cut.tied}</dd>
        </div>}
      </dl>
    </div>

    <p className="bench-note">
      Every held-out compound, with its measured IC50, the frozen model's score
      and prediction, and the ChEMBL records behind each label. Each row also
      says whether it made the {SLOTS} slots the lab has — open one to read
      what decided that. Filter and sort, then export exactly what you see.
    </p>

    <div className="controls">
      <label className="control grow">
        <span>Search</span>
        <input value={query} onChange={event => setQuery(event.target.value)}
          placeholder="chembl id, smiles, scaffold, assay, document" />
      </label>
      <label className="control">
        <span>Outcome</span>
        <select value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="all">all</option>
          <option value="wrong">model wrong ({summary.errors})</option>
          <option value="correct">model correct ({summary.model})</option>
        </select>
      </label>
      <label className="control">
        <span>vs lookup</span>
        <select value={agreement} onChange={event => setAgreement(event.target.value)}>
          <option value="all">all</option>
          <option value="disagree">disagree ({summary.disagreements})</option>
          <option value="agree">agree ({summary.total - summary.disagreements})</option>
        </select>
      </label>
      <label className="control">
        <span>Measured</span>
        <select value={measured} onChange={event => setMeasured(event.target.value)}>
          <option value="all">all</option>
          <option value="active">active ({summary.activeTotal})</option>
          <option value="inactive">inactive ({summary.inactiveTotal})</option>
        </select>
      </label>
      <label className="control">
        <span>Nearest sim.</span>
        <select value={band} onChange={event => setBand(event.target.value)}>
          {BANDS.map(item => <option key={item.key} value={item.key}>
            {item.key === "all" ? "all" : item.label}
          </option>)}
        </select>
      </label>
    </div>

    <div className="result-bar">
      <div className="result-actions">
        {filtersOn && <button className="link-button" onClick={reset}>clear filters</button>}
        <button className="map-button" aria-expanded={mapOpen}
          onClick={() => setMapOpen(open => !open)}>
          {mapOpen ? "Hide compound map" : "View compound map"}
        </button>
        <button className="export-button" disabled={filtered.length === 0}
          onClick={() => exportCsv(filtered)}>
          Export {filtered.length} rows as CSV ↓
        </button>
      </div>
    </div>

    {/* Mounted only while open, so the settling animation runs each time it is
        opened rather than once per page load. */}
    {mapOpen && <CompoundMap data={data} shown={shownIds}
      picked={openId} onPick={pickFromMap} />}

    {filtered.length === 0
      ? <p className="empty-state" role="status">
          No compound matches these filters.{" "}
          <button className="link-button" onClick={reset}>Clear them</button>
        </p>
      : <table className="register">
          <thead>
            <tr>
              {(["rank", "id", "score", "nearest", "ic50", "measured", "predicted"] as SortKey[])
                .map(key => <th key={key} scope="col" aria-sort={ariaSort(key)}
                  className={["score", "nearest", "ic50", "rank"].includes(key) ? "numeric" : ""}>
                  <button onClick={() => toggleSort(key)}>
                    {SORT_LABELS[key]}
                    <i aria-hidden="true">{sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : "·"}</i>
                  </button>
                </th>)}
            </tr>
          </thead>
          {filtered.map(candidate => <CompoundRow key={candidate.id}
            candidate={candidate} cut={cut}
            open={openId === candidate.id} setOpen={setOpenId} />)}
        </table>}

    <p className="bench-foot">
      A compound counts as active only when every eligible IC50 measurement
      was at or below 1,000 nM, and{" "}
      {data.filter(item => item.evidenceGrade === "C").length} of {summary.total}{" "}
      labels here rest on a single measurement — open a row and follow the
      source before relying on one. Scores are activity estimates, not
      calibrated probabilities. To score compounds of your own, run{" "}
      <code>src/egfrank/predict_l858r.py --input candidates.csv</code> against
      the saved model; the browser does not compute fingerprints.
    </p>
  </main>;
}

function CompoundRow({ candidate, cut, open, setOpen }: {
  candidate: Enriched; cut: Cut | null;
  open: boolean; setOpen: (id: string) => void;
}) {
  const correct = candidate.predictedLabel === candidate.label;
  const disagrees = candidate.nearest.label !== candidate.predictedLabel;
  const standing = standingOf(candidate, cut);

  return <tbody id={`compound-${candidate.id}`}
    className={open ? "compound is-open" : "compound"}>
    <tr className="summary-row">
      <td className="numeric"><span className="rank">{candidate.rank}</span></td>
      <td>
        <div className="identity">
          <img src={structureUrl(candidate.structure)} width={280} height={180}
            loading="lazy" decoding="async"
            alt={`Structure depiction of ${candidate.id}`} />
          <div>
            <button className="row-open" aria-expanded={open}
              onClick={() => setOpen(open ? "" : candidate.id)}>
              {candidate.id}
            </button>
            {/* Whether it made the twelve is the decision the whole project
                is about, so it is the one thing the collapsed row says about
                a compound beyond its numbers. The tie count it replaced is
                still in the score column's tie note and in the panel. */}
            {standing && <span className={`slot-note is-${standing.kind}`}>
              {standing.short}
              {candidate.tieCount > 1
                && <i> · tied with {candidate.tieCount - 1} at {candidate.score.toFixed(2)}</i>}
            </span>}
          </div>
        </div>
      </td>
      <td className="numeric mono-cell">{candidate.score.toFixed(2)}</td>
      <td className="numeric">
        <span className="neighbour">{candidate.nearest.similarity.toFixed(2)}</span>
        {disagrees && <span className="flag">vs lookup</span>}
      </td>
      <td className="numeric mono-cell">{formatIC50(candidate)}</td>
      <td>
        <span className={`verdict ${candidate.label}`}>{candidate.label}</span>
      </td>
      <td>
        <span className={correct ? "verdict-plain" : "verdict-plain is-wrong"}>
          {candidate.predictedLabel}
          {!correct && <i aria-label="model was wrong"> wrong</i>}
        </span>
      </td>
    </tr>

    {open && <tr className="detail-row">
      <td colSpan={7}>
        <div className="detail-panel">
          {/* Why this compound was or was not chosen: one sentence carrying
              its own numbers, first, because with twelve slots that is the
              question the row was opened to ask. */}
          {standing && <p className={`choice is-${standing.kind}`}>
            {standing.sentence}
            {standing.cost && <b> {standing.cost}</b>}
          </p>}

          {/* Four blocks used to sit here that the collapsed row already
              shows: the model's score and prediction, the measured label and
              IC50, a standing paragraph repeated from the page note below the
              table, and the full analogue list. What is left is what the row
              cannot say — where the label comes from, and how to check it. */}
          <dl>
            <dt>Evidence</dt>
            <dd>
              {candidate.measurements} eligible IC50{" "}
              measurement{candidate.measurements === 1 ? "" : "s"}
              {candidate.measurements === 1
                ? " — one paper, so nothing corroborates it"
                : ", which agree on the 1,000 nM cutoff"}
            </dd>

            <dt>Nearest match</dt>
            <dd>
              {candidate.nearest.similarity.toFixed(2)} similar to{" "}
              <a href={chemblUrl("compound", candidate.nearest.id)}
                target="_blank" rel="noreferrer">{candidate.nearest.id}</a>{" "}
              in training, which is {candidate.nearest.label}
              {disagrees ? " — so a plain lookup would disagree" : ""}
            </dd>

            <dt>Check it</dt>
            <dd className="sources">
              <ChemblLinks kind="compound" ids={[candidate.id]} />
              <ChemblLinks kind="assay" ids={candidate.assayIds} />
              <ChemblLinks kind="document" ids={candidate.documentIds} />
              <span className="sources-note">compound · assay · paper</span>
            </dd>

            <dt>SMILES</dt>
            <dd className="smiles">
              {candidate.smiles}
              <CopyButton value={candidate.smiles} label={`SMILES of ${candidate.id}`} />
            </dd>
          </dl>
        </div>
      </td>
    </tr>}
  </tbody>;
}

/* === Method (paper half) ================================================== */

const definitions = [
  {
    term: "EGFR",
    body: "A receptor protein in the signalling pathways that control cell growth, division and survival. Changes in the EGFR gene can disrupt that signalling and contribute to cancer-cell growth.",
    link: { href: "https://www.cancer.gov/publications/dictionaries/cancer-terms/def/egfr", label: "NCI definition ↗" },
  },
  {
    term: "L858R",
    body: "An activating mutation in exon 21 of EGFR. The name describes a change at position 858 of the protein, where leucine is replaced by arginine. The change affects the kinase region that EGFR inhibitors target.",
  },
  {
    term: "Why it matters in NSCLC",
    body: "L858R appears in tumours from some people with non-small cell lung cancer, and approved EGFR-targeted treatments specifically include tumours carrying the exon 21 L858R mutation.",
    link: { href: "https://www.fda.gov/drugs/cancer-approvals/fda-approves-osimertinib-chemotherapy-egfr-mutated-non-small-cell-lung-cancer", label: "FDA treatment context ↗" },
  },
  {
    term: "What is being measured",
    body: "Biochemical IC50 inhibition of single-mutant EGFR L858R, and how much a structure-based model contributes to ranking compounds for it over the baselines any model has to beat. Not patient response, tumour response, safety, selectivity or clinical effectiveness.",
  },
];

const stages = [
  {
    title: "Data",
    action: "Start from a dated ChEMBL snapshot and fix one question: biochemical inhibition of human EGFR carrying L858R.",
    decision: "Keep the source traceable; separate other mutations, cellular experiments and measurement types.",
    output: "A reproducible source dataset with compound, assay and document links preserved.",
    script: "fetch_data.py · review_mutant_assays.py",
  },
  {
    title: "Validation",
    action: "Review eligible experiments, group measurements by compound, and check structures, values and label consistency.",
    decision: "Call a compound active only when every eligible result was at or below 1,000 nM.",
    output: "329 validated compounds — 281 active, 48 inactive.",
    script: "validate_l858r_dataset.py",
  },
  {
    title: "Split and training",
    action: "Keep chemically related compounds together, freeze the test set, and compare models using grouped training-only validation.",
    decision: "Select the class-balanced random forest without touching the held-out compounds.",
    output: "263 training compounds and a saved, checksummed model.",
    script: "split_data.py · train.py",
  },
  {
    title: "Evaluation",
    action: "Score the held-out compounds once with the frozen model, alongside both baselines.",
    decision: "Report the margin over each baseline, the class-specific errors and the score ties — not overall accuracy alone.",
    output: "58 of 66 correct, against 56 for predicting active every time.",
    script: "evaluate.py · analyze_distance.py",
  },
];

function MethodPage({ summary }: { summary: Summary }) {
  return <main className="paper">
    <p className="running-head">Method · frozen split, checksummed model</p>
    <h1>From source data to a tested model</h1>
    <p className="lede">
      What the target is, what the numbers describe, and the four stages that
      produced them.
    </p>

    <SectionMark ordinal="01" title="The target" />
    <dl className="definitions">
      {definitions.map(item => <div key={item.term}>
        <dt>{item.term}</dt>
        <dd>
          {item.body}
          {item.link && <>
            <br />
            <a className="text-link" href={item.link.href}
              target="_blank" rel="noreferrer">{item.link.label}</a>
          </>}
        </dd>
      </div>)}
    </dl>

    <SectionMark ordinal="02" title="Procedure" />
    <p>
      The test set was frozen before model selection and scored once. Training
      inputs and the saved model are recorded by SHA-256 checksum, and
      evaluation verifies them before it runs.
    </p>

    <table className="data-table wide">
      <caption>
        <b>Table 3</b>
        The four stages, the decision that constrained each one, what it
        produced, and the scripts that do it under <code>src/egfrank/</code>.
      </caption>
      <thead>
        <tr>
          <th scope="col">Stage</th>
          <th scope="col">Decision</th>
          <th scope="col">Output</th>
        </tr>
      </thead>
      <tbody>
        {stages.map((stage, index) => <tr key={stage.title}>
          <th scope="row">
            <span className="rank">{String(index + 1).padStart(2, "0")}</span>{" "}
            {stage.title}
            <span className="tie-note">{stage.action}</span>
            <code>{stage.script}</code>
          </th>
          <td>{stage.decision}</td>
          <td>{stage.output}</td>
        </tr>)}
      </tbody>
    </table>

    <SectionMark ordinal="03" title="What this cannot support" />
    <p>
      The held-out set holds <N>{summary.total}</N> compounds, of which{" "}
      <N>{summary.inactiveTotal}</N> are inactive. Any statement about inactive
      recall rests on those {summary.inactiveTotal} compounds, and one
      additional error would move it by{" "}
      {(100 / summary.inactiveTotal).toFixed(0)} percentage points. Scores are
      the model's activity estimates and have not been calibrated as
      probabilities. A prospective candidate library would need its own overlap
      review against both the training and test compounds before these numbers
      meant anything about it.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/data">Work with the data →</NavLink>
      <a className="download-inline"
        href={`${import.meta.env.BASE_URL}methodology.md`} download>
        Full methodology (Markdown) ↓
      </a>
    </nav>
  </main>;
}

export default App;
