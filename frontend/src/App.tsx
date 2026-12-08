import { useEffect, useMemo, useRef, useState } from "react";
import {
  HashRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate,
} from "react-router-dom";
import type { Candidate } from "./types";
import {
  BANDS, buildCsv, chemblUrl, enrich, formatIC50, percent, summarise,
} from "./analysis";
import type { Enriched, Summary } from "./analysis";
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
      x="3" y={3 + index * 10} height="6" rx="0.5"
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
      <nav aria-label="Main navigation">
        <NavLink to="/findings">Findings</NavLink>
        <NavLink to="/method">Method</NavLink>
        <NavLink to="/data">Data</NavLink>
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
          <Route path="/findings" element={<FindingsPage data={data} summary={summary} />} />
          <Route path="/method" element={<MethodPage summary={summary} />} />
          {/* The scenarios were briefly their own page before moving to the
              overview, where they belong. Anything already linking to
              /futures lands on them rather than on a 404. */}
          <Route path="/futures" element={<Navigate to="/" replace />} />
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

/* === Home =================================================================
   The overview IS the project. The scenario it was designed around is the
   allocation problem — a screening run flags 200 promising compounds and the
   lab can test twelve — so that is the headline, and the benchmark appears as
   the evidence that decides whether a ranking can answer it.

   The ordering is deliberate. Measurement comes first (01, 02), because a
   scenario opening on speculation has nothing holding it down. The rule about
   where measurement stops is stated before any of it, because the project's
   own finding is about confidence outrunning evidence.

   Numbers from the loaded L858R export are derived through `summary`. The
   general-EGFR figures (320 compounds, the 164-way tie) are written as
   literals because that export is not loaded on this page — analysis.test.ts
   reads it off disk and pins them, so they cannot drift unnoticed.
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

    <div className="notice">
      <p>
        <b>Where measurement stops.</b> Sections 01 and 02 are measured and
        reproducible: published ChEMBL measurements, a model trained and frozen
        before the test set was touched, every figure derived from the export
        and pinned by a test. Sections 03 to 06 are a near-future scenario, and
        say so where they extend past the evidence. The split is the point — a
        project about confidence outrunning evidence does not get to
        extrapolate quietly.
      </p>
    </div>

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
        held-out compounds for the single mutant, with verified provenance and
        graded evidence. The forest is correct {summary.model} times, a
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

    <SectionMark ordinal="03" title="Monday morning" id="scenario" />

    <p className="speculative-mark">Near-future scenario from here.</p>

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

    <SectionMark ordinal="04" title="What fills the gap" id="gap" />

    <p className="speculative-mark">Near-future scenario from here.</p>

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

    <SectionMark ordinal="05" title="The two questions" id="questions" />

    <p className="speculative-mark">Near-future scenario from here.</p>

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

    <SectionMark ordinal="06" title="What this asks of the tool" id="asks" />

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

    <SectionMark ordinal="→" title="The evidence" />
    <p>
      <strong>Findings and Method</strong> report the measurements behind
      sections 01 and 02 in full, with the limits of each claim and how it was
      produced. <strong>Data</strong> is the working half: all {summary.total}{" "}
      held-out L858R compounds, sortable and filterable, with every ChEMBL
      compound, assay and source-publication identifier linked, and a CSV export
      of whatever you have filtered to. Start there to check a specific compound
      rather than read the argument.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/findings">Findings →</NavLink>
      <NavLink to="/method">Method →</NavLink>
      <NavLink to="/data">Data →</NavLink>
      <a href="https://github.com/kaylenzheng02/EGFR-inhibitor"
        target="_blank" rel="noreferrer">Source ↗</a>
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
   The same 66 compounds as a rotatable, zoomable three-dimensional scatter.

   WHAT EACH DIRECTION MEANS, because this is the whole reason the view is
   defensible:

   - HEIGHT is the model's activity score. A measurement, with a labelled,
     zero-based axis and ticks. Rotating to a side view is the point of the
     whole thing: compounds that share a score sit at exactly one height, so
     the ties stop being a number in a caption and become a visible shelf.
   - The FLOOR is the seeded t-SNE in the export. Layout only. t-SNE keeps
     which compounds are near each other and destroys everything else:
     cluster sizes and the gaps between clusters are artifacts of the method.
     So the floor carries no axis and no ticks, because there is no quantity
     there to tick.
   - EDGES are nearest-neighbour Tanimoto similarity on Morgan fingerprints,
     which is measured. Line weight is that number.

   Labelling the score axis and deliberately NOT labelling the floor is the
   honest arrangement: the reader can see which directions are claims.

   The view forms the way the frontispiece does. A halftone dot field fills
   the frame, the compounds rise out of it to their scores in a sweep across
   the plane, the field fades, and the links draw in once everything has
   landed. Positions have to be projected every frame, so this is a
   requestAnimationFrame loop rather than a CSS transition.

   Controls follow the molecular-viewer convention a researcher already has
   in their hands from PyMOL or ChimeraX: drag orbits, scroll zooms,
   shift-drag pans. Everything also has a button, because nobody should have
   to guess a gesture to see the data. */

const MAP = {
  width: 820, height: 520,
  scale: 258, cx: 410, cy: 268,
  floor: -0.5, // model-space height of the t-SNE plane
};

/* Stagger, rise, then links. The sweep is keyed to a compound's floor
   position, so the formation reads as a wave crossing the plane. */
const FORM = { sweep: 420, rise: 900, links: 520 };
const FORM_TOTAL = FORM.sweep + FORM.rise + FORM.links;

type Camera = {
  yaw: number; pitch: number; zoom: number; panX: number; panY: number;
};

const HOME: Camera = { yaw: -0.62, pitch: 0.42, zoom: 1, panX: 0, panY: 0 };
const ANGLES = {
  quarter: { yaw: -0.62, pitch: 0.42 },
  side: { yaw: -0.1, pitch: 0.035 },
  top: { yaw: 0, pitch: 1.5 },
};
const ZOOM = { min: 0.7, max: 4.5, step: 1.32 };

/** The scenario the whole project is built on: the screen flags far more
 *  candidates than the lab can run, and twelve is what it can run. */
const SLOTS = 12;

/* Milliseconds the tour spends gliding between two beats' angles. */
const TOUR_MOVE = 1300;
const easeInOut = (value: number) =>
  value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const easeOut = (value: number) => 1 - (1 - value) ** 3;

/** Pitch is bounded to just under a square top-down view, and pan only to the
 *  room zooming actually adds, so the cloud can never be thrown out of the
 *  frame and lost with no way back except the reset button. */
function clampCamera(camera: Camera): Camera {
  const zoom = clamp(camera.zoom, ZOOM.min, ZOOM.max);
  // Math.max guards the zoomed-out case: below 1 the added room is negative,
  // which would invert the clamp and pin the view hard to one side.
  const reach = 40 + 260 * Math.max(0, zoom - 1);
  return {
    yaw: camera.yaw,
    pitch: clamp(camera.pitch, -0.12, 1.5),
    zoom,
    panX: clamp(camera.panX, -reach, reach),
    panY: clamp(camera.panY, -reach, reach),
  };
}

/** Yaw about the vertical axis, then pitch towards the viewer, then a weak
 *  perspective divide, then zoom and pan in screen units.
 *  `toward` is positive for points nearer the camera.
 *
 *  The perspective is deliberately slight. Perspective projects equal heights
 *  to unequal screen positions, which is exactly the error the side view
 *  exists to avoid: at a realistic 0.24 the worst tie group spread 25 screen
 *  pixels and stopped looking like one shelf. At 0.12 it is under 5. The depth
 *  cue moved into `size` instead, which is honest because every compound is
 *  drawn the same size — the radius encodes nothing, so letting it grow
 *  towards the viewer costs no accuracy. */
function project(px: number, py: number, pz: number, camera: Camera) {
  const cosYaw = Math.cos(camera.yaw), sinYaw = Math.sin(camera.yaw);
  const rx = px * cosYaw - pz * sinYaw;
  const rz = px * sinYaw + pz * cosYaw;
  const cosPitch = Math.cos(camera.pitch), sinPitch = Math.sin(camera.pitch);
  const ry = py * cosPitch - rz * sinPitch;
  const toward = py * sinPitch + rz * cosPitch;
  const persp = 1 / (1 - toward * 0.12);
  const scale = MAP.scale * camera.zoom * persp;
  return {
    x: MAP.cx + camera.panX + rx * scale,
    y: MAP.cy + camera.panY - ry * scale,
    toward,
    // Zoom scales the dots too, but at a fraction of the rate, so zooming in
    // separates a crowded shelf instead of inflating it into one blob.
    size: (1 + toward * 0.34) * (1 + (camera.zoom - 1) * 0.3),
  };
}

const SCORE_TICKS = [0, 0.25, 0.5, 0.75, 1];
const FLOOR_DIVISIONS = 6;

function CompoundMap({ data, shown, selectedId, onSelect }: {
  data: Enriched[];
  shown: Set<string>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [elapsed, setElapsed] = useState(reduceMotion ? FORM_TOTAL : 0);
  const [userCamera, setUserCamera] = useState<Camera>(HOME);
  const [hoverId, setHoverId] = useState("");
  const [engaged, setEngaged] = useState(false);
  const [plane, setPlane] = useState(true);
  const [tour, setTour] = useState<{ start: number; from: Camera } | null>(null);
  const [tourTime, setTourTime] = useState(0);
  const frame = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{
    id: number; x: number; y: number; mode: "orbit" | "pan";
    units: number; from: Camera; moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (reduceMotion) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const time = now - start;
      setElapsed(Math.min(time, FORM_TOTAL));
      if (time < FORM_TOTAL) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion]);

  /* Wheel zoom is bound natively because React routes wheel through a passive
     listener, where preventDefault does nothing.

     It only takes the wheel once the map has been clicked or focused, or when
     the gesture is already a zoom — a trackpad pinch arrives as a wheel event
     with ctrlKey set. This sits in the middle of a long register, and a map
     that swallows the scroll wheel on the way past is a map that traps the
     reader. */
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!engaged && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setUserCamera(current => clampCamera({
        ...current,
        zoom: current.zoom * Math.exp(-event.deltaY * 0.0022),
      }));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [engaged]);

  /* The field the compounds come out of. Two interfering sine systems stand
     in for the frontispiece's reaction-diffusion field: the same banded
     blotches of a halftone, without running a simulation for two seconds of
     decoration. Memoised as an element so React skips the whole subtree on
     every animation frame instead of reconciling 1,300 unchanged circles. */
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

  const edges = useMemo(() => {
    const byExportIndex = new Map(data.map(node => [node.exportIndex, node]));
    const seen = new Set<string>();
    const list: { key: string; a: Enriched; b: Enriched; similarity: number }[] = [];
    for (const node of data) {
      node.neighbors.forEach((target, position) => {
        const other = byExportIndex.get(target);
        if (!other || other.id === node.id) return;
        const key = [node.id, other.id].sort().join(" ");
        if (seen.has(key)) return;
        seen.add(key);
        list.push({
          key, a: node, b: other,
          similarity: node.neighborSimilarities[position],
        });
      });
    }
    return list;
  }, [data]);

  const counts = useMemo(() => ({
    active: data.filter(node => node.label === "active").length,
    inactive: data.filter(node => node.label === "inactive").length,
    wrong: data.filter(node => node.predictedLabel !== node.label).length,
  }), [data]);

  /* Where the twelve-slot line falls. enrich has already sorted by score with
     the ChEMBL identifier as the tie-break, which is exactly the point: the
     compounds at the cut are separated by their accession numbers and not by
     the model. Derived rather than written down, so a retrain moves the
     plane instead of leaving a false one drawn. */
  const cut = useMemo(() => {
    if (data.length < SLOTS) return null;
    const score = data[SLOTS - 1].score;
    const above = data.filter(node => node.score > score).length;
    const level = data.filter(node => node.score === score);
    return {
      score, above, tied: level.length, slots: SLOTS - above,
      key: score.toFixed(2),
    };
  }, [data]);

  /* The tour. Off by default: the map opens as the instrument it is, and this
     is for a reader meeting the argument for the first time. Beat 4 is the
     reason it exists - the cut passing through a shelf is the whole project
     in one frame. Every number in the copy comes from `cut`. */
  const beats = useMemo(() => cut ? [
    {
      camera: { ...ANGLES.top, zoom: 1 }, hold: 3400, plane: false, shelf: false,
      text: `${data.length} compounds the lab has already measured and the model never saw. Where they sit is layout, not a measurement.`,
    },
    {
      camera: { ...ANGLES.quarter, zoom: 1 }, hold: 2900, plane: false, shelf: false,
      text: "Height is the model's score. Nothing else about this picture is a measurement.",
    },
    {
      camera: { ...ANGLES.side, zoom: 1 }, hold: 3900, plane: false, shelf: true,
      text: `${cut.tied} of them stand at exactly ${cut.key} — one shelf, one height. The model cannot tell them apart.`,
    },
    {
      camera: { ...ANGLES.side, zoom: 1.5 }, hold: 4900, plane: true, shelf: true,
      text: `The lab can test ${SLOTS}. ${cut.above} compounds are clearly above the line. ${cut.tied} are tied for the last ${cut.slots}, and the tie-break is alphabetical by ChEMBL identifier.`,
    },
    {
      camera: { ...ANGLES.quarter, zoom: 1 }, hold: 2000, plane: true, shelf: false,
      text: "Drag it. Click a compound to open its record below.",
    },
  ] : [], [cut, data.length]);

  const tourTotal = beats.reduce((sum, beat) => sum + TOUR_MOVE + beat.hold, 0);

  /* Which beat is showing, and where the camera sits between the previous
     beat's angle and this one's. Derived during render rather than pushed
     into state, so the tour cannot fight the user's own camera. */
  const stage = (() => {
    if (!tour || !beats.length) return null;
    let at = 0;
    for (let index = 0; index < beats.length; index += 1) {
      const span = TOUR_MOVE + beats[index].hold;
      if (tourTime < at + span || index === beats.length - 1) {
        const from = index === 0
          ? tour.from
          : { ...beats[index - 1].camera, panX: 0, panY: 0 };
        const to = beats[index].camera;
        const into = clamp((tourTime - at) / TOUR_MOVE, 0, 1);
        // Reduced motion gets the beats without the glide between them.
        const mix = reduceMotion ? 1 : easeInOut(into);
        return {
          index, beat: beats[index],
          camera: {
            yaw: from.yaw + (to.yaw - from.yaw) * mix,
            pitch: from.pitch + (to.pitch - from.pitch) * mix,
            zoom: from.zoom + (to.zoom - from.zoom) * mix,
            panX: from.panX * (1 - mix),
            panY: from.panY * (1 - mix),
          } as Camera,
        };
      }
      at += span;
    }
    return null;
  })();

  const camera = stage ? stage.camera : userCamera;
  const showPlane = stage ? stage.beat.plane : plane;

  /* The tour's clock. It finishes by handing its final camera to the user, so
     control comes back without the view jumping. */
  useEffect(() => {
    if (!tour) return;
    let raf = 0;
    const step = (now: number) => {
      const time = now - tour.start;
      if (time >= tourTotal) {
        setUserCamera(clampCamera({ ...beats[beats.length - 1].camera, panX: 0, panY: 0 }));
        setTour(null);
        return;
      }
      setTourTime(time);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [tour, tourTotal, beats]);

  const currentId = hoverId || selectedId;
  const current = data.find(node => node.id === currentId);
  // Pointing at a compound lights everything at its score, which is the
  // finding: the shelf it stands on is usually not one compound wide.
  const tieKey = stage
    ? (stage.beat.shelf && cut ? cut.key : "")
    : current ? current.score.toFixed(2) : "";

  const fieldOpacity = 1 - clamp((elapsed - 260) / 560, 0, 1);
  const linkOpacity = clamp((elapsed - FORM.sweep - FORM.rise) / FORM.links, 0, 1);

  /* Model space: the floor is x,z in -0.5..0.5 from the t-SNE, height is the
     score lifted so 0 sits on the floor. During the formation the height is
     scaled by this compound's own progress, so it grows out of the plane. */
  const heightOf = (node: Enriched) => {
    const delay = node.x * FORM.sweep;
    const grown = easeOut(clamp((elapsed - delay) / FORM.rise, 0, 1));
    return MAP.floor + node.score * grown;
  };
  const screenOf = (node: Enriched) =>
    project(node.x - 0.5, heightOf(node), node.y - 0.5, camera);
  const floorOf = (node: Enriched) =>
    project(node.x - 0.5, MAP.floor, node.y - 0.5, camera);

  // Painter's algorithm: far first, so near compounds sit on top of the ones
  // behind them and the cloud reads as having depth.
  const painted = data
    .map(node => ({ node, point: screenOf(node), foot: floorOf(node) }))
    .sort((a, b) => a.point.toward - b.point.toward);

  /* The score axis is pinned to whichever floor corner is currently furthest
     left on screen, so rotating never buries the one labelled axis inside the
     cloud. */
  const corners: [number, number][] = [[-0.5, -0.5], [-0.5, 0.5], [0.5, -0.5], [0.5, 0.5]];
  const axisCorner = corners
    .map(([px, pz]) => ({ px, pz, at: project(px, MAP.floor, pz, camera) }))
    .reduce((best, item) => (item.at.x < best.at.x ? item : best));
  const axisTop = project(axisCorner.px, MAP.floor + 1, axisCorner.pz, camera);

  /* The cut drawn as a quad on the plane at its own score. */
  const cutRing = cut
    ? ([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as [number, number][])
        .map(([px, pz]) => project(px, MAP.floor + cut.score, pz, camera))
    : [];
  const cutLabel = cutRing.length
    ? cutRing.reduce((best, point) => (point.x < best.x ? point : best))
    : null;

  const startTour = () => {
    setPlane(true);
    setTourTime(0);
    setTour({ start: performance.now(), from: userCamera });
  };
  /* Touching the map takes control back at once, keeping whatever angle the
     tour had reached. A tour you cannot escape is worse than no tour. */
  const stopTour = () => {
    if (!tour) return;
    if (stage) setUserCamera(clampCamera(stage.camera));
    setTour(null);
  };

  const look = (angles: { yaw: number; pitch: number }) =>
    setUserCamera(current => clampCamera({ ...current, ...angles }));
  const zoomBy = (factor: number) =>
    setUserCamera(current => clampCamera({ ...current, zoom: current.zoom * factor }));

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    stopTour();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    setEngaged(true);
    const box = event.currentTarget.getBoundingClientRect();
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      // Middle button pans too, which is the other half of the viewer habit.
      mode: event.shiftKey || event.button === 1 ? "pan" : "orbit",
      units: MAP.width / (box.width || MAP.width),
      from: camera, moved: false,
    };
  };
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const from = drag.current;
    if (!from || from.id !== event.pointerId) return;
    const dx = event.clientX - from.x, dy = event.clientY - from.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) from.moved = true;
    setUserCamera(clampCamera(from.mode === "pan"
      ? {
          ...from.from,
          panX: from.from.panX + dx * from.units,
          panY: from.from.panY + dy * from.units,
        }
      : {
          ...from.from,
          yaw: from.from.yaw + dx * 0.009,
          pitch: from.from.pitch - dy * 0.007,
        }));
  };
  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };

  /* Everything a gesture does, a key also does: arrows orbit, shift-arrows
     orbit faster, plus and minus zoom, 0 returns home. The 66 compounds are
     not themselves tab stops — the register below is the keyboard and
     screen-reader path to the same data. */
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    const step = event.shiftKey ? 0.26 : 0.09;
    const moves: Record<string, Partial<Camera>> = {
      ArrowLeft: { yaw: camera.yaw - step },
      ArrowRight: { yaw: camera.yaw + step },
      ArrowUp: { pitch: camera.pitch + step },
      ArrowDown: { pitch: camera.pitch - step },
      "+": { zoom: camera.zoom * ZOOM.step },
      "=": { zoom: camera.zoom * ZOOM.step },
      "-": { zoom: camera.zoom / ZOOM.step },
      _: { zoom: camera.zoom / ZOOM.step },
    };
    if (event.key === "0") {
      event.preventDefault();
      setUserCamera(HOME);
      return;
    }
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    setUserCamera(clampCamera({ ...camera, ...next }));
  };

  const atHome = camera.zoom === 1 && camera.panX === 0 && camera.panY === 0;

  return <figure className="map-figure">
    {/* Said once, in plain words, before any of the vocabulary. Someone who
        reads only this line should still read the picture correctly. */}
    <p className="map-lede">
      Every dot is one compound the lab has already measured but the model
      never saw. <b>Higher means the model scored it more likely active.</b>{" "}
      Compounds at the same height are identical as far as the model is
      concerned — turn the view side on and they line up as a shelf, and
      nothing in the ranking can tell them apart.
    </p>

    <div className="map-controls">
      <div className="map-views" role="group" aria-label="View">
        <button onClick={() => look(ANGLES.quarter)}>Three-quarter</button>
        <button onClick={() => look(ANGLES.side)}>Side on — read the ties</button>
        <button onClick={() => look(ANGLES.top)}>Top down — layout only</button>
        {cut && <button className={showPlane ? "is-on" : ""} aria-pressed={showPlane}
          onClick={() => setPlane(on => !on)}>The {SLOTS} slots</button>}
        {beats.length > 0 && <button className="map-tour-start"
          onClick={startTour} disabled={!!tour}>
          Take the tour ({Math.round(tourTotal / 1000)}s)
        </button>}
      </div>
      <div className="map-zoom" role="group" aria-label="Zoom">
        <button onClick={() => zoomBy(1 / ZOOM.step)} aria-label="Zoom out"
          disabled={camera.zoom <= ZOOM.min + 0.001}>−</button>
        <span aria-live="polite">{Math.round(camera.zoom * 100)}%</span>
        <button onClick={() => zoomBy(ZOOM.step)} aria-label="Zoom in"
          disabled={camera.zoom >= ZOOM.max - 0.001}>+</button>
        <button className="map-reset" onClick={() => setUserCamera(HOME)}
          disabled={atHome && camera.yaw === HOME.yaw && camera.pitch === HOME.pitch}>
          Reset
        </button>
      </div>
    </div>

    <svg ref={frame} className="map" viewBox={`0 0 ${MAP.width} ${MAP.height}`}
      role="img" tabIndex={0}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={endDrag} onPointerCancel={endDrag}
      onKeyDown={onKeyDown} onFocus={() => setEngaged(true)}
      aria-label={`Rotatable three-dimensional scatter of ${data.length} held-out compounds. Height is the model's activity score; the floor is a t-SNE layout; ${edges.length} links are nearest-neighbour Tanimoto similarities. The register below holds the same data as a table.`}>

      {fieldOpacity > 0.001 && <g style={{ opacity: fieldOpacity }}>{halftone}</g>}

      {/* The t-SNE plane. Deliberately unlabelled and unticked: there is no
          quantity along it to tick. */}
      <g className="map-floor">
        {Array.from({ length: FLOOR_DIVISIONS + 1 }, (_, index) => {
          const at = -0.5 + index / FLOOR_DIVISIONS;
          const alongX = [
            project(at, MAP.floor, -0.5, camera), project(at, MAP.floor, 0.5, camera),
          ];
          const alongZ = [
            project(-0.5, MAP.floor, at, camera), project(0.5, MAP.floor, at, camera),
          ];
          return <g key={index}>
            <line x1={alongX[0].x} y1={alongX[0].y} x2={alongX[1].x} y2={alongX[1].y} />
            <line x1={alongZ[0].x} y1={alongZ[0].y} x2={alongZ[1].x} y2={alongZ[1].y} />
          </g>;
        })}
      </g>

      {/* The one labelled axis. */}
      <g className="map-axis">
        <line x1={axisCorner.at.x} y1={axisCorner.at.y} x2={axisTop.x} y2={axisTop.y} />
        {SCORE_TICKS.map(tick => {
          const at = project(axisCorner.px, MAP.floor + tick, axisCorner.pz, camera);
          return <g key={tick}>
            <line className="tick" x1={at.x - 5} y1={at.y} x2={at.x} y2={at.y} />
            <text x={at.x - 9} y={at.y + 3} textAnchor="end">{tick.toFixed(2)}</text>
          </g>;
        })}
        <text className="axis-title" x={axisTop.x - 9} y={axisTop.y - 10} textAnchor="end">
          model score ↑
        </text>
      </g>

      {/* A footprint on the plane under every compound. Without it a dot in
          mid-air is ambiguous: height and floor position trade off against
          each other under rotation, and the eye cannot separate them. */}
      {/* The twelve-slot line, at the height where it actually falls. The cut
          passes through a shelf rather than between two of them, which is the
          argument the whole project makes, in one plane. */}
      {showPlane && cut && cutLabel && <g className="map-cut"
        style={{ opacity: linkOpacity }}>
        <polygon points={cutRing.map(point => `${point.x},${point.y}`).join(" ")} />
        <text x={cutLabel.x + 7} y={cutLabel.y - 7}>
          the {SLOTS} slots · score {cut.key}
        </text>
      </g>}

      <g className="map-feet" style={{ opacity: linkOpacity }}>
        {painted.map(({ node, foot, point }) =>
          <circle key={node.id} cx={foot.x} cy={foot.y} r={1.6 * point.size}
            className={shown.has(node.id) ? "" : "is-dim"} />)}
      </g>

      <g className="map-edges" style={{ opacity: linkOpacity }}>
        {edges.map(edge => {
          const from = screenOf(edge.a), to = screenOf(edge.b);
          const lit = shown.has(edge.a.id) && shown.has(edge.b.id);
          return <line key={edge.key} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
            className={lit ? "edge" : "edge is-dim"}
            strokeWidth={0.4 + edge.similarity * 1.5}
            style={{ opacity: lit ? 0.12 + edge.similarity * 0.4 : 0.05 }} />;
        })}
      </g>

      {/* A full-height drop line for the compound being read, so its own
          height is unambiguous even mid-rotation. */}
      {current && <line className="map-drop"
        x1={screenOf(current).x} y1={screenOf(current).y}
        x2={floorOf(current).x} y2={floorOf(current).y}
        style={{ opacity: linkOpacity }} />}

      <g className="map-nodes">
        {painted.map(({ node, point }) => {
          const classes = ["map-node", `is-${node.label}`];
          if (node.predictedLabel !== node.label) classes.push("is-wrong");
          if (!shown.has(node.id)) classes.push("is-dim");
          if (node.id === currentId) classes.push("is-current");
          else if (tieKey && node.score.toFixed(2) === tieKey) classes.push("is-tied");
          return <g key={node.id} className={classes.join(" ")}
            transform={`translate(${point.x} ${point.y})`}>
            <title>
              {node.id} · score {node.score.toFixed(2)} · measured {node.label}
              {node.predictedLabel !== node.label ? " · model wrong" : ""}
            </title>
            <circle className="ring" r={9 * point.size} />
            <circle className="dot" r={5 * point.size} />
            <circle className="hit" r={13 * point.size}
              onPointerEnter={() => { if (!stage) setHoverId(node.id); }}
              onPointerLeave={() => setHoverId("")}
              onClick={() => { if (!drag.current?.moved) onSelect(node.id); }} />
          </g>;
        })}
      </g>

      {/* The key, drawn in the picture rather than described in the caption
          below it. Pinned to the frame, so zooming and rotating never move
          it or push it off the edge. */}
      <g className="map-key" transform={`translate(${MAP.width - 196} 26)`}>
        <rect x={-12} y={-18} width={208} height={92} rx={2} />
        <g transform="translate(0 0)">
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
        <g transform="translate(0 64)">
          <line className="edge" x1={-6} y1={0} x2={8} y2={0} strokeWidth={1.6} />
          <text x={16} y={4}>similarity link</text>
        </g>
      </g>
    </svg>

    <p className="map-hint">
      Drag to rotate · shift-drag to pan · scroll to zoom once the map has
      focus, or pinch · arrows, <kbd>+</kbd>, <kbd>−</kbd> and <kbd>0</kbd>{" "}
      when focused
    </p>

    {stage && <div className="map-tour" role="status">
      <p>{stage.beat.text}</p>
      <div className="map-tour-foot">
        <span>{stage.index + 1} / {beats.length}</span>
        <button onClick={stopTour}>Skip →</button>
      </div>
    </div>}

    {!stage && <p className="map-readout" aria-live="polite">
      {current
        ? <>
            <b>{current.id}</b>
            <span className="sep">·</span>score {current.score.toFixed(2)}
            <span className="sep">·</span>
            {current.tieCount > 1
              ? <i>sharing this height with {current.tieCount - 1} others</i>
              : "the only compound at this height"}
            <span className="sep">·</span>measured {current.label}
            <span className="sep">·</span>model said {current.predictedLabel}
            {current.predictedLabel !== current.label && <i> (wrong)</i>}
            <span className="sep">·</span>
            nearest training compound {current.nearest.similarity.toFixed(3)}
          </>
        : "Point at a compound to read it and light up everything at its score. Click to open its row below."}
    </p>}

    <figcaption>
      <b>Compound map</b>
      The {data.length} held-out compounds in three dimensions.{" "}
      <strong>Height is the model's activity score</strong> — a measurement, on
      the labelled zero-based axis. Turn the view side on and the ties become
      what they are: a shelf of compounds at one height, which no amount of
      ranking can order. <strong>The floor is not a measurement</strong> and
      carries no axis for that reason: it is the seeded t-SNE from the export,
      which preserves which compounds are near each other and makes cluster
      sizes and the gaps between clusters artifacts of the method. The{" "}
      {edges.length} links are nearest-neighbour Tanimoto similarity on Morgan
      fingerprints, with line weight showing that similarity.{" "}
      {cut && <>The horizontal plane is the twelve-slot line: at score{" "}
      {cut.key}, where the {SLOTS}th-ranked compound sits. {cut.above} compounds
      are above it outright and {cut.tied} are tied on it for the remaining{" "}
      {cut.slots} slots, which the sort settles by ChEMBL identifier. </>}
      Filters dim rather than hide. The register below carries the same data as a table,
      which is the keyboard and screen-reader path to it.
    </figcaption>
  </figure>;
}

function DataPage({ data, summary }: { data: Enriched[]; summary: Summary }) {
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState("all");
  const [agreement, setAgreement] = useState("all");
  const [measured, setMeasured] = useState("all");
  const [band, setBand] = useState("all");
  const [grade, setGrade] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "rank", dir: 1 });
  const [openId, setOpenId] = useState("");
  const [mapOpen, setMapOpen] = useState(false);

  const grades = useMemo(
    () => [...new Set(data.map(item => item.evidenceGrade))].sort(),
    [data]);

  const bandTest = (BANDS.find(item => item.key === band) ?? BANDS[0]).test;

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
      if (grade !== "all" && item.evidenceGrade !== grade) return false;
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
  }, [data, query, outcome, agreement, measured, grade, sort, bandTest]);

  const shown = useMemo(() => ({
    errors: filtered.filter(item => item.predictedLabel !== item.label).length,
    disagreements: filtered.filter(item => item.nearest.label !== item.predictedLabel).length,
    inactives: filtered.filter(item => item.label === "inactive").length,
  }), [filtered]);

  const shownIds = useMemo(() => new Set(filtered.map(item => item.id)), [filtered]);

  const revealCompound = (id: string) => {
    setOpenId(id);
    window.requestAnimationFrame(() => {
      document.getElementById(`compound-${id}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  };

  const toggleSort = (key: SortKey) => setSort(current =>
    current.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: 1 });

  const ariaSort = (key: SortKey) =>
    sort.key !== key ? "none" : sort.dir === 1 ? "ascending" : "descending";

  const reset = () => {
    setQuery(""); setOutcome("all"); setAgreement("all");
    setMeasured("all"); setBand("all"); setGrade("all");
  };
  const filtersOn = query !== "" || outcome !== "all" || agreement !== "all"
    || measured !== "all" || band !== "all" || grade !== "all";

  return <main className="bench">
    <div className="bench-head">
      <div>
        <p className="running-head">
          Dataset · frozen L858R test partition · {summary.total} compounds
        </p>
        <h1>Compound register</h1>
      </div>
      <dl className="bench-stats">
        <div><dt>compounds</dt><dd>{summary.total}</dd></div>
        <div><dt>model errors</dt><dd>{summary.errors}</dd></div>
        <div><dt>vs lookup</dt><dd>{summary.disagreements}</dd></div>
        <div><dt>inactive</dt><dd>{summary.inactiveTotal}</dd></div>
        <div><dt>median sim.</dt><dd>{summary.medianNearest.toFixed(3)}</dd></div>
      </dl>
    </div>

    <p className="bench-note">
      Every held-out compound, with its measured IC50, the frozen model's score
      and prediction, its closest training compound, and links to the ChEMBL
      compound, assay and source-publication records behind each label. Filter
      and sort, then export exactly what you see. To score compounds of your
      own, run <code>src/egfrank/predict_l858r.py --input candidates.csv</code>{" "}
      locally against the saved model; the browser does not compute
      fingerprints.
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
      <label className="control">
        <span>Evidence</span>
        <select value={grade} onChange={event => setGrade(event.target.value)}>
          <option value="all">all</option>
          {grades.map(item => <option key={item} value={item}>
            grade {item} ({data.filter(row => row.evidenceGrade === item).length})
          </option>)}
        </select>
      </label>
    </div>

    <div className="result-bar">
      <p aria-live="polite">
        <strong>{filtered.length}</strong> of {summary.total} compounds
        <span className="sep">·</span>
        {shown.errors} model error{shown.errors === 1 ? "" : "s"}
        <span className="sep">·</span>
        {shown.disagreements} disagree with lookup
        <span className="sep">·</span>
        {shown.inactives} measured inactive
      </p>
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
      selectedId={openId} onSelect={revealCompound} />}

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
              <th scope="col">Provenance</th>
            </tr>
          </thead>
          {filtered.map(candidate => <CompoundRow key={candidate.id}
            candidate={candidate} open={openId === candidate.id} setOpen={setOpenId} />)}
        </table>}

    <p className="bench-foot">
      Labels follow the project's activity rule: a compound counts as active
      only when every eligible IC50 measurement was at or below 1,000 nM.{" "}
      {data.filter(item => item.evidenceGrade === "C").length} of {summary.total}{" "}
      compounds carry evidence grade C, so most labels rest on a single
      eligible measurement — follow the document link before relying on one.
      Scores are the model's activity estimates and are not calibrated
      probabilities.
    </p>
  </main>;
}

function CompoundRow({ candidate, open, setOpen }: {
  candidate: Enriched; open: boolean; setOpen: (id: string) => void;
}) {
  const correct = candidate.predictedLabel === candidate.label;
  const disagrees = candidate.nearest.label !== candidate.predictedLabel;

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
            <span className="tie-note">
              {candidate.tieCount > 1
                ? `tied with ${candidate.tieCount - 1} at ${candidate.score.toFixed(2)}`
                : "unique score"}
            </span>
          </div>
        </div>
      </td>
      <td className="numeric">
        <div className="score-cell">
          <span className="value">{candidate.score.toFixed(2)}</span>
          <span className="track" aria-hidden="true">
            <i style={{ width: `${candidate.score * 100}%` }} />
          </span>
        </div>
      </td>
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
      <td>
        <span className="prov-links">
          <a href={chemblUrl("compound", candidate.id)} target="_blank" rel="noreferrer">
            compound ↗
          </a>
          <ChemblLinks kind="document" ids={candidate.documentIds} />
        </span>
      </td>
    </tr>

    {open && <tr className="detail-row">
      <td colSpan={8}>
        <div className="detail-panel">
          <dl>
            <dt>Measured</dt>
            <dd>
              {candidate.label} · IC50 {formatIC50(candidate)} · evidence grade{" "}
              {candidate.evidenceGrade} · {candidate.measurements} eligible
              measurement{candidate.measurements === 1 ? "" : "s"}
            </dd>

            <dt>Model</dt>
            <dd>
              predicted {candidate.predictedLabel} at score{" "}
              {candidate.score.toFixed(2)} ({correct ? "correct" : "incorrect"})
            </dd>

            <dt>1-NN lookup</dt>
            <dd>
              predicts {candidate.nearest.label} from {candidate.nearest.id} at{" "}
              {candidate.nearest.similarity.toFixed(3)} Tanimoto{" "}
              ({disagrees ? "disagrees with the model" : "agrees with the model"})
            </dd>

            <dt>Compound</dt>
            <dd><ChemblLinks kind="compound" ids={[candidate.id]} /></dd>

            <dt>Assays</dt>
            <dd><ChemblLinks kind="assay" ids={candidate.assayIds} /></dd>

            <dt>Source</dt>
            <dd><ChemblLinks kind="document" ids={candidate.documentIds} /></dd>

            <dt>Analogues</dt>
            <dd className="stack">
              {candidate.trainingAnalogues.map(item => <span key={item.id}>
                <a href={chemblUrl("compound", item.id)} target="_blank" rel="noreferrer">
                  {item.id}
                </a>
                {" · "}{item.similarity.toFixed(3)}{" · "}{item.label}
                {" · training"}
              </span>)}
            </dd>

            <dt>Scaffold</dt>
            <dd className="smiles">
              {candidate.scaffold}
              <CopyButton value={candidate.scaffold} label={`scaffold of ${candidate.id}`} />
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
