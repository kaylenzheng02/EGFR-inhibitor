import { useEffect, useMemo, useRef, useState } from "react";
import {
  HashRouter, NavLink, Route, Routes, useLocation, useNavigate,
} from "react-router-dom";
import type { Candidate } from "./types";
import {
  BANDS, buildCsv, chemblUrl, enrich, formatIC50, percent, SLOTS, standingOf,
  summarise, twelveSlotCut,
} from "./analysis";
import type { Cut, Enriched, Summary } from "./analysis";
import "./App.css";

/* ===========================================================================
   EGFRank has two halves, and they are deliberately different.

   /findings and /method are a paper: a reading measure, figures with captions,
   prose that argues from the measurements.

   /data is an application: wide, dense, sortable, filterable, exportable, with
   every identifier linked back to ChEMBL so a claim can be audited.

   Shared typefaces and palette keep them one project.

   FIGURES AND TABLES ARE NUMBERED ACROSS THE WHOLE SITE, not per page, in
   reading order: Home, Background, Findings, Method. Captions on one page
   cite figures on another (the compound map cites Findings' Figure 3), which
   per-page numbering would make ambiguous. So Figure 1 is on Home and 2 and 3
   on Findings; Table 1 is on Background, 2 and 3 on Findings, 4 on Method.
   Adding a table means renumbering the ones after it.
   =========================================================================== */

/* The derivations the pages depend on live in analysis.ts, which has no React
   and no DOM so analysis.test.ts can run them against the real export. */

/** The mark is Figure 1 at 18px: the three baselines as bars on one scale,
 *  the model's in accent. They come out almost the same length, which is the
 *  entire finding — so the logo states the result rather than the field it
 *  belongs to.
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

/** A measured value inside prose, set in mono so it reads as data.
 *
 *  It marks this project's own measurements and the few outside figures its
 *  argument leans on, not every number on a page. Background's prevalence
 *  figures are deliberately left in body type: that page says prevalence is
 *  context rather than something measured here, and setting two figures of a
 *  three-figure list in mono put two typefaces inside one sentence with no
 *  rule behind the switch. */
function N({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return <span className={accent ? "num accent" : "num"}>{children}</span>;
}

/** A real minus sign for a negative measured value in prose, so it matches
 *  the tables, which format their own. */
const signed = (value: number) =>
  `${value < 0 ? "−" : ""}${Math.abs(value)}`;

/* The whole project in one sentence. It sits in the masthead, so it is on
   every page, identical, and nobody has to read a lede to find out what they
   are looking at. Defined once as a constant for that reason: five pages
   paraphrasing the same claim five ways is what made the site confusing. */
const WHAT_THIS_IS =
  "A model flags 200 drug candidates for lung cancer. A lab can test twelve. "
  + "This site asks whether the model can choose which twelve — it cannot.";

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
const WIDE_FIG = {
  width: 640,
  height: 200,
  left: 40, // room for the widest y-axis tick label ("100%")
  top: 14, // headroom for a value label above a full-height bar
  bottom: 54, // two label rows under the axis, plus a legend
  bar: 22, // standard bar thickness; a chart may go thinner, never thicker
};

/* The same figures for a phone. 640 x 200 is a 3.2:1 letterbox drawn for the
   reading column; on a phone it becomes a strip about a sixth of the screen
   tall, with everything in it crushed and the rest of the screen empty. The
   answer is not fewer marks — three bars is already the fewest that make the
   comparison — but a frame shaped like the screen it is on. 400 x 320 roughly
   matches a phone's text column, so a unit is about a pixel and the drawn
   type sizes are close to right without the scaling-up App.css had to do. */
const TALL_FIG = {
  width: 400,
  height: 320,
  left: 34,
  top: 14,
  bottom: 54,
  bar: 34, // the vertical room is the point, so the bars take some of it
};

/** Layout that CSS cannot express, kept to the breakpoints App.css uses. */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [query]);
  return matches;
}

/** The frame plus the three measures every chart derives from it. */
function useFrame() {
  const tall = useMediaQuery("(max-width: 560px)");
  const fig = tall ? TALL_FIG : WIDE_FIG;
  const plotW = fig.width - fig.left;
  const plotH = fig.height - fig.top - fig.bottom;
  return { fig, tall, plotW, plotH, axisY: fig.top + plotH };
}

/** Figure 1. The three baselines on a common zero-based axis. The bars are
 *  near-identical on purpose: that similarity is the finding. */
function BaselineChart({ summary }: { summary: Summary }) {
  const { fig, tall, plotW, plotH, axisY } = useFrame();
  /* The narrow frame shares its row with the value, so the label gets the
     shortest wording that still names the predictor. Table 2 on Findings
     and the caption both give them in full. */
  const rows = [
    {
      label: tall ? "Guess active" : "Predict active for all",
      value: summary.majority, model: false,
    },
    {
      label: tall ? "Copy nearest" : "Copy nearest label",
      value: summary.lookup, model: false,
    },
    {
      label: tall ? "The model" : "Random forest",
      value: summary.model, model: true,
    },
  ];
  // Row labels sit above their bars rather than in a left gutter, so this
  // chart's plot can run the full frame width like the other two. The pitch
  // divides whatever vertical room the frame has, so the tall frame spaces
  // the three rows out rather than leaving its extra height empty.
  const pitch = plotH / rows.length;
  const scale = (value: number) => (value / summary.total) * plotW;
  const baseline = fig.left + scale(summary.majority);
  const modelEnd = fig.left + scale(summary.model);
  const margin = summary.model - summary.majority;

  return <svg viewBox={`0 0 ${fig.width} ${fig.height}`} role="img"
    aria-label={`Correct classifications out of ${summary.total}: predicting active for every compound ${summary.majority}, copying the nearest training compound's label ${summary.lookup}, the random forest ${summary.model}.`}>
    {rows.map((row, index) => {
      const barY = fig.top + index * pitch + 14;
      return <g key={row.label}>
        <text className="chart-label" x={fig.left} y={barY - 6}>{row.label}</text>
        {/* Every bar here fills most of its track, so in the narrow frame a
            value set just past the bar's end would run off the right edge.
            There it goes on the label's own line instead, right-aligned. */}
        {tall
          ? <text className={row.model ? "chart-value accent" : "chart-value"}
              x={fig.width} y={barY - 6} textAnchor="end">
              {row.value}/{summary.total}
            </text>
          : <text className={row.model ? "chart-value accent" : "chart-value"}
              x={fig.left + scale(row.value) + 8} y={barY + fig.bar / 2 + 4}>
              {row.value}/{summary.total}
            </text>}
        <rect className="bar-track" x={fig.left} y={barY}
          width={plotW} height={fig.bar} />
        <rect className={row.model ? "bar-model" : "bar-base"}
          x={fig.left} y={barY} width={scale(row.value)} height={fig.bar} />
      </g>;
    })}

    {/* The majority baseline carried across all three bars, so the forest's
        overhang past it is the entire visible contribution of the model. */}
    <line className="chart-rule-firm" x1={baseline} y1={fig.top}
      x2={baseline} y2={axisY} strokeDasharray="2 3" />

    <line className="chart-rule-firm" x1={fig.left} y1={axisY}
      x2={fig.width} y2={axisY} />
    <text className="chart-axis" x={fig.left} y={axisY + 14}>0</text>
    <text className="chart-axis" x={fig.width} y={axisY + 14}
      textAnchor="end">{summary.total}</text>

    <path className="bracket" d={`M${baseline} ${axisY + 24}
      L${baseline} ${axisY + 30} L${modelEnd} ${axisY + 30} L${modelEnd} ${axisY + 24}`} />
    <text className="chart-value accent" x={modelEnd + 8} y={axisY + 34}>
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

  const { fig, tall, plotW, plotH, axisY } = useFrame();
  const step = plotW / groups.length;
  const barWidth = Math.max(2, Math.min(fig.bar, step - 3));
  const peak = Math.max(...groups.map(group => group.count));

  return <svg viewBox={`0 0 ${fig.width} ${fig.height}`} role="img"
    aria-label={`${summary.total} compounds take ${summary.distinctScores} distinct scores. The largest group shares one score among ${summary.largestTie} compounds.`}>
    {/* Floor and ceiling only in the narrow frame: the middle gridline is
        a convenience on a wide chart and clutter on a small one. */}
    {(tall ? [0, peak] : [0, Math.ceil(peak / 2), peak]).map(tick => {
      const y = axisY - (tick / peak) * plotH;
      return <g key={tick}>
        <line className="chart-rule" x1={fig.left} y1={y} x2={fig.width} y2={y} />
        <text className="chart-axis" x={fig.left - 6} y={y + 3}
          textAnchor="end">{tick}</text>
      </g>;
    })}
    {groups.map((group, index) => {
      const barH = (group.count / peak) * plotH;
      return <rect key={group.score} className={group.count === peak ? "bar-model" : "bar-base"}
        x={fig.left + index * step + (step - barWidth) / 2} y={axisY - barH}
        width={barWidth} height={barH} />;
    })}
    <line className="chart-rule-firm" x1={fig.left} y1={axisY}
      x2={fig.width} y2={axisY} />
    <text className="chart-axis" x={fig.left} y={axisY + 14}>
      score {groups[0]?.score.toFixed(2)}
    </text>
    <text className="chart-axis" x={fig.width} y={axisY + 14} textAnchor="end">
      {groups[groups.length - 1]?.score.toFixed(2)}
    </text>
    {/* One line in the narrow frame, where the whole sentence does not fit
        across 400 units. Both halves are in the caption either way. */}
    {tall
      ? <text className="chart-label" x={fig.left} y={axisY + 32}>
          {summary.distinctScores} scores · tallest = {summary.largestTie}
        </text>
      : <text className="chart-label" x={fig.left} y={axisY + 30}>
          {summary.distinctScores} distinct scores · tallest bar = {summary.largestTie} compounds
        </text>}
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

  const { fig, tall, plotW, plotH, axisY } = useFrame();
  const slot = plotW / bands.length;
  const barWidth = Math.min(fig.bar, slot * 0.46);

  return <svg viewBox={`0 0 ${fig.width} ${fig.height}`} role="img"
    aria-label={bands.map(band =>
      `Band ${band.label}: ${band.total} compounds, accuracy ${percent(band.right, band.total)}, ${band.inactiveRight} of ${band.inactiveTotal} inactive compounds found.`).join(" ")}>
    {[0, 50, 100].map(tick => {
      const y = axisY - (tick / 100) * plotH;
      return <g key={tick}>
        <line className="chart-rule" x1={fig.left} y1={y} x2={fig.width} y2={y} />
        <text className="chart-axis" x={fig.left - 6} y={y + 3}
          textAnchor="end">{tick}%</text>
      </g>;
    })}
    {bands.map((band, index) => {
      const centre = fig.left + index * slot + slot / 2;
      const accH = (band.total ? band.right / band.total : 0) * plotH;
      const recH = (band.inactiveTotal ? band.inactiveRight / band.inactiveTotal : 0) * plotH;
      return <g key={band.label}>
        <rect className="bar-base" x={centre - barWidth - 3} y={axisY - accH}
          width={barWidth} height={accH} />
        <text className="chart-value" x={centre - barWidth / 2 - 3}
          y={axisY - accH - 6} textAnchor="middle">
          {percent(band.right, band.total)}
        </text>
        <rect className="bar-model" x={centre + 3} y={axisY - recH}
          width={barWidth} height={recH} />
        <text className="chart-value accent" x={centre + barWidth / 2 + 3}
          y={axisY - recH - 6} textAnchor="middle">
          {band.inactiveRight}/{band.inactiveTotal}
        </text>
        <text className="chart-label" x={centre} y={axisY + 18} textAnchor="middle">
          {band.label}
        </text>
        {/* The band sizes go in the narrow frame. They are the one thing
            here that is also stated twice elsewhere, in this figure's
            caption and in Table 3, so dropping them loses nothing. */}
        {!tall && <text className="chart-axis" x={centre} y={axisY + 32}
          textAnchor="middle">
          n = {band.total}
        </text>}
      </g>;
    })}
    <line className="chart-rule-firm" x1={fig.left} y1={axisY}
      x2={fig.width} y2={axisY} />
    <g transform={`translate(${fig.left} ${fig.height - 8})`}>
      <rect className="bar-base" x={0} y={-9} width={11} height={11} />
      <text className="chart-label" x={17} y={0}>
        {tall ? "accuracy" : "overall accuracy"}
      </text>
      <rect className="bar-model" x={tall ? 110 : 150} y={-9} width={11} height={11} />
      <text className="chart-label" x={tall ? 127 : 167} y={0}>
        {tall ? "inactives found" : "inactive compounds found"}
      </text>
    </g>
  </svg>;
}

/* === Opening a figure full size ===========================================
   A figure is drawn in user units and scaled to its container, so it is
   always somewhat smaller than the reading column it sits in, and the
   compound map at 820 units is the smallest of them.

   So a figure can be opened, and the opened copy fits the screen: the full
   width instead of the reading column, which is most of the width on a
   desktop and nearly all of it on a phone turned sideways. It does not pan.
   Every one of these figures is a comparison made across its width, and a
   reader who can see two thirds of one at a time cannot make it.

   Native <dialog> with showModal(), not an overlay of our own. Escape, the
   focus trap, the return of focus on close, the page behind going inert and
   the top layer all come with it, and none of them is worth writing again. */
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  // A click that lands on the dialog element itself landed outside the panel
  // inside it, which is the backdrop.
  const onBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === ref.current) onClose();
  };
  return { ref, onBackdrop };
}

function Plate({ open, onClose, label, children }: {
  open: boolean; onClose: () => void;
  label: string; children: React.ReactNode;
}) {
  const { ref, onBackdrop } = useDialog(open, onClose);
  return <dialog className="plate" ref={ref} aria-label={label}
    onClose={onClose} onClick={onBackdrop}>
    {/* Mounted only while open, so a figure that forms on arrival forms
        again each time it is opened, and costs nothing while it is shut. */}
    {open && <div className="plate-inner">
      <div className="plate-plot">{children}</div>
      <button className="plate-close" onClick={onClose}>Close ✕</button>
    </div>}
  </dialog>;
}

/** A figure that opens full size when the plot is clicked. The caption stays
 *  on the page and is repeated inside, because it carries the reading. */
function Figure({ label, caption, children }: {
  label: string; caption: React.ReactNode; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <figure className="figure">
    <button className="figure-open" onClick={() => setOpen(true)}
      aria-label={`Enlarge ${label}`}>
      {children}
      <span className="figure-open-hint" aria-hidden="true">Enlarge ⤢</span>
    </button>
    <figcaption>{caption}</figcaption>
    <Plate open={open} onClose={() => setOpen(false)} label={label}>
      {children}
      <figcaption className="plate-caption">{caption}</figcaption>
    </Plate>
  </figure>;
}

/** A table that scrolls sideways on a phone, with its caption left outside the
 *  scroll box. A <caption> is part of the table, so it inherits the table's
 *  minimum width and gets cut off at the same edge the last column is cut off
 *  at — the caption is the one part of a table that should never need a scroll
 *  the reader has not made yet. The table keeps the association by name. */
function TableFigure({ id, wide = false, caption, children }: {
  id: string; wide?: boolean; caption: React.ReactNode; children: React.ReactNode;
}) {
  return <figure className={wide ? "table-figure wide" : "table-figure"}>
    <div className="table-scroll">{children}</div>
    <figcaption className="table-caption" id={id}>{caption}</figcaption>
  </figure>;
}

/* === Shell ================================================================ */

function App() {
  return <HashRouter>
    <Shell />
  </HashRouter>;
}

const PAGES = ["/", "/background", "/futures", "/findings", "/method", "/data"];

function Shell() {
  const [data, setData] = useState<Enriched[]>([]);
  const [failed, setFailed] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const narrow = useMediaQuery("(max-width: 680px)");
  // An address off the list, which the catch-all route answers, would leave
  // the menu showing whichever option happens to be first.
  const here = PAGES.includes(pathname) ? pathname : "/";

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
          groups says that, without spending two labels on saying it.

          On a phone five links wrap to two rows above every page, so they
          become one menu. A select rather than a disclosure of our own: it
          opens as the phone's own picker, and it is one control instead of a
          button and a panel. The menu is a flat list: the grouping is an
          argument the overview makes in sentences, and a page picker is not
          where it needs restating. */}
      {narrow
        ? <nav aria-label="Main navigation">
            <select className="nav-select" value={here}
              aria-label="Go to page"
              onChange={event => navigate(event.target.value)}>
              <option value="/">Overview</option>
              <option value="/background">Background</option>
              <option value="/futures">Future worlds</option>
              <option value="/findings">Findings</option>
              <option value="/method">Method</option>
              <option value="/data">Data</option>
            </select>
          </nav>
        : <nav aria-label="Main navigation">
            <span className="nav-group">
              <NavLink to="/background">Background</NavLink>
              <NavLink to="/futures">Future worlds</NavLink>
            </span>
            <span className="nav-group">
              <NavLink to="/findings">Findings</NavLink>
              <NavLink to="/method">Method</NavLink>
              <NavLink to="/data">Data</NavLink>
            </span>
          </nav>}
      <p className="tagline">{WHAT_THIS_IS}</p>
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
          {/* Its own route, so the overview never has to warn the reader
              where measurement stops. */}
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
   The biology, the field, and the motivation — the one page on this site whose
   claims come from outside this repository.

   Every other page states numbers derived from a file on disk, and
   analysis.test.ts fails if a re-run moves one. A citation has no equivalent:
   nothing on this machine can check that a paper says what a sentence claims.
   So every external claim here carries a numbered link to its source and the
   References block gives the full citation with a DOI, plus a note on how far
   that source can be trusted.

   Four claims on this page needed sourcing, and only one of the four was
   settled by finding a paper:

   - The activity cutoff had no defender in print, so it is MEASURED instead:
     compare_cutoffs.py re-derives the labels at seven cutoffs and reports the
     margin over guessing at each. The result is sharper than any citation
     would have been — at the shipped 1,000 nM line the margin is +0.013, and
     above 2,500 nM it goes negative.
   - The scaffold-split claim was likewise measured, by compare_splits.py.
   - The twelve-slot premise was the one that a search settled: Zhu 2013 and
     the Atomwise 318-target study bracket it from both sides.
   - The AI clinical-success figures were dropped rather than filled. The one
     source that could be read in full (Wilczok) already covers the clinical
     record, so the paywalled optimistic figures are simply absent.

   Four things about the sourcing, since it is the point of the page:

   1. Prevalence figures are population-specific and NOT interchangeable.
      Melosky's 49.1% is the EGFR-mutant share of Asian stage III/IV NSCLC;
      Harrison's "at least 50%" is Asian NSCLC patients generally; 41.1% is
      L858R as a share of EGFR-mutant patients, not of all NSCLC. The prose
      names the population every time, because conflating them is the easiest
      error here to make and the hardest to notice.

   2. A search summary claimed L858R raises ATP affinity. The source says the
      opposite: the classical mutants have LOWER ATP affinity than wild-type,
      which is why first-generation inhibitors can outcompete ATP. It is T790M
      that raises it. Only the papers' own wording is used.

   3. Stokes et al. is cited from the MIT and Broad press releases, labelled as
      such, because the Cell article returned 403. No figure from the widely
      quoted 2024 clinical-success analysis appears anywhere: three routes to
      that paper were tried and all were paywalled, and an unread source is not
      cited here however often it is repeated elsewhere.

   4. The scaffold-split claim was the one gap this project could close itself,
      and compare_splits.py closes it: same compounds, same fingerprints, same
      forest, only the division rule changes. The figures in section 07 are
      pinned in analysis.test.ts against docs/research/split-comparison.json.
   ========================================================================= */

/* Pinned in analysis.test.ts against data/processed/egfr_L858R_summary.json. */
const CUTOFF_NM = 1000;

/* Measured by src/egfrank/compare_cutoffs.py; pinned in analysis.test.ts
   against docs/research/cutoff-sensitivity.json. The 10,000 nM line the script
   also tries is omitted here: it leaves five inactive compounds, too few for a
   20% test draw to say anything, and the script records it as skipped. */
/* The 1,000 nM row of the sweep below, pulled out because section 06 cites
   its baseline twice in prose. It is this dataset's constant-guess score and
   not the broader model's 87.2%, which the two being close invites. */
const CUTOFF_RUNS = {
  draws: 100,
  shippedMargin: 0.013,
  bestMargin: 0.200,
  rows: [
    { cutoff: 50, active: 169, model: 0.757, majority: 0.557, margin: 0.200 },
    { cutoff: 100, active: 203, model: 0.766, majority: 0.617, margin: 0.149 },
    { cutoff: 250, active: 234, model: 0.824, majority: 0.707, margin: 0.117 },
    { cutoff: 500, active: 266, model: 0.851, majority: 0.806, margin: 0.045 },
    { cutoff: 1000, active: 281, model: 0.865, majority: 0.852, margin: 0.013 },
    { cutoff: 2500, active: 296, model: 0.852, majority: 0.902, margin: -0.050 },
    { cutoff: 5000, active: 308, model: 0.900, majority: 0.936, margin: -0.036 },
  ],
};

/* Found rather than written down, so the prose above the table and the row
   inside it cannot disagree. */
const SHIPPED_CUTOFF = CUTOFF_RUNS.rows.find(row => row.cutoff === CUTOFF_NM)!;

/* Measured by src/egfrank/second_target.py, which imports compare_splits' own
   draw and summary functions rather than copying them, so the two targets
   cannot drift apart procedurally. Pinned in analysis.test.ts against
   docs/research/second-target-split-comparison.json.

   This is a negative result and it is reported as one. It narrows the claim
   the paragraph before it makes, and that is the point of having run it. */
const SECOND_TARGET = {
  name: "ABL1",
  compounds: 2087,
  active: 1608,
  inactive: 479,
  groups: 891,
  testInactive: 95.4,
  groupedInactive: 0.844,
  randomInactive: 0.840,
  inactivePoints: -0.4,
  accuracyPoints: 1.8,
  balancedPoints: 1.2,
};

/* Measured by src/egfrank/compare_splits.py over 200 draws per rule; pinned in
   analysis.test.ts against docs/research/split-comparison.json.
   accuracyPoints and testInactive are the same report's figures, quoted in the
   replication paragraph that follows the one these numbers appear in. */
const SPLIT_GAP = {
  groupedAccuracy: 0.862,
  randomAccuracy: 0.899,
  groupedInactive: 0.530,
  randomInactive: 0.747,
  compounds: 329,
  accuracyPoints: 3.7,
  testInactive: 10.1,
  inactivePoints: 21.7,
  balancedPoints: 11.3,
  draws: 200,
};

/* An inline source marker. The number keys into the References block and the
   link goes straight to the paper, so a claim can be checked in one click. */
function Ref({ n, href, children }: {
  n: number; href: string; children: React.ReactNode;
}) {
  return <a className="ref" href={href} target="_blank" rel="noreferrer"
    title={`Source ${n}. Opens in a new tab.`}>
    {children}<sup>{n}</sup>
  </a>;
}

const MELOSKY = "https://pmc.ncbi.nlm.nih.gov/articles/PMC8766385";
const HARRISON = "https://pmc.ncbi.nlm.nih.gov/articles/PMC7083237";
const AYATOLLAHI = "https://pmc.ncbi.nlm.nih.gov/articles/PMC12911665";
const STOKES = "https://news.mit.edu/2020/artificial-intelligence-identifies-new-antibiotic-0220";
const WILCZOK = "https://pmc.ncbi.nlm.nih.gov/articles/PMC11924158/";
const GUO = "https://arxiv.org/abs/2406.00873";
const JIANG = "https://pmc.ncbi.nlm.nih.gov/articles/PMC7888189";
const ZHU = "https://pmc.ncbi.nlm.nih.gov/articles/PMC3772997";
const ATOMWISE = "https://pmc.ncbi.nlm.nih.gov/articles/PMC10987645";

function BackgroundPage() {
  return <main className="paper">
    <p className="running-head">
      Background · The biology, and where this project's choices came from
    </p>
    <h1>EGFR, lung cancer, and the decisions behind the numbers</h1>

    <p className="lede">
      Before the measurements: what EGFR is, how it breaks in lung cancer, what
      the L858R mutation changes, and why the drugs that work against it stop
      working. Then what computational drug discovery has actually delivered so
      far, why this target is a good place to test a ranking model, and the four
      decisions this project took from other people's work.
    </p>

    <SectionMark ordinal="01" title="What EGFR does when nothing is wrong" id="egfr" />

    <p>
      The epidermal growth factor receptor is a{" "}
      <Ref n={1} href={MELOSKY}>transmembrane protein that works as a tyrosine
      kinase receptor for a range of ligands, carrying signals that regulate how
      cells proliferate, differentiate and survive</Ref>. It sits in the cell
      membrane with part of itself outside the cell and part inside. When a
      ligand binds the outer portion, the receptor pairs up and the kinase
      region on the inside switches on — it starts transferring phosphate groups
      from ATP onto target proteins, and that chemical change is the signal.
      Downstream of it, a cell divides.
    </p>

    <p>
      Two details of that machinery matter for everything below. The kinase has
      two shapes, an active and an inactive conformation, and a healthy receptor
      rests in the inactive one until a ligand arrives. And it runs on ATP. Both
      are what the mutation exploits, and both are what the drugs attack.
    </p>

    <SectionMark ordinal="02" title="How it breaks in non-small cell lung cancer" id="nsclc" />

    <p>
      EGFR mutations were{" "}
      <Ref n={1} href={MELOSKY}>the first targetable alterations discovered in
      lung cancer, and are among the most common driver mutations in
      NSCLC</Ref>; one review places them as the{" "}
      <Ref n={2} href={HARRISON}>second most common oncogenic driver event</Ref>{" "}
      in the disease. A driver mutation actively causes the cancer to grow rather
      than merely appearing alongside it, which is what makes it worth designing
      a drug against at all.
    </p>

    <p>
      How often it happens depends heavily on who is counted. One review
      reports activating EGFR mutations in{" "}
      <Ref n={2} href={HARRISON}>10–20% of Caucasian and at least 50% of Asian
      NSCLC patients</Ref>. A meta-analysis of studies published between 2004
      and 2019, restricted to stage III/IV disease, estimated EGFR-mutation
      prevalence at{" "}
      <Ref n={1} href={MELOSKY}>49.1% in Asia (95% CI 46.5–51.7) against 12.8%
      in Europe</Ref>, with a global estimate of 11.9% (95% CI 6.7–20.5).
      Separately from mutation, EGFR{" "}
      <Ref n={3} href={AYATOLLAHI}>overexpression has been reported in 50–80% of
      NSCLC cases and is associated with angiogenesis and poor prognosis</Ref>.
      Overexpression and mutation are different failures, and this project
      concerns only the second.
    </p>

    <p>
      The mutations that matter cluster in the kinase domain, and two dominate:
      in-frame deletions in exon 19 and the single substitution L858R in exon 21{" "}
      <Ref n={2} href={HARRISON}>together account for about 85% of the EGFR
      mutations seen in NSCLC</Ref>. Among EGFR-mutant patients specifically,
      L858R accounts for{" "}
      <Ref n={1} href={MELOSKY}>41.1% in Asia (95% CI 39.6–42.7), 29.9% in
      Europe and 27.7% in South America</Ref>. Those are shares of the mutant
      population, not of all lung cancer.
    </p>

    <div className="notice">
      <p>
        <b>A caution about those percentages.</b> They are not interchangeable:
        they come from different populations, methods and decades. A
        single-centre Iranian cohort of 336 NSCLC patients found L858R in only{" "}
        <Ref n={3} href={AYATOLLAHI}>6% of patients, 20 of 336, which its
        authors call lower than figures reported in global studies</Ref>; that
        study's own stated limitation is that 20 positive cases give it little
        statistical power. Prevalence is context here, not something this
        project measures.
      </p>
    </div>

    <SectionMark ordinal="03" title="What L858R actually changes" id="l858r" />

    <p>
      The name is a coordinate and a substitution: at position 858 of the
      protein, leucine is replaced by arginine.{" "}
      <Ref n={2} href={HARRISON}>Leucine 858 sits within the helical turn of the
      activation loop, where it forms crucial hydrophobic interactions with
      residues in the receptor's N-lobe while the receptor is in its inactive
      conformation</Ref>. Those contacts are part of what holds the inactive
      shape together.
    </p>

    <p>
      Arginine does not fit.{" "}
      <Ref n={2} href={HARRISON}>Because arginine's side chain is much larger
      than leucine's, the substitution is incompatible with the inactive
      conformation and so locks the kinase domain in a constitutively active
      one</Ref>. Constitutively active means always on: the receptor calls for
      growth without waiting for a ligand to tell it to. One residue removes the
      off switch.
    </p>

    <p>
      There is a second consequence, and it is why the drugs work at all.{" "}
      <Ref n={2} href={HARRISON}>L858R and exon 19 deletion mutants have a lower
      affinity for ATP than wild-type EGFR, which lets first-generation
      inhibitors outcompete ATP and so prevent the receptor activating</Ref>.
      The change that makes the receptor dangerous is the same change that makes
      it druggable: a selectivity window that exists by accident.
    </p>

    <SectionMark ordinal="04" title="The drugs, and why they stop working" id="tkis" />

    <p>
      EGFR inhibitors are{" "}
      <Ref n={2} href={HARRISON}>ATP-competitive and reversible, binding
      preferentially to the classical mutant receptors over wild-type
      EGFR</Ref>, and they work by{" "}
      <Ref n={1} href={MELOSKY}>competitively inhibiting ATP from binding the
      active site of the EGFR kinase</Ref>. Gefitinib, a first-generation
      inhibitor, shows{" "}
      <Ref n={2} href={HARRISON}>roughly a hundredfold increase in potency
      against L858R compared with wild-type</Ref>, which in patients carrying
      these mutations translates into a{" "}
      <Ref n={2} href={HARRISON}>72% response rate and nearly 10 months median
      progression-free survival</Ref>.
    </p>

    <p>
      Then it fails. The{" "}
      <Ref n={2} href={HARRISON}>most common resistance mechanism to
      first-generation inhibitors is the gatekeeper mutation T790M, which occurs
      in about <N accent>60%</N> of patients who acquire resistance</Ref>, and it
      works by inverting the very weakness the first drug exploited: T790M{" "}
      <Ref n={2} href={HARRISON}>raises the receptor's ATP affinity and
      sterically hinders drug binding</Ref>. Third-generation osimertinib
      answers that: in first-line treatment it gave{" "}
      <Ref n={2} href={HARRISON}>median progression-free survival of 17.2 months
      against 8.5 months for gefitinib or erlotinib</Ref>.
    </p>

    <p>
      Seventeen months is the context for this entire project. A drug that works
      and then stops working inside two years means the search does not end when
      a compound succeeds: the next inhibitor has to be found before the current
      one fails. That is a throughput problem, and throughput is exactly what
      computational screening promises to fix.
    </p>

    <SectionMark ordinal="05" title="What computational discovery has delivered" id="field" />

    <p>
      The clearest public demonstration remains a 2020 antibiotic search rather
      than an oncology one. A neural network{" "}
      <Ref n={4} href={STOKES}>trained on about 2,500 molecules — roughly 1,700
      FDA-approved drugs and 800 natural products — screened a library of about
      6,000 compounds and then more than 100 million molecules drawn from the
      1.5-billion-compound ZINC15 database</Ref>. That screen{" "}
      <Ref n={4} href={STOKES}>named 23 candidates structurally dissimilar from
      existing antibiotics and predicted to be non-toxic to human cells; in
      laboratory tests against five bacterial species, eight showed antibacterial
      activity and two were particularly powerful</Ref>. One of them, halicin,{" "}
      <Ref n={4} href={STOKES}>cleared infections in mice within 24 hours as an
      ointment</Ref>, while failing against <i>Pseudomonas aeruginosa</i>. Note
      the shape of that result: a hundred million molecules scored, 23 names
      taken forward, eight that did anything. The filtering, not the scoring, is
      where the work happened.
    </p>

    <p>
      Against that, the clinical record is thin. A 2024 perspective reports that{" "}
      <Ref n={5} href={WILCZOK}>few AI-discovered or AI-designed drugs have
      entered human clinical trials, and none have achieved clinical
      approval</Ref>; that eight leading companies in the field had{" "}
      <Ref n={5} href={WILCZOK}>31 drugs in human trials — 17 in Phase I, five in
      Phase I/II and nine in Phase II/III</Ref>, with broader definitions
      putting it at 67 molecules and a single launched repurposed generic; and
      that{" "}
      <Ref n={5} href={WILCZOK}>despite thousands of such companies emerging
      between 2014 and 2019, only a few have reached the clinical stage</Ref>.
      Its verdict is that{" "}
      <Ref n={5} href={WILCZOK}>the promise of AI in revolutionising drug
      discovery and development remains largely unfulfilled</Ref>. One of its
      authors is affiliated with a company in that industry, which is disclosed
      in the paper and cuts both ways: it is a critique from inside.
    </p>

    <p>
      The same paper names why the question is so hard to settle:{" "}
      <Ref n={5} href={WILCZOK}>no benchmark for real therapeutic programs out of
      generative AI exists</Ref>, and{" "}
      <Ref n={5} href={WILCZOK}>pharmaceutical and biotechnology companies do not
      publish the time, cost and success rates of preclinical and clinical
      experiments</Ref>. That is the gap this project sits in. It cannot improve
      the clinical record. What it can do is take one target, in public, with
      every number traceable, and show precisely what a ranking model does and
      does not decide, which is the thing the industry figures cannot show
      because the inputs are not published.
    </p>

    <SectionMark ordinal="06" title="Why work on this" id="motivation" />

    <p>
      EGFR is an unusually good place to ask whether a ranking model can be
      trusted, and the reasons are all in the four sections above.
    </p>

    <p>
      <b>The biology is settled enough to argue about the method.</b> L858R has a
      known structural mechanism, a known effect on ATP affinity, and drugs whose
      response rates have been measured in trials. Nothing here depends on
      guessing what the target does, so when a result looks wrong it is the
      method that is in question, not the biology.
    </p>

    <p>
      <b>The search genuinely never stops.</b> Resistance arrives in about{" "}
      <N accent>60%</N> of patients who respond to a first-generation inhibitor,
      and the drug that answers it buys a median of 17.2 months. A target that is
      re-opened every couple of years is exactly where a lab would reach for
      computational triage, which makes it the honest place to test whether that
      triage works.
    </p>

    <p>
      <b>The published record is rich and lopsided at the same time.</b> ChEMBL
      holds tens of thousands of EGFR measurements, so there is enough to train
      on, and{" "}
      <N>281</N> of this project's <N>329</N> validated compounds are active,
      because the literature remembers the compounds that worked. That
      imbalance is what lets a constant guess score{" "}
      <N>{(SHIPPED_CUTOFF.majority * 100).toFixed(1)}%</N> on this dataset
      without a model at all, and it is the single most important thing a
      headline accuracy conceals.
    </p>

    <p>
      <b>And the decision is small enough to look at closely.</b> Two hundred
      flagged, twelve testable. At that scale the question stops being how
      accurate a model is and becomes whether it can choose, and on this
      target it cannot, because on the broader EGFR benchmark <N>164</N> of{" "}
      <N>320</N> held-out compounds tie at the top score, and the narrower
      L858R benchmark ties at the same place on a smaller scale. Every page on
      this site exists to make that visible rather than to assert it.
    </p>

    <p>
      What this project is <i>not</i> is an attempt to find a better EGFR
      inhibitor. The model is the instrument, not the result.
    </p>

    <SectionMark ordinal="07" title="The choices this project inherited" id="choices" />

    <p>
      Four decisions underneath every number on this site were made before the
      work started. None is this project's invention, and each is a place where
      the whole thing could be wrong in a way no amount of careful coding would
      catch.
    </p>

    <h3>The {CUTOFF_NM.toLocaleString()} nM activity cutoff</h3>
    <p>
      A compound counts as active here only when every eligible measurement of
      it came in at or below <N>{CUTOFF_NM.toLocaleString()} nM</N>. No
      database-level standard sits behind that number: ChEMBL stores
      measurements, not verdicts, and each project draws its own line. One
      micromolar is a common choice, while other published pipelines classify on
      a pChEMBL threshold of 5.5, about 3.2 µM. So the line is convention, and it
      does more work than any other choice here. <N>281</N> of the <N>329</N>{" "}
      validated compounds fall on its active side, and that imbalance is the
      entire reason a constant guess already scores{" "}
      <N>{(SHIPPED_CUTOFF.majority * 100).toFixed(1)}%</N>, the row the table
      below marks as shipped. The baseline the model has to beat is a
      consequence of where this line was drawn.
    </p>

    <p>
      Searching for a source that argues <i>for</i> a micromolar cutoff turned up
      plenty of projects using one and none defending it, so the convention was
      tested here instead of cited. Everything else was held fixed: the same
      stored IC50 values, the same grouped split, the same forest, over{" "}
      <N>{CUTOFF_RUNS.draws}</N> draws at each line. The labels were re-derived
      at seven cutoffs and the model re-trained against the constant guess each
      time.
    </p>

    {/* Five columns, four of them measured values. At the 38rem reading
        measure the mono headers crowd into each other, so this one breaks out
        to the wide column — the opposite of Findings' baseline table, which
        has four short columns and sprawls if it is given the room. */}
    <TableFigure id="table-1-caption" wide caption={<>
      <b>Table 1</b>
      What the model scores, what guessing the commoner class scores, and the
      difference, as the activity line moves. The margin is the only thing the
      model contributes.
    </>}>
      <table className="data-table" aria-describedby="table-1-caption">
        <thead>
          <tr>
            <th scope="col">Cutoff</th>
            <th scope="col" className="numeric">Active</th>
            <th scope="col" className="numeric">Model</th>
            <th scope="col" className="numeric">Guessing</th>
            <th scope="col" className="numeric">Margin</th>
          </tr>
        </thead>
        <tbody>
          {CUTOFF_RUNS.rows.map(row => <tr key={row.cutoff}
            className={row.cutoff === CUTOFF_NM ? "is-shipped" : undefined}>
            <th scope="row">
              {row.cutoff.toLocaleString()} nM
              {row.cutoff === CUTOFF_NM && <span className="tie-note">shipped</span>}
            </th>
            <td className="numeric">{row.active}</td>
            <td className="numeric">{row.model.toFixed(3)}</td>
            <td className="numeric">{row.majority.toFixed(3)}</td>
            <td className={`numeric ${row.margin > 0 ? "margin-up" : "margin-down"}`}>
              {row.margin > 0 ? "+" : "−"}{Math.abs(row.margin).toFixed(3)}
            </td>
          </tr>)}
        </tbody>
      </table>
    </TableFigure>

    <p>
      The cutoff does not merely move the baseline. It decides whether the model
      is worth having. At the <N>{CUTOFF_NM.toLocaleString()} nM</N> line this
      project ships, the forest beats a constant guess by{" "}
      <N accent>{(CUTOFF_RUNS.shippedMargin * 1000).toFixed(0)} thousandths</N>,
      or 1.3 percentage points, which is within the run-to-run spread. Draw the line
      at 50 nM instead and the margin is{" "}
      <N>{CUTOFF_RUNS.bestMargin.toFixed(3)}</N>, fifteen times larger. Loosen it
      to 2,500 nM and the margin goes <i>negative</i>: the model is beaten by
      guessing.
    </p>

    <p>
      Two honest qualifications. Loosening the cutoff leaves very few inactive
      compounds, five at 10,000 nM, which is why that line is in the script but
      not the table, so the negative margins partly reflect a model with almost
      nothing left to learn rather than only a harder task. And a stricter
      cutoff is not automatically the better choice: it would discard compounds
      that are genuinely useful inhibitors at a micromolar concentration. What
      the table establishes is narrower and harder to argue with. The project's
      headline margin is a consequence of a convention nobody defends in print,
      and a reader is entitled to know that before reading{" "}
      <NavLink className="text-link" to="/findings">Findings</NavLink>.
    </p>

    <h3>Splitting by scaffold rather than at random</h3>
    <p>
      A random division would let two compounds differing by one methyl group
      land on opposite sides, so the model would be graded partly on compounds
      it had effectively already seen. The argument against that is established:{" "}
      <Ref n={6} href={GUO}>random splits produce similar molecules in training
      and test sets, conflicting with the reality of screening libraries, which
      mostly contain structurally distinct compounds</Ref>. So this project
      groups compounds by Murcko scaffold and identical fingerprint and assigns
      whole groups to one side.
    </p>

    <p>
      That argument used to be borrowed. It is now measured here. Holding the
      compounds, the fingerprints and the forest fixed and changing only the
      division rule, over <N>{SPLIT_GAP.draws}</N> draws of each kind, a random
      split reports accuracy of{" "}
      <N>{SPLIT_GAP.randomAccuracy.toFixed(3)}</N> against{" "}
      <N>{SPLIT_GAP.groupedAccuracy.toFixed(3)}</N> for the grouped split. The
      measure this project actually cares about is catching inactive compounds,
      since an inactive correctly flagged is a testing slot not wasted, and
      there the gap is far wider: inactive recall of{" "}
      <N>{SPLIT_GAP.randomInactive.toFixed(3)}</N> against{" "}
      <N>{SPLIT_GAP.groupedInactive.toFixed(3)}</N>, an overstatement of{" "}
      <N accent>{SPLIT_GAP.inactivePoints} percentage points</N>, with balanced
      accuracy overstated by {SPLIT_GAP.balancedPoints}. Headline accuracy hides
      almost all of it, which is its own argument against reporting headline
      accuracy.
    </p>

    <p>
      <b>That correction does not generalise, and it was worth finding out.</b>{" "}
      The same script was run again against <N>{SECOND_TARGET.name}</N>, a
      kinase outside the EGFR family with its own inhibitors and its own
      resistance mutation, under the identical procedure: same cutoff, same
      fingerprints, same grouping, same forest, same{" "}
      <N>{SPLIT_GAP.draws}</N> draws. On its{" "}
      <N>{SECOND_TARGET.compounds.toLocaleString()}</N> compounds a random
      split overstates inactive recall by{" "}
      <N accent>{signed(SECOND_TARGET.inactivePoints)} points</N>, which is to
      say not at all, against <N>{SPLIT_GAP.inactivePoints}</N> on this
      project's <N>{SPLIT_GAP.compounds}</N>. Accuracy is overstated by{" "}
      <N>{SECOND_TARGET.accuracyPoints}</N> points rather than{" "}
      <N>{SPLIT_GAP.accuracyPoints}</N>, and balanced accuracy by{" "}
      <N>{SECOND_TARGET.balancedPoints}</N> rather than{" "}
      <N>{SPLIT_GAP.balancedPoints}</N>.
    </p>

    <p>
      The likeliest reason is not chemistry but arithmetic. A grouped test set
      on this project's data holds about{" "}
      <N>{SPLIT_GAP.testInactive}</N> inactive compounds, so one error moves
      inactive recall by about{" "}
      {(100 / SPLIT_GAP.testInactive).toFixed(0)} points and the measure is
      violently sensitive to which compounds land where. The{" "}
      {SECOND_TARGET.name} test sets hold about{" "}
      <N>{SECOND_TARGET.testInactive}</N> of them. So the{" "}
      <N>{SPLIT_GAP.inactivePoints}</N>-point
      figure above is better read as what a split rule does to a measurement
      resting on ten compounds than as what random splits do in general.
    </p>

    <p>
      One honest complication: the same preprint argues that scaffold splits{" "}
      <Ref n={6} href={GUO}>overestimate performance too</Ref>, and that a
      clustering-based split is harder and more realistic still. By that
      reasoning the figures this site reports are themselves optimistic, and the
      correction measured above is a floor rather than the full size of the
      problem. That preprint has not been verified as peer-reviewed.
    </p>

    {/* Four paragraphs of qualification had left the claim itself unstated.
        This says what survives all four, in one place, so the subsection ends
        on the rule rather than on the last caveat. */}
    <p>
      <b>What survives all of that is narrower than where this subsection
      started.</b> Not that random splits flatter a model in general: on a
      dataset as short of inactive compounds as this one, a random split cannot
      be trusted to grade the model at all, and that is the reason the grouped
      split is used here.
    </p>

    <h3>A random forest over fingerprints as the thing to beat</h3>
    <p>
      Each compound's substructures are hashed into a 2,048-bit Morgan
      fingerprint, and an ensemble of decision trees learns from those vectors.
      Both halves are deliberately unambitious, and defensible at this size:
      comparing descriptor-based against graph-based models across eleven
      benchmark datasets,{" "}
      <Ref n={7} href={JIANG}>descriptor-based models on average outperformed
      graph-based ones in both prediction accuracy and computational
      efficiency</Ref>, with graph models giving{" "}
      <Ref n={7} href={JIANG}>outstanding performance only for a fraction of the
      larger or multi-task datasets</Ref>. The nearest dataset in that study by
      size, BACE at 1,513 compounds, sits just above the <N>1,280</N> compounds
      the general model trains on.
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
        documentation for the tools · not evidence they were the right choice
      </span>
    </p>

    <h3>Two hundred flagged, twelve testable</h3>
    <p>
      The premise the whole site answers began as a stated assumption. It turns
      out to sit squarely inside what the literature reports. A critical analysis
      of published virtual-screening studies found that{" "}
      <Ref n={8} href={ZHU}>many of the high hit-rate studies tested a low
      number of compounds, with 75% testing fewer than 20 and nearly 50% fewer
      than 10</Ref>, against a{" "}
      <Ref n={8} href={ZHU}>median hit rate of 13%</Ref> across the studies
      surveyed. Twelve slots is not a pessimistic scenario; it is close to the
      middle of what most published campaigns actually did.
    </p>

    <p>
      Scale changes that, and the gap between the two regimes is wide. A
      318-target study reported{" "}
      <Ref n={9} href={ATOMWISE}>physically testing on average 440 compounds per
      target at contract research organisations</Ref> for its internal work,
      while its academic collaborations{" "}
      <Ref n={9} href={ATOMWISE}>purchased on average 85 off-the-shelf
      compounds per project, plated in a single 96-well plate, finding 4.6 active
      hits for an average hit rate of 5.5%</Ref>, with{" "}
      <Ref n={9} href={ATOMWISE}>internal hit rates of 6.7% comparable to 7.6%
      for the academic collaborations</Ref>. So a well-resourced campaign tests
      hundreds and a single-plate academic project tests dozens, and the hit
      rates come out about the same.
    </p>

    <p>
      That settles the direction this assumption cuts. At 440 compounds a
      164-way tie is nearly harmless, because testing a quarter of the tie
      makes the ordering inside it barely matter. At twelve, or at the
      fewer-than-ten that
      half the surveyed studies managed, the tie-break <i>is</i> the selection,
      and the compounds that get tested are the ones whose database identifiers
      sort first. The argument this site makes applies to the smaller lab, which
      is also the lab with the least room to waste a slot.
    </p>

    <SectionMark ordinal="→" title="Cited sources" />

    <ol className="references">
      <li>
        Melosky B, Kambartel K, Häntschel M, Bennetts M, Nickens DJ, Brinkmann
        J, Kayser A, Moran M, Cappuzzo F. Worldwide prevalence of epidermal
        growth factor receptor mutations in non-small cell lung cancer: a
        meta-analysis. <i>Molecular Diagnosis &amp; Therapy</i> 2022;26(1):7–18.{" "}
        <a className="text-link" href={MELOSKY} target="_blank" rel="noreferrer">
          PMC8766385 ↗
        </a>{" "}
        · doi:10.1007/s40291-021-00563-1
        <span className="ref-note">Meta-analysis of EGFR mutation prevalence in NSCLC by world region.</span>
      </li>
      <li>
        Harrison PT, Vyse S, Huang PH. Rare epidermal growth factor receptor
        (EGFR) mutations in non-small cell lung cancer.{" "}
        <i>Seminars in Cancer Biology</i> 2020;61:167–179.{" "}
        <a className="text-link" href={HARRISON} target="_blank" rel="noreferrer">
          PMC7083237 ↗
        </a>{" "}
        · doi:10.1016/j.semcancer.2019.09.015
        <span className="ref-note">Review of rare and common EGFR mutations: structure, inhibitor generations and resistance.</span>
      </li>
      <li>
        Ayatollahi H, Jafarian AH, Emamdadi Z, Ranjbar F, Mehrad-Majd H, Oudi B.
        Frequency of the L858R mutation in exon 21 of the epidermal growth factor
        receptor in patients with non-small cell lung cancer.{" "}
        <i>Iranian Journal of Pathology</i> 2025;21(1):3–10.{" "}
        <a className="text-link" href={AYATOLLAHI} target="_blank" rel="noreferrer">
          PMC12911665 ↗
        </a>{" "}
        · doi:10.30699/ijp.2025.2057190.3438
        <span className="ref-note">Single-centre study of how often L858R appears in NSCLC patients.</span>
      </li>
      <li>
        Stokes JM, et al. A deep learning approach to antibiotic discovery.{" "}
        <i>Cell</i>, online 20 February 2020. doi:10.1016/j.cell.2020.01.021.
        Cited here from the institutional press releases:{" "}
        <a className="text-link" href={STOKES} target="_blank" rel="noreferrer">
          MIT News ↗
        </a>{" "}
        and{" "}
        <a className="text-link"
          href="https://www.broadinstitute.org/news/artificial-intelligence-yields-new-antibiotic"
          target="_blank" rel="noreferrer">Broad Institute ↗</a>
        <span className="ref-note">Deep learning applied to antibiotic discovery, cited here from the two press releases, not the paper itself.</span>
      </li>
      <li>
        Wilczok D, Zhavoronkov A. Progress, pitfalls, and impact of AI-driven
        clinical trials. <i>Clinical Pharmacology &amp; Therapeutics</i>{" "}
        2024;117(4):887–890.{" "}
        <a className="text-link" href={WILCZOK} target="_blank" rel="noreferrer">
          PMC11924158 ↗
        </a>{" "}
        · doi:10.1002/cpt.3542
        <span className="ref-note">Perspective on what AI-driven drug discovery has so far produced in the clinic.</span>
      </li>
      <li>
        Guo Q, Hernandez-Hernandez S, Ballester PJ. Scaffold splits overestimate
        virtual screening performance. arXiv:2406.00873, 2024.{" "}
        <a className="text-link" href={GUO} target="_blank" rel="noreferrer">
          arXiv ↗
        </a>{" "}
        · doi:10.48550/arXiv.2406.00873
        <span className="ref-note">Preprint arguing that random splits, and scaffold splits too, overstate screening performance.</span>
      </li>
      <li>
        Jiang D, Wu Z, Hsieh C-Y, Chen G, Liao B, Wang Z, Shen C, Cao D, Wu J,
        Hou T. Could graph neural networks learn better molecular representation
        for drug discovery? A comparison study of descriptor-based and
        graph-based models. <i>Journal of Cheminformatics</i> 2021;13:12.{" "}
        <a className="text-link" href={JIANG} target="_blank" rel="noreferrer">
          PMC7888189 ↗
        </a>{" "}
        · doi:10.1186/s13321-020-00479-8
        <span className="ref-note">Comparison of descriptor-based and graph-based molecular models across benchmark datasets.</span>
      </li>
      <li>
        Zhu T, Cao S, Su P-C, et al. Hit identification and optimization in
        virtual screening: practical recommendations based upon a critical
        literature analysis. <i>Journal of Medicinal Chemistry</i>{" "}
        2013;56(17):6560–6572.{" "}
        <a className="text-link" href={ZHU} target="_blank" rel="noreferrer">
          PMC3772997 ↗
        </a>{" "}
        · doi:10.1021/jm301916b
        <span className="ref-note">Survey of published virtual-screening campaigns: how many compounds each tested, and their hit rates.</span>
      </li>
      <li>
        The Atomwise AIMS Program. AI is a viable alternative to high throughput
        screening: a 318-target study. <i>Scientific Reports</i>{" "}
        2024;14:7526.{" "}
        <a className="text-link" href={ATOMWISE} target="_blank" rel="noreferrer">
          PMC10987645 ↗
        </a>{" "}
        · doi:10.1038/s41598-024-54655-z
        <span className="ref-note">Company-run 318-target study comparing AI screening against high-throughput screening.</span>
      </li>
    </ol>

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
      Overview · The argument, in three sections
    </p>
    <h1>Two hundred candidates, twelve testing slots</h1>

    <p className="lede">
      A screening system flags 200 promising compounds overnight. The lab can
      afford to test twelve. Someone has to choose those twelve, and this
      project measures how much of that choice a prediction model can take off
      their hands. The answer is less than it appears: on this target{" "}
      <N>164</N> compounds tie for first place, so the model narrows the field
      but cannot pick the twelve.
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
      it classified <N>306</N> correctly, about <N>95.6%</N>. But most
      compounds in the record are active, so predicting “active” every time
      already scores <N>87.2%</N>. The model's real contribution is narrower and
      more useful than the headline: it identifies <N accent>29</N> of the{" "}
      <N>41</N> inactive compounds while keeping <N>277</N> of <N>279</N>{" "}
      actives. For a lab with twelve slots, an inactive correctly flagged is a
      slot not wasted. It also calls <N>12</N> inactives active and misses{" "}
      <N>2</N> actives, and those two errors cost different things.
    </p>

    <Figure label="Figure 1, the three baselines"
      caption={<>
        <b>Figure 1</b>
        The same comparison on the narrower L858R benchmark: {summary.total}{" "}
        held-out compounds for the single mutant, each label traced back to the
        published measurement behind it. The forest is correct {summary.model} times, a
        nearest-neighbour label copy {summary.lookup} times, and a constant
        guess {summary.majority} times: a margin of {margin}. The bars are
        nearly the same length, and that is the finding.
      </>}>
      <BaselineChart summary={summary} />
    </Figure>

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
      chemistry is: on L858R the median held-out compound sits at{" "}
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
      apart from what was estimated: a scientist measured the IC50, the model
      estimated a likelihood. That separation is what lets a researcher
      disagree with the model.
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
      model answers one narrow question, whether a compound meets a laboratory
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
      <b>Not measured here.</b>{" "}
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
      <b>The study itself.</b>{" "}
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
   (164, 320, 29, 41) are pinned by analysis.test.ts against the export on
   disk; everything read from `summary` is the narrower L858R benchmark. The
   page runs on both, so each result says which one it came from — the
   overview distinguishes them and this page used not to, which put a margin
   of two compounds and a tie of 164 in one sentence as though they were
   measurements of the same model.
   ========================================================================= */

function FuturesPage({ summary }: { summary: Summary }) {
  return <main className="paper">
    <p className="running-head">
      Future worlds · A near-future scenario, not a measurement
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
        On the broader EGFR benchmark the model gives <N>164</N> of{" "}
        <N>320</N> held-out compounds the same highest score. On the narrower
        L858R benchmark it beats a constant guess by{" "}
        <N>{summary.model - summary.majority}</N> of {summary.total}{" "}
        compounds. On both it is least reliable about the chemistry least like
        what it was trained on.{" "}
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
      The recommendation is not wrong on its own terms: the first candidate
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
      and not automatically. The measured upside is real: on the broader
      benchmark the model identifies <N>29</N> of <N>41</N> inactive
      compounds, and 29 inactives flagged is 29 slots a lab does not waste.
      Cheaper triage also lowers the cost of asking a question, which helps
      small labs more than large ones. But the same measurements point the other
      way: a tool most reliable where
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
      None of this is a reason not to build the tool.{" "}
      <NavLink className="text-link" to="/">The overview</NavLink> lists, in
      its third section, what one has to do before it is trusted with twelve
      slots, and all five are things this page's failure modes ask for: print the baseline,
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
  // The loosened line from the cutoff sweep. Found rather than hard-coded so
  // this paragraph cannot drift from the table on Background that it cites.
  const loosened = CUTOFF_RUNS.rows.find(row => row.cutoff === 2500)!;

  return <main className="paper">
    <p className="running-head">
      Findings · Four measurements, and what each one rests on
    </p>
    <h1>What the model adds, and where it stops</h1>
    {/* The running head and this lede used to promise a baseline for all four
        sections. Only 01 and 03 have one; 02 and 04 are measurements about the
        model's output, not comparisons against a predictor. */}
    <p className="lede">
      Four measurements on the {summary.total} held-out compounds: what the
      model adds over the baselines it has to beat, and then three results that
      say how much weight that first figure will bear.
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
      lookup scores <N>{summary.lookup}</N>, which is below the constant guess,
      so here the forest does beat a label copy. On the larger 320-compound
      general-EGFR model it does not: the lookup reaches 95.0% against the
      forest's 95.6%, two compounds out of 320.
    </p>
    {/* The cutoff sweep is derived on Background, where the convention it
        tests is introduced. The result belongs here too: it is a measurement
        about this model, and a reader who only opens Findings would otherwise
        never learn how little of the margin survives a different line. */}
    <p>
      That margin also depends on where the activity line is drawn, which is a
      convention rather than a measurement. Re-deriving the labels at a looser
      cutoff and re-training gives the model{" "}
      <N accent>+{CUTOFF_RUNS.shippedMargin.toFixed(3)}</N> over the constant
      guess at the <N>{CUTOFF_NM.toLocaleString()} nM</N> line this project
      ships, but <N>−{Math.abs(loosened.margin).toFixed(3)}</N> at{" "}
      <N>{loosened.cutoff.toLocaleString()} nM</N>, where guessing wins
      outright. All seven lines are tabulated on{" "}
      <NavLink to="/background">Background</NavLink>.
    </p>

    {/* Not .wide: four columns, three of them two or three characters long.
        Given the 68rem column the row label and its numbers end up a thousand
        pixels apart and the eye cannot carry one to the other. */}
    <TableFigure id="table-2-caption" caption={<>
      <b>Table 2</b>
      Each predictor on the same {summary.total} compounds. The two baselines
      require no trained model; the lookup requires no scoring function and so
      produces no ranking.
    </>}>
      <table className="data-table" aria-describedby="table-2-caption">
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
    </TableFigure>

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
      sort tie-breaker (here the ChEMBL identifier) and not from the model.
    </p>

    <Figure label="Figure 2, compounds per distinct score"
      caption={<>
        <b>Figure 2</b>
        Compounds per distinct score, ordered from the highest score on the
        left. Any “top N” drawn from this ranking inherits the tie-breaker: the
        boundary of a shortlist usually falls inside one of these bars rather
        than between them.
      </>}>
      <TieChart data={data} summary={summary} />
    </Figure>

    <SectionMark ordinal="03" title="Errors concentrate in the minority class" />
    <p>
      The model recovers <N>{summary.activeRecall}</N> of{" "}
      <N>{summary.activeTotal}</N> active compounds but only{" "}
      <N accent>{summary.inactiveRecall}</N> of <N>{summary.inactiveTotal}</N>{" "}
      inactive ones. It is far better at agreeing that a compound is active
      than at ruling one out. The gap between per-class recall is significant
      on both of this project's EGFR benchmarks: <N>p = 1.2e-06</N> for L858R
      and <N>p = 3.1e-10</N> for general EGFR, by Fisher's exact test.
    </p>

    <TableFigure id="table-3-caption" wide caption={<>
      <b>Table 3</b>
      Predicted against measured labels. With only {summary.inactiveTotal}{" "}
      held-out inactive compounds, one error moves inactive recall by{" "}
      {(100 / summary.inactiveTotal).toFixed(0)} percentage points, so the
      recall column is fragile.
    </>}>
      <table className="data-table" aria-describedby="table-3-caption">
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
    </TableFigure>

    <SectionMark ordinal="04" title="Distance from the training set" />
    <p>
      Each compound's distance is the Tanimoto similarity of its closest
      training compound on Morgan fingerprints. The median across this test set
      is <N>{summary.medianNearest.toFixed(3)}</N>: the scaffold-grouped split
      separates scaffolds, but it does not separate chemical similarity. Most
      held-out compounds still have a close structural relative in training.
    </p>

    <Figure label="Figure 3, accuracy by distance band"
      caption={<>
        <b>Figure 3</b>
        Overall accuracy and inactive compounds correctly identified, by
        distance band. Accuracy tracks band composition rather than difficulty,
        which is why the two series are shown together: the middle band looks
        worst largely because it holds proportionally more inactive compounds.
      </>}>
      <BandChart data={data} />
    </Figure>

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

/* No "predicted" key: the prediction shares the measured column now, and
   sorting by it did the same work as the "model wrong" filter above. */
type SortKey = "rank" | "id" | "score" | "nearest" | "ic50" | "measured";

const SORT_LABELS: Record<SortKey, string> = {
  rank: "#", id: "Compound", score: "Score", nearest: "Nearest",
  ic50: "IC50", measured: "Measured",
};

/* The column heads are the sort control, and they are display:none below
   860px, so a phone had no way to sort at all. These are the same keys said
   in full, for the select that stands in for the heads there. */
const SORT_MENU: Record<SortKey, string> = {
  rank: "Rank", id: "Compound", score: "Model score",
  nearest: "Similar to training", ic50: "Measured IC50", measured: "Measured label",
};
const SORT_KEYS = Object.keys(SORT_MENU) as SortKey[];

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

   BOTH AXES ARE MEASUREMENTS, which is the whole point:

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

   Ties read as horizontal rows, joined by a hairline so that "these are the
   same score" is visible rather than inferred. The connector is not a second
   encoding: it joins points that are equal on the vertical axis. */

/* Two frames, as the bar charts have. The wide one is 1.9:1 and fine on a
   desktop; on a phone it scaled to 0.48 of a unit per pixel, which is why its
   labels had to be set at 19px to read at all and still collided with each
   other. The portrait frame scales to about 0.93, so the text can be sized
   normally and the 66 points get vertical room instead of being stacked into
   a 180-pixel band. */
const MAP_WIDE = {
  width: 820, height: 440,
  left: 54, right: 20, top: 24, bottom: 58,
};
const MAP_TALL = {
  width: 420, height: 520,
  left: 48, right: 26, top: 54, bottom: 66,
};
const plotOf = (map: typeof MAP_WIDE) => ({
  w: map.width - map.left - map.right,
  h: map.height - map.top - map.bottom,
});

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

function CompoundMap({ data, shown, picked, onPick, onEnlarge }: {
  data: Enriched[]; shown: Set<string>; picked: string; onPick: (id: string) => void;
  /* Absent in the copy that is already full size. */
  onEnlarge?: () => void;
}) {
  const narrow = useMediaQuery("(max-width: 680px)");
  const MAP = narrow ? MAP_TALL : MAP_WIDE;
  const PLOT = plotOf(MAP);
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
  }, [MAP]);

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
      {onEnlarge && <>
        {" "}
        <button className="link-button" onClick={onEnlarge}>Open it full size ⤢</button>
      </>}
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
        {/* Fanned outwards from their own lines. The two edges are 0.15
            apart, which in the portrait frame is narrower than one of these
            labels, so both set to the right of their line ran into each
            other. */}
        {BAND_EDGES.map((edge, index) => <g key={edge}>
          <line x1={atX(edge)} y1={MAP.top} x2={atX(edge)} y2={atY(0)} />
          <text x={atX(edge) + (index === 0 ? -4 : 4)} y={atY(0) - 6}
            textAnchor={index === 0 ? "end" : "start"}>
            band {edge.toFixed(2)}
          </text>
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
        {/* The end ticks are anchored to their own ends. Centred, the last
            one hangs half its width past the plot and off the viewBox, which
            is what clipped the 1.00 at the right-hand end. */}
        {TICKS.map(tick => <text key={`x${tick}`} className="tick-label"
          x={atX(tick)} y={atY(0) + 16}
          textAnchor={tick === 0 ? "start" : tick === 1 ? "end" : "middle"}>
          {tick.toFixed(2)}
        </text>)}
        {/* Right, not left: the cut annotation claims the top left corner,
            because the cut falls near the top of the score axis. */}
        <text className="axis-title" x={MAP.left + PLOT.w} y={MAP.top - 10}
          textAnchor="end">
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
            of the plot is empty at every height. Clamped out of the plot when
            the line sits too near the top to label from inside it, which at
            a cut of 0.98 is always: below that clamp the label was printed
            across the band of dots scoring 0.99 and 1.00. */}
        <text x={MAP.left + 6}
          y={Math.max(MAP.top - 10, atY(cut.score) - 8)}>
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
    {/* On a phone the readout is a panel below the map rather than a card
        floated over it, so the inline placement is left off there and
        App.css puts it in flow. A 17rem card covered most of the screen and
        sat on the very dots it was describing. */}
    {hovered && hoveredAt && <div className="map-pop" role="tooltip"
      style={narrow ? undefined : {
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
  const [slot, setSlot] = useState("all");
  const [openId, setOpenId] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [mapBig, setMapBig] = useState(false);

  const bandTest = (BANDS.find(item => item.key === band) ?? BANDS[0]).test;
  // One definition of the twelve-slot line for the map's plane and every
  // row's explanation of why it is or is not inside it.
  const cut = useMemo(() => twelveSlotCut(data), [data]);

  /* Whether a compound made the twelve is what this page is about, and it
     was the one thing a reader could see on every row but not select by. */
  const slotCounts = useMemo(() => {
    const tally = { clear: 0, tied: 0, out: 0 };
    for (const item of data) {
      const standing = standingOf(item, cut);
      if (standing) tally[standing.kind] += 1;
    }
    return tally;
  }, [data, cut]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = data.filter(item => {
      if (!bandTest(item.nearest.similarity)) return false;
      if (slot !== "all" && standingOf(item, cut)?.kind !== slot) return false;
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
        default: return a.rank - b.rank;
      }
    };
    // Rank is the stable fallback so equal keys never reorder arbitrarily.
    return rows.sort((a, b) => compare(a, b) * sort.dir || a.rank - b.rank);
  }, [data, query, outcome, agreement, measured, slot, cut, sort, bandTest]);

  const shownIds = useMemo(() => new Set(filtered.map(item => item.id)), [filtered]);

  const toggleSort = (key: SortKey) => setSort(current =>
    current.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: 1 });

  const ariaSort = (key: SortKey) =>
    sort.key !== key ? "none" : sort.dir === 1 ? "ascending" : "descending";

  const reset = () => {
    setQuery(""); setOutcome("all"); setAgreement("all");
    setMeasured("all"); setBand("all"); setSlot("all");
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
  /* Six controls side by side are a toolbar on a desktop and a stack most of
     a screen tall on a phone, pushing the table they filter out of sight. So
     a phone opens on the table and the count, with the filters a tap away.
     The toggle carries how many are on, because a filter the reader cannot
     see is one they can forget is narrowing what they are looking at. */
  const narrow = useMediaQuery("(max-width: 680px)");
  const [filtersShown, setFiltersShown] = useState(false);
  const activeFilters = [
    query !== "", outcome !== "all", agreement !== "all",
    measured !== "all", band !== "all", slot !== "all",
  ].filter(Boolean).length;
  const filtersOn = activeFilters > 0;

  return <main className="bench">
    <div className="bench-head">
      <div>
        <h1>Compound register</h1>
      </div>
      {/* Three, in words a reader of this page can act on. "compounds" was
          the same number as the running head directly above it; "vs lookup"
          and "median sim." were terms of art explained nowhere here, and
          both are still available — one as a filter with its own count, the
          other on Findings, where there is room to say what it means. */}
      {/* The figures and the line qualifying them are one flex item, not
          two. As siblings of the heading they were separated by the head's
          own 2rem gap, which put the qualifier nearer the paragraph below
          it than the numbers it qualifies. */}
      <div className="bench-figures">
        <dl className="bench-stats">
          <div><dt>model errors</dt><dd>{summary.errors}</dd></div>
          <div><dt>measured inactive</dt><dd>{summary.inactiveTotal}</dd></div>
          {cut && <div>
            <dt>tied at the cut</dt><dd>{cut.tied}</dd>
          </div>}
        </dl>
        {/* These three describe the whole held-out set and do not move with
            the filters. Directly above a filter bar that is worth saying,
            and saying it costs one line. */}
        <p className="bench-stats-note">
          across all {summary.total}, not the current filter
        </p>
      </div>
    </div>

    {/* What the columns are, and which of them the model produced, said
        before the table rather than left to be worked out from it: that
        division is the project's whole claim. The instruction to filter,
        sort and export that used to end this paragraph is gone, because the
        controls for all three are visible directly below it. */}
    <p className="bench-note">
      Every held-out compound. <b>Score and the model's prediction are
      estimates; the IC50 and the measured label are what a laboratory
      found.</b> Each row says whether the compound made the {SLOTS} slots the
      lab has, and opening one shows what decided that, with the ChEMBL
      records behind the label.
    </p>

    {narrow && <div className="filters-bar">
      <button className="map-button" aria-expanded={filtersShown}
        aria-controls="register-filters"
        onClick={() => setFiltersShown(shown => !shown)}>
        Filters{activeFilters ? ` · ${activeFilters} on` : ""}{" "}
        {filtersShown ? "▴" : "▾"}
      </button>
      {/* The key and its direction are one control and wrap as one. Left as
          siblings of the filters button, the direction wrapped to a line of
          its own and sat under the page's left margin, a lone arrow with
          nothing to say what it pointed at. A div rather than a label, so
          the arrow is not inside the select's own label. */}
      <div className="sort-control">
        <span id="sort-by">Sort by</span>
        <select aria-labelledby="sort-by" value={sort.key}
          onChange={event => setSort({ key: event.target.value as SortKey, dir: 1 })}>
          {SORT_KEYS.map(key => <option key={key} value={key}>{SORT_MENU[key]}</option>)}
        </select>
        <button className="sort-dir"
          aria-label={sort.dir === 1 ? "Sort descending" : "Sort ascending"}
          onClick={() => setSort(current => ({ ...current, dir: current.dir === 1 ? -1 : 1 }))}>
          {sort.dir === 1 ? "▲" : "▼"}
        </button>
      </div>
    </div>}

    <div className="controls" id="register-filters"
      hidden={narrow && !filtersShown}>
      <label className="control grow">
        <span>Search</span>
        <input value={query} onChange={event => setQuery(event.target.value)}
          placeholder={narrow
            ? "chembl id, smiles, scaffold"
            : "chembl id, smiles, scaffold, assay, document"} />
      </label>
      {/* Named for what they select on, in the page's own words. "Outcome",
          "vs lookup" and "Nearest sim." each needed a definition this page
          does not carry: the first two are about the model, the third is a
          similarity, and the labels now say so. */}
      <label className="control">
        <span>Twelve slots</span>
        <select value={slot} onChange={event => setSlot(event.target.value)}>
          <option value="all">all</option>
          <option value="clear">inside the {SLOTS} ({slotCounts.clear})</option>
          <option value="tied">tied at the cut ({slotCounts.tied})</option>
          <option value="out">outside ({slotCounts.out})</option>
        </select>
      </label>
      <label className="control">
        <span>Model was</span>
        <select value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="all">all</option>
          <option value="wrong">wrong ({summary.errors})</option>
          <option value="correct">correct ({summary.model})</option>
        </select>
      </label>
      <label className="control">
        <span>Measured as</span>
        <select value={measured} onChange={event => setMeasured(event.target.value)}>
          <option value="all">all</option>
          <option value="active">active ({summary.activeTotal})</option>
          <option value="inactive">inactive ({summary.inactiveTotal})</option>
        </select>
      </label>
      <label className="control">
        <span>Plain lookup</span>
        <select value={agreement} onChange={event => setAgreement(event.target.value)}>
          <option value="all">all</option>
          <option value="disagree">disagrees ({summary.disagreements})</option>
          <option value="agree">agrees ({summary.total - summary.disagreements})</option>
        </select>
      </label>
      <label className="control">
        <span>Similar to training</span>
        <select value={band} onChange={event => setBand(event.target.value)}>
          {BANDS.map(item => <option key={item.key} value={item.key}>
            {item.key === "all" ? "all" : item.label}
          </option>)}
        </select>
      </label>
    </div>

    {/* How many compounds the filters leave is the answer to every question
        asked above, and it used to be legible only inside the export
        button's label. It leads the bar now, and the button says what it
        does. role=status so a screen reader hears the count change. */}
    <div className="result-bar">
      <p className="result-count" role="status">
        {filtered.length === data.length
          ? <>All <b>{data.length}</b> compounds</>
          : <><b>{filtered.length}</b> of {data.length} compounds</>}
      </p>
      <div className="result-actions">
        {filtersOn && <button className="link-button" onClick={reset}>clear filters</button>}
        <button className="map-button" aria-expanded={mapOpen}
          onClick={() => setMapOpen(open => !open)}>
          {mapOpen ? "Hide compound map" : "View compound map"}
        </button>
        {/* Not on a phone. A CSV downloaded there is a file with nowhere to
            go, and this is the one filled button on the page, so it was
            taking the most attention for the least use. */}
        {!narrow && <button className="export-button" disabled={filtered.length === 0}
          onClick={() => exportCsv(filtered)}>
          Export CSV ↓
        </button>}
      </div>
    </div>

    {/* Mounted only while open, so the settling animation runs each time it is
        opened rather than once per page load. */}
    {mapOpen && <CompoundMap data={data} shown={shownIds}
      picked={openId} onPick={pickFromMap}
      onEnlarge={() => setMapBig(true)} />}

    {/* Picking a compound in the full-size map closes it: the point of
        picking one is to read its row, and the row is on the page behind. */}
    <Plate open={mapBig} onClose={() => setMapBig(false)} label="Compound map">
      <CompoundMap data={data} shown={shownIds} picked={openId}
        onPick={id => { setMapBig(false); pickFromMap(id); }} />
    </Plate>

    {filtered.length === 0
      ? <p className="empty-state" role="status">
          No compound matches these filters.{" "}
          <button className="link-button" onClick={reset}>Clear them</button>
        </p>
      : <table className="register">
          <thead>
            <tr>
              {(["rank", "id", "score", "nearest", "ic50", "measured"] as SortKey[])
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
      was at or below {CUTOFF_NM.toLocaleString()} nM, and{" "}
      {data.filter(item => item.evidenceGrade === "C").length} of {summary.total}{" "}
      labels here rest on a single measurement. Open a row and follow the
      source before relying on one. Scores are activity estimates, not
      calibrated probabilities. To score compounds of your own, run{" "}
      <code>python -m src.egfrank.predict_l858r --input candidates.csv</code> against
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
      {/* No structure thumbnail here: at 48px a drawn structure is
          unreadable as chemistry and loud as a mark. The depiction opens
          with the row instead, at a size where it can be read. */}
      <td>
        <div className="identity">
          <div>
            <button className="row-open" aria-expanded={open}
              onClick={() => setOpen(open ? "" : candidate.id)}>
              {candidate.id}
            </button>
            {/* Whether it made the twelve is the decision the whole project
                is about, so it is the one thing the collapsed row says about
                a compound beyond its numbers. */}
            {standing && <span className={`slot-note is-${standing.kind}`}>
              {standing.short}
              {candidate.tieCount > 1
                && <i> · tied with {candidate.tieCount - 1} at {candidate.score.toFixed(2)}</i>}
            </span>}
          </div>
        </div>
      </td>
      {/* The data-labels are for the narrow layout, where the table head is
          gone and these three would otherwise be bare numbers down the row:
          App.css sets them before the value there and nowhere else. The
          wording separates the model's estimate from the measurement, which
          is the division the whole page turns on. */}
      <td className="numeric mono-cell" data-label="Model score">
        {candidate.score.toFixed(2)}
      </td>
      {/* No "vs lookup" flag: it fires on a quarter of the rows, to say what
          the controls above already offer as a filter with its own count. */}
      <td className="numeric" data-label="Similar to training">
        <span className="neighbour">{candidate.nearest.similarity.toFixed(2)}</span>
      </td>
      <td className="numeric mono-cell" data-label="Measured IC50">
        {formatIC50(candidate)}
      </td>
      {/* One verdict column, not two: the measured label and the model's
          prediction agree on most rows, so the label is stated and only
          disagreement is marked. */}
      <td>
        <span className={`verdict ${candidate.label}`}>{candidate.label}</span>
        {!correct && <span className="missed">
          model said {candidate.predictedLabel}
        </span>}
      </td>
    </tr>

    {open && <tr className="detail-row">
      <td colSpan={6}>
        <div className="detail-panel">
          <img className="detail-structure" src={structureUrl(candidate.structure)}
            width={280} height={180} loading="lazy" decoding="async"
            alt={`Structure depiction of ${candidate.id}`} />
          {/* Why this compound was or was not chosen: one sentence carrying
              its own numbers, first, because with twelve slots that is the
              question the row was opened to ask. */}
          {standing && <p className={`choice is-${standing.kind}`}>
            {standing.sentence}
            {standing.cost && <b> {standing.cost}</b>}
          </p>}

          {/* Only what the collapsed row cannot say: where the label comes
              from, and how to check it. */}
          <dl>
            <dt>Evidence</dt>
            <dd>
              {candidate.measurements} eligible IC50{" "}
              measurement{candidate.measurements === 1 ? "" : "s"}
              {candidate.measurements === 1
                ? ": one paper, so nothing corroborates it"
                : `, which agree on the ${CUTOFF_NM.toLocaleString()} nM cutoff`}
            </dd>

            <dt>Nearest match</dt>
            <dd>
              {candidate.nearest.similarity.toFixed(2)} similar to{" "}
              <a href={chemblUrl("compound", candidate.nearest.id)}
                target="_blank" rel="noreferrer">{candidate.nearest.id}</a>{" "}
              in training, which is {candidate.nearest.label}
              {disagrees ? ", so a plain lookup would disagree" : ""}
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

/* Built from the summary rather than written down. Four of these cells used
   to be literals — "329 validated compounds — 281 active, 48 inactive", "263
   training compounds", "58 of 66 correct, against 56" — which meant a retrain
   could change the Findings table beside them and leave this one asserting the
   old figures, with nothing to fail. Every number here now comes from the same
   export Findings reads, or from a constant the tests pin. */
function stagesFor(summary: Summary) {
  const validated = SPLIT_GAP.compounds;
  const active = SHIPPED_CUTOFF.active;
  return [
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
    decision: `Call a compound active only when every eligible result was at or below ${CUTOFF_NM.toLocaleString()} nM.`,
    output: `${validated} validated compounds: ${active} active, ${validated - active} inactive.`,
    script: "validate_l858r_dataset.py",
  },
  {
    title: "Split and training",
    action: "Keep chemically related compounds together, freeze the test set, and compare models using grouped training-only validation.",
    decision: "Select the class-balanced random forest without touching the held-out compounds.",
    output: `${validated - summary.total} training compounds and a saved, checksummed model.`,
    script: "split_data.py · train.py",
  },
  {
    title: "Evaluation",
    action: "Score the held-out compounds once with the frozen model, alongside both baselines.",
    decision: "Report the margin over each baseline, the class-specific errors and the score ties, not overall accuracy alone.",
    output: `${summary.model} of ${summary.total} correct, against ${summary.majority} for predicting active every time.`,
    script: "evaluate.py · analyze_distance.py",
  },
  ];
}

function MethodPage({ summary }: { summary: Summary }) {
  return <main className="paper">
    <p className="running-head">
      Method · How the model was built, and frozen
    </p>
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

    <TableFigure id="table-4-caption" wide caption={<>
      <b>Table 4</b>
      The four stages, the decision that constrained each one, what it
      produced, and the scripts that do it under <code>src/egfrank/</code>.
    </>}>
      <table className="data-table is-prose" aria-describedby="table-4-caption">
        <thead>
          <tr>
            <th scope="col">Stage</th>
            <th scope="col">Decision</th>
            <th scope="col">Output</th>
          </tr>
        </thead>
        <tbody>
          {stagesFor(summary).map((stage, index) => <tr key={stage.title}>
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
    </TableFigure>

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

    {/* The second-target run on Background measures what happens when the
        same experiment is given a minority class ten times larger: the
        headline gap disappears, which is what the sentence above explains. */}
    <p>
      That sensitivity is not hypothetical. Repeating this project's split
      experiment on a target whose test sets hold about{" "}
      <N>{SECOND_TARGET.testInactive}</N> inactive compounds instead of{" "}
      <N>{summary.inactiveTotal}</N> removed the entire{" "}
      <N>{SPLIT_GAP.inactivePoints}</N>-point effect it found here.{" "}
      <NavLink className="text-link" to="/background">Background</NavLink>{" "}
      reports both runs. A measurement resting on {summary.inactiveTotal}{" "}
      compounds is fragile in a way no amount of careful method fixes.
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
