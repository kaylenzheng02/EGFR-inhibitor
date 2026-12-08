import { useEffect, useMemo, useState } from "react";
import {
  HashRouter, NavLink, Route, Routes, useLocation, useNavigate,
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

/* === Figures (paper half) ================================================= */

/** Figure 1. The three baselines on a common zero-based axis. The bars are
 *  near-identical on purpose: that similarity is the finding. */
function BaselineChart({ summary }: { summary: Summary }) {
  const rows = [
    { label: "Predict active for all", value: summary.majority, model: false },
    { label: "Copy nearest label", value: summary.lookup, model: false },
    { label: "Random forest", value: summary.model, model: true },
  ];
  const width = 640, labelWidth = 168, right = 72;
  const plot = width - labelWidth - right;
  const barHeight = 24, gap = 16;
  const scale = (value: number) => (value / summary.total) * plot;
  const height = rows.length * (barHeight + gap) + 34;
  const baseline = labelWidth + scale(summary.majority);
  const modelEnd = labelWidth + scale(summary.model);
  const margin = summary.model - summary.majority;

  return <svg viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`Correct classifications out of ${summary.total}: predicting active for every compound ${summary.majority}, copying the nearest training compound's label ${summary.lookup}, the random forest ${summary.model}.`}>
    {rows.map((row, index) => {
      const y = index * (barHeight + gap);
      return <g key={row.label}>
        <text className="chart-label" x={labelWidth - 10} y={y + barHeight / 2 + 4}
          textAnchor="end">{row.label}</text>
        <rect className="bar-track" x={labelWidth} y={y} width={plot} height={barHeight} />
        <rect className={row.model ? "bar-model" : "bar-base"}
          x={labelWidth} y={y} width={scale(row.value)} height={barHeight} />
        <text className={row.model ? "chart-value accent" : "chart-value"}
          x={labelWidth + plot + 12} y={y + barHeight / 2 + 4}>
          {row.value}/{summary.total}
        </text>
      </g>;
    })}

    {/* The majority baseline carried across all three bars, so the forest's
        overhang past it is the entire visible contribution of the model. */}
    <line className="chart-rule-firm" x1={baseline} y1={-6}
      x2={baseline} y2={rows.length * (barHeight + gap) - gap + 6}
      strokeDasharray="2 3" />

    <path className="bracket" d={`M${baseline} ${height - 26}
      L${baseline} ${height - 20} L${modelEnd} ${height - 20} L${modelEnd} ${height - 26}`} />
    <text className="chart-value accent" x={modelEnd + 8} y={height - 16}>
      {margin >= 0 ? `+${margin}` : margin}
    </text>

    <line className="chart-rule" x1={labelWidth} y1={height - 34}
      x2={labelWidth + plot} y2={height - 34} />
    <text className="chart-axis" x={labelWidth} y={height - 22}>0</text>
    <text className="chart-axis" x={labelWidth + plot} y={height - 22}
      textAnchor="end">{summary.total}</text>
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

  const width = 640, height = 170, top = 14, bottom = 30;
  const plot = height - top - bottom;
  const step = (width - 26) / groups.length;
  const barWidth = Math.max(2, step - 3);
  const peak = Math.max(...groups.map(group => group.count));

  return <svg viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`${summary.total} compounds take ${summary.distinctScores} distinct scores. The largest group shares one score among ${summary.largestTie} compounds.`}>
    {[0, Math.ceil(peak / 2), peak].map(tick => {
      const y = top + plot - (tick / peak) * plot;
      return <g key={tick}>
        <line className="chart-rule" x1={26} y1={y} x2={width} y2={y} />
        <text className="chart-axis" x={20} y={y + 3} textAnchor="end">{tick}</text>
      </g>;
    })}
    {groups.map((group, index) => {
      const barH = (group.count / peak) * plot;
      return <rect key={group.score} className={group.count === peak ? "bar-model" : "bar-base"}
        x={26 + index * step + (step - barWidth) / 2} y={top + plot - barH}
        width={barWidth} height={barH} />;
    })}
    <line className="chart-rule-firm" x1={26} y1={top + plot} x2={width} y2={top + plot} />
    <text className="chart-axis" x={26} y={height - 14}>
      score {groups[0]?.score.toFixed(2)}
    </text>
    <text className="chart-axis" x={width} y={height - 14} textAnchor="end">
      {groups[groups.length - 1]?.score.toFixed(2)}
    </text>
    <text className="chart-label" x={26} y={height - 1}>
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

  const width = 640, height = 210, top = 14, bottom = 58;
  const plot = height - top - bottom;
  const slot = (width - 40) / bands.length;
  const barWidth = Math.min(96, slot * 0.46);

  return <svg viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={bands.map(band =>
      `Band ${band.label}: ${band.total} compounds, accuracy ${percent(band.right, band.total)}, ${band.inactiveRight} of ${band.inactiveTotal} inactive compounds found.`).join(" ")}>
    {[0, 50, 100].map(tick => {
      const y = top + plot - (tick / 100) * plot;
      return <g key={tick}>
        <line className="chart-rule" x1={40} y1={y} x2={width} y2={y} />
        <text className="chart-axis" x={34} y={y + 3} textAnchor="end">{tick}%</text>
      </g>;
    })}
    {bands.map((band, index) => {
      const centre = 40 + index * slot + slot / 2;
      const accH = (band.total ? band.right / band.total : 0) * plot;
      const recH = (band.inactiveTotal ? band.inactiveRight / band.inactiveTotal : 0) * plot;
      return <g key={band.label}>
        <rect className="bar-base" x={centre - barWidth - 3} y={top + plot - accH}
          width={barWidth} height={accH} />
        <text className="chart-value" x={centre - barWidth / 2 - 3}
          y={top + plot - accH - 6} textAnchor="middle">
          {percent(band.right, band.total)}
        </text>
        <rect className="bar-model" x={centre + 3} y={top + plot - recH}
          width={barWidth} height={recH} />
        <text className="chart-value accent" x={centre + barWidth / 2 + 3}
          y={top + plot - recH - 6} textAnchor="middle">
          {band.inactiveRight}/{band.inactiveTotal}
        </text>
        <text className="chart-label" x={centre} y={top + plot + 18} textAnchor="middle">
          {band.label}
        </text>
        <text className="chart-axis" x={centre} y={top + plot + 32} textAnchor="middle">
          n = {band.total}
        </text>
      </g>;
    })}
    <line className="chart-rule-firm" x1={40} y1={top + plot} x2={width} y2={top + plot} />
    <g transform={`translate(40 ${height - 8})`}>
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
        <svg viewBox="0 0 64 32" aria-hidden="true">
          <path d="M8 16 16 3h16l8 13-8 13H16L8 16Zm32 0h12l6-10M52 16l6 10" />
          <circle cx="8" cy="16" r="2.5" />
          <circle cx="58" cy="6" r="2.5" />
          <circle cx="58" cy="26" r="2.5" />
        </svg>
        EGFRank
      </NavLink>
      <nav aria-label="Main navigation">
        <NavLink to="/findings">Findings</NavLink>
        <NavLink to="/method">Method</NavLink>
        <NavLink to="/futures">Futures</NavLink>
        <NavLink to="/data">Data</NavLink>
      </nav>
    </header>

    {/* Only the reading half gets the frontispiece. The application does not
        spend 108 vertical pixels on decoration. */}
    {pathname !== "/data" && <div className="frontispiece" aria-hidden="true">
      <ascii-art piece="transverse-longitudinal" look="dots" speed="0.35" mono all />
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

/* === Home ================================================================= */

function HomePage({ summary }: { summary: Summary }) {
  const margin = summary.model - summary.majority;
  return <main className="paper">
    <p className="running-head">
      EGFRank · Single-mutant EGFR L858R · Biochemical IC50
    </p>
    <h1>How much does a structure model actually add?</h1>

    <p className="lede">
      On <N>{summary.total}</N> held-out compounds a random forest is correct{" "}
      <N>{summary.model}</N> times. Predicting “active” for every compound is
      correct <N>{summary.majority}</N> times. The model's entire contribution
      is those <N accent>{margin}</N> compounds.
    </p>

    {/* The framing belongs above the fold rather than behind a modal: a gate
        would be the one thing a reader has to dismiss before seeing what the
        project measured, and it would hide the premise from anyone who lands
        on a deep link. */}
    <div className="notice">
      <p>
        <b>This is a near-future study, in two parts.</b> The benchmark below is
        real and reproducible: published ChEMBL measurements, a model trained
        and frozen before the test set was touched, every number regenerable
        from this repository. The second part asks what that measured result
        implies about a world that expects computational models to carry drug
        discovery — and keeps the speculation on its own page, labelled, instead
        of smuggling it into the findings.
      </p>
      <p className="notice-link">
        <NavLink to="/futures">Read the scenarios →</NavLink>
      </p>
    </div>

    <p>
      That is the result this project reports. A model trained on 2,048-bit
      Morgan fingerprints of <N>263</N> compounds, selected by grouped
      cross-validation and frozen before the test set was touched, beats the
      cheapest possible guess by a margin you can count on one hand. The
      interesting work is not the accuracy figure. It is establishing what the
      figure is made of.
    </p>

    <figure className="figure">
      <BaselineChart summary={summary} />
      <figcaption>
        <b>Figure 1</b>
        Correct classifications out of {summary.total} held-out L858R compounds,
        on a common zero-based axis. The dashed line marks the always-active
        baseline. The three bars are nearly the same length, and that is the
        finding: on this test set a structure model, a label copied from the
        nearest training compound, and a constant guess all land within{" "}
        {Math.max(summary.model, summary.majority, summary.lookup)
          - Math.min(summary.model, summary.majority, summary.lookup)}{" "}
        compounds of each other.
      </figcaption>
    </figure>

    <p>
      Three measured limits follow from this. The model is close to a
      nearest-neighbour lookup. Most of its ranking is produced by the sort
      tie-breaker rather than by any score difference. And its errors fall
      almost entirely on the minority class, where a screening programme would
      most need them not to.
    </p>

    <SectionMark ordinal="→" title="Three ways in" />
    <p>
      <strong>Findings and Method</strong> report the measurements and how they
      were produced, with the figures and the limits of each claim.{" "}
      <strong>Futures</strong> is the speculative half: two 2040 scenarios that
      differ only in whether the measurement record stops being a record of what
      got published, and why the margin above is the thing that decides between
      them. <strong>Data</strong> is the working half: all {summary.total}{" "}
      held-out compounds, sortable and filterable, with every ChEMBL compound,
      assay and source-publication identifier linked, and a CSV export of
      whatever you have filtered to. Start there if you want to check a specific
      compound rather than read the argument.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/findings">Findings →</NavLink>
      <NavLink to="/method">Method →</NavLink>
      <NavLink to="/futures">Futures →</NavLink>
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

function ChemblLinks({ kind, ids }: { kind: "compound" | "assay" | "document"; ids: string[] }) {
  return <span className="id-list">
    {ids.map(id => <a key={id} href={chemblUrl(kind, id)} target="_blank" rel="noreferrer">
      {id}
    </a>)}
  </span>;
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
        <button className="export-button" disabled={filtered.length === 0}
          onClick={() => exportCsv(filtered)}>
          Export {filtered.length} rows as CSV ↓
        </button>
      </div>
    </div>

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

  return <tbody className={open ? "compound is-open" : "compound"}>
    <tr className="summary-row">
      <td className="numeric"><span className="rank">{candidate.rank}</span></td>
      <td>
        <div className="identity">
          <img src={candidate.structure} alt={`Structure depiction of ${candidate.id}`} />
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

/* === Futures (paper half) =================================================
   The forward-looking half of the project. It is kept on its own route, and
   every speculative passage is marked, because the measured finding here is
   about overclaiming: extrapolating confidently from an 87.9% that a constant
   guess nearly matches would reproduce the exact error the benchmark exists to
   detect. The rule is stated to the reader rather than assumed.
   ========================================================================= */

function FuturesPage({ summary }: { summary: Summary }) {
  const margin = summary.model - summary.majority;
  return <main className="paper">
    <p className="running-head">
      EGFRank · Near-future scenarios · Speculative
    </p>
    <h1>Two futures, 2040</h1>

    <p className="lede">
      Both of these worlds assume models keep improving. They differ in one
      thing only: whether the record those models learn from stops being a
      record of what got published.
    </p>

    <div className="notice">
      <p>
        <b>Where the measurement stops.</b> Everything on the Findings and
        Method pages is measured and reproducible from this repository. This
        page is not. It is two scenarios built on one question, and either could
        be wrong. Passages that extend past the evidence are marked{" "}
        <i>speculative</i>.
      </p>
    </div>

    <SectionMark ordinal="01" title="The diagnosis they share" id="diagnosis" />

    <p>
      On <N>{summary.total}</N> held-out compounds the random forest is correct{" "}
      <N>{summary.model}</N> times against <N>{summary.majority}</N> for
      predicting “active” for everything — a margin of{" "}
      <N accent>{margin}</N> compounds. It gives those {summary.total}{" "}
      compounds only <N>{summary.distinctScores}</N> distinct scores, leaving{" "}
      <N>{summary.tied}</N> of them tied with something else. Its accuracy is
      highest where the held-out chemistry is closest to the training set, and
      the median held-out compound sits at <N>{summary.medianNearest.toFixed(3)}</N>{" "}
      Tanimoto similarity to a compound the model has already seen.
    </p>

    <p>
      The explanation that fits all three is not an architectural one. The model
      learned from a literature that publishes what worked:{" "}
      <N>{summary.activeTotal}</N> of the {summary.total} held-out compounds are
      active, <N>{summary.inactiveRecall}</N> of {summary.inactiveTotal}{" "}
      inactives are identified correctly, and{" "}
      <N>{summary.falseActive}</N> of the <N>{summary.errors}</N> errors are
      inactive compounds called active. A classifier cannot locate a boundary it
      has only seen one side of.
    </p>

    <p>
      So the binding constraint is the measurement record — its coverage, its
      balance, and the fact that it records conclusions rather than experiments.
      That is the hinge the two scenarios turn on.
    </p>

    <SectionMark ordinal="02" title="Future A — the paper mill" id="future-a" />

    <p className="speculative-mark">Speculative from here.</p>

    <p>
      The record stays a publication record. Models get much better at the task
      they are actually set, which is predicting what a paper would report.
      Benchmark accuracy climbs past 95% and keeps climbing, validated the way
      it is now: a held-out slice of a public database, with no baseline printed
      beside it.
    </p>

    <p>
      Because accuracy tracks distance from training data, the systems become
      superb at proposing analogues of known actives. Virtual libraries reach
      billions of compounds that are all near neighbours of published
      chemistry. Scaffold novelty is reported; chemical novelty is not
      measured. False positives — the error this model already makes{" "}
      {summary.falseActive} times out of {summary.errors} — become the operating
      cost of the pipeline, absorbed quietly, never published, and therefore
      absent from the next model's training data. The loop closes on itself.
    </p>

    <p>
      Ties do not disappear in this future; they become invisible. A ranked list
      with scores to four decimal places looks decisive, and nothing in the
      interface tells a chemist that seven of its entries are one
      undifferentiated group ordered by identifier. This is not a collapse. It
      is a plateau that reads as progress, and it is the default — it needs no
      one to make a mistake, only for reporting practice to stay as it is.
    </p>

    <SectionMark ordinal="03"
      title="Future B — the negative-results commons" id="future-b" />

    <p className="speculative-mark">Speculative from here.</p>

    <p>
      The change is institutional, not architectural. Assay results are
      deposited whether or not the compound worked, because funders and journals
      require measurements rather than conclusions, and because automated assay
      platforms make recording a negative result cost about what a positive one
      costs.
    </p>

    <p>
      Models then see inactives in something like their true proportion instead
      of {summary.inactiveTotal} out of {summary.total}, and the majority-class
      baseline stops being competitive — which is the first real sign a model is
      doing work. Replication becomes ordinary, so label noise can be estimated
      rather than assumed, which puts a measurable ceiling on benchmark accuracy
      and ends the race past it. With the density of measurement known across
      chemical space, the useful output stops being a rank and becomes a pair: a
      prediction, and the distance to the nearest evidence supporting it. The
      failure mode this project had to go looking for becomes a displayed
      quantity.
    </p>

    <p>
      The hard part of Future B is not modelling. It is that negative results
      earn their authors nothing, and the work of depositing them falls on the
      people who gain least from it.
    </p>

    <SectionMark ordinal="04" title="What separates them" id="separation" />

    <table className="data-table wide">
      <caption><b>Table 1</b> The two scenarios, compared on the terms the
        measurements make available. Speculative.</caption>
      <thead>
        <tr>
          <th scope="col"></th>
          <th scope="col">Future A</th>
          <th scope="col">Future B</th>
        </tr>
      </thead>
      <tbody>
        {[
          ["What the model learns", "What gets published", "What was measured"],
          ["Majority baseline", "Still competitive", "Left behind"],
          ["Model's best region", "Near known chemistry", "Known, and reported"],
          ["Primary output", "A ranked list", "A prediction and its evidence distance"],
          ["Cost of a false positive", "Absorbed, unpublished", "Measured, fed back"],
          ["What limits progress", "Reporting practice", "Assay throughput"],
        ].map(([label, a, b]) => <tr key={label}>
          <th scope="row">{label}</th>
          <td>{a}</td>
          <td>{b}</td>
        </tr>)}
      </tbody>
    </table>

    <p>
      Nothing in that table is a breakthrough. The two futures are separated by
      whether a baseline gets printed next to a result, which is a choice about
      reporting — and the one thing a project working with {summary.total}{" "}
      compounds can actually demonstrate.
    </p>

    <SectionMark ordinal="05" title="Where this project sits" id="position" />

    <p>
      EGFRank is a small instance of the second discipline applied backwards. It
      reports the baselines beside the result, publishes the ties instead of
      hiding them behind decimal places, measures accuracy against distance from
      the training set, grades the evidence behind every label, and says in the
      interface that the benchmark is retrospective. None of that improves the
      model. All of it is what would have to be unremarkable for Future B to be
      the one that happens.
    </p>

    <nav className="read-on" aria-label="Continue">
      <NavLink to="/findings">What was measured →</NavLink>
      <NavLink to="/data">Work with the data →</NavLink>
    </nav>
  </main>;
}

export default App;
