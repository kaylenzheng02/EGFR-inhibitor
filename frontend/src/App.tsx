import { useEffect, useMemo, useState } from "react";
import {
  Activity, Atom, Beaker, BookOpen, Check, ChevronDown, CircleHelp,
  Database, FlaskConical, GitBranch, ListChecks, Plus, Search,
  ShieldCheck, Target, X,
} from "lucide-react";
import AsciiMolecule from "./AsciiMolecule";
import type { Candidate } from "./types";
import "./App.css";

type Page = "home" | "compounds" | "top12" | "process" | "about";
const MAX_PICKS = 12;

function formatIC50(candidate: Candidate) {
  return candidate.low === candidate.high
    ? `${candidate.low.toLocaleString()} nM`
    : `${candidate.low.toLocaleString()}–${candidate.high.toLocaleString()} nM`;
}

function App() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState<Page>("home");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState("");
  const [picks, setPicks] = useState<Set<string>>(new Set());

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/l858r_candidates.json`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Data unavailable");
        return response.json() as Promise<Candidate[]>;
      })
      .then(data => {
        const sorted = [...data].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        setCandidates(sorted);
        setPicks(new Set(sorted.slice(0, MAX_PICKS).map(candidate => candidate.id)));
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return candidates.filter(candidate => !needle || candidate.id.toLowerCase().includes(needle));
  }, [candidates, query]);
  const visible = showAll || query ? filtered : filtered.slice(0, 12);
  const chosen = candidates.filter(candidate => picks.has(candidate.id));

  function togglePick(id: string) {
    setPicks(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_PICKS) next.add(id);
      return next;
    });
  }

  return <div className="site-shell">
    <header className="site-header">
      <button className="logo" onClick={() => setPage("home")}><span><Atom size={22} /></span><strong>EGFRank</strong></button>
      <nav aria-label="Main navigation">
        <button className={page === "home" ? "active" : ""} onClick={() => setPage("home")}>Home</button>
        <button className={page === "process" ? "active" : ""} onClick={() => setPage("process")}>Research</button>
        <button className={page === "compounds" ? "active" : ""} onClick={() => setPage("compounds")}>Results</button>
        <button className={page === "top12" ? "active" : ""} onClick={() => setPage("top12")}>Top 12 <b>{picks.size}</b></button>
        <button className={page === "about" ? "active" : ""} onClick={() => setPage("about")}>About</button>
      </nav>
    </header>

    {failed ? <main className="message" role="alert"><X /> The project data could not be loaded.</main>
      : candidates.length === 0 ? <main className="message" role="status"><Activity className="spin" /> Loading the project…</main>
      : page === "home" ? <HomePage setPage={setPage} />
      : page === "compounds" ? <CompoundsPage candidates={visible} total={filtered.length} query={query} setQuery={setQuery} showAll={showAll} setShowAll={setShowAll} openId={openId} setOpenId={setOpenId} picks={picks} togglePick={togglePick} />
      : page === "top12" ? <TopPicksPage candidates={chosen} togglePick={togglePick} goToCompounds={() => setPage("compounds")} />
      : page === "process" ? <ResearchProcessPage /> : <AboutPage />}
  </div>;
}

function HomePage({ setPage }: { setPage: (page: Page) => void }) {
  return <main className="home-page">
    <section className="hero home-hero">
      <AsciiMolecule />
      <div className="hero-copy">
        <h1>EGFRank</h1>
        <h2>Evidence-aware compound prioritization for EGFR L858R</h2>
        <p>Can chemical structure help researchers decide which compounds should be tested first? This project follows the evidence from raw ChEMBL records to a trained and independently tested model.</p>
        <div className="hero-actions"><button onClick={() => setPage("compounds")}>Explore the results</button><button className="secondary" onClick={() => setPage("process")}>See the research process</button></div>
        <span className="hero-status"><ShieldCheck size={15} /> Retrospective laboratory benchmark · Not a clinical model</span>
      </div>
    </section>
  </main>;
}

type CompoundsProps = {
  candidates: Candidate[]; total: number; query: string; setQuery: (value: string) => void;
  showAll: boolean; setShowAll: (value: boolean) => void; openId: string;
  setOpenId: (id: string) => void; picks: Set<string>; togglePick: (id: string) => void;
};

function CompoundsPage(props: CompoundsProps) {
  return <main>
    <section className="explore-section">
      <div className="section-heading">
        <div><span>Explore the results</span><h2>Compounds ranked by the model</h2><p>Start with the first 12, or search for a specific ChEMBL compound ID.</p></div>
        <label className="search-box"><Search size={18} /><span className="sr-only">Search compounds</span><input value={props.query} onChange={event => props.setQuery(event.target.value)} placeholder="Search compound ID" /></label>
      </div>
      <div className="column-guide"><span>Compound</span><span>Model score</span><span>Past lab result</span><span>Top 12</span></div>
      <div className="compound-list">
        {props.candidates.map(candidate => <CompoundRow key={candidate.id} candidate={candidate} open={props.openId === candidate.id} setOpen={props.setOpenId} picked={props.picks.has(candidate.id)} togglePick={props.togglePick} full={props.picks.size >= MAX_PICKS} />)}
      </div>
      {!props.query && <button className="show-more" onClick={() => props.setShowAll(!props.showAll)}>{props.showAll ? "Show only the first 12" : `Show all ${props.total} compounds`} <ChevronDown size={17} className={props.showAll ? "up" : ""} /></button>}
    </section>
  </main>;
}

function CompoundRow({ candidate, open, setOpen, picked, togglePick, full }: { candidate: Candidate; open: boolean; setOpen: (id: string) => void; picked: boolean; togglePick: (id: string) => void; full: boolean }) {
  return <article className={open ? "compound-row open" : "compound-row"}>
    <button className="row-main" onClick={() => setOpen(open ? "" : candidate.id)} aria-expanded={open}>
      <div className="compound-identity"><img src={candidate.structure} alt="" /><div><strong>{candidate.id}</strong><span>View explanation</span></div></div>
      <div className="plain-score"><strong>{candidate.score.toFixed(2)}</strong><span>{candidate.score >= .8 ? "More promising" : candidate.score >= .5 ? "Middle range" : "Less promising"}</span><i><b style={{ width: `${candidate.score * 100}%` }} /></i></div>
      <div className={`lab-result ${candidate.label}`}><strong>{candidate.label === "active" ? "Active" : "Inactive"}</strong><span>in the past test</span></div>
      <ChevronDown className={open ? "up" : ""} size={18} />
    </button>
    <button className={picked ? "pick-button picked" : "pick-button"} onClick={() => togglePick(candidate.id)} disabled={!picked && full}>{picked ? <><Check size={17} /> Chosen</> : <><Plus size={17} /> Choose</>}</button>
    {open && <div className="simple-details">
      <div className="definition"><CircleHelp /><p><strong>What the score means</strong>A higher score means the model leans toward “active.” It is a ranking score, not a percentage chance of success.</p></div>
      <div className="definition"><Beaker /><p><strong>What the lab found</strong>This compound was <b>{candidate.label}</b>. Its measured IC50 was {formatIC50(candidate)}. For this experiment, a lower IC50 means stronger inhibition.</p></div>
      <div className="similar-box"><strong>Most similar compounds the model learned from</strong>{candidate.trainingAnalogues.map(item => <span key={item.id}>{item.id}<b>{Math.round(item.similarity * 100)}% similar · {item.label}</b></span>)}</div>
      <details><summary>Scientific details</summary><p>Evidence grade {candidate.evidenceGrade} · {candidate.measurements} eligible measurement{candidate.measurements === 1 ? "" : "s"} · Assay {candidate.assayIds.join(", ")}</p><code>{candidate.smiles}</code></details>
    </div>}
  </article>;
}

function TopPicksPage({ candidates, togglePick, goToCompounds }: { candidates: Candidate[]; togglePick: (id: string) => void; goToCompounds: () => void }) {
  const active = candidates.filter(candidate => candidate.label === "active").length;
  return <main className="subpage">
    <span className="plain-label"><FlaskConical size={15} /> Example testing list</span>
    <h1>Your top 12</h1>
    <p className="subpage-intro">This list starts with the 12 highest-ranked compounds. You can remove compounds and choose different ones from the main list.</p>
    <div className="result-summary"><Check size={24} /><div><strong>{active} of these {candidates.length} compounds were active</strong><p>Because this is a look-back test, we already know the historical laboratory results.</p></div></div>
    <div className="pick-grid">{candidates.map(candidate => <article key={candidate.id}><img src={candidate.structure} alt="" /><div><strong>{candidate.id}</strong><span>Score {candidate.score.toFixed(2)} · Lab result: {candidate.label}</span></div><button onClick={() => togglePick(candidate.id)} aria-label={`Remove ${candidate.id}`}><X size={17} /></button></article>)}</div>
    <button className="secondary-action" onClick={goToCompounds}>Choose different compounds</button>
  </main>;
}

const researchStages = [
  {
    icon: Target,
    title: "Define one precise question",
    description: "I narrowed the project to biochemical inhibition of human EGFR carrying L858R as its only named mutation.",
    decision: "Keep other mutations, cellular experiments and binding measurements separate.",
    result: "One target, one endpoint and one activity cutoff: 1,000 nM.",
  },
  {
    icon: Database,
    title: "Collect the source records",
    description: "I started from a dated ChEMBL download containing 26,600 EGFR IC50 activity records.",
    decision: "Preserve activity, assay, compound and source-document IDs instead of keeping only a final number.",
    result: "A reproducible source snapshot with a recorded checksum.",
  },
  {
    icon: ListChecks,
    title: "Review the relevant experiments",
    description: "The screen found 473 assay descriptions naming L858R. Forty-seven matched the exact biochemical question and were manually included.",
    decision: "Exclude experiments involving other mutations, cells, growth, viability or a different measurement type.",
    result: "343 eligible measurements after assay and activity-quality checks.",
  },
  {
    icon: ShieldCheck,
    title: "Build and validate the dataset",
    description: "Measurements were grouped by compound and checked for readable structures, valid values and consistent labels.",
    decision: "Call a compound active only when all eligible results were at or below 1,000 nM.",
    result: "329 compounds: 281 active and 48 inactive, with no label conflicts.",
  },
  {
    icon: GitBranch,
    title: "Create a fair training and test split",
    description: "Chemically related compounds and identical model inputs were kept together so close relatives could not leak across the split.",
    decision: "Freeze the test set before model selection and keep it untouched during training.",
    result: "263 training compounds and 66 test compounds with zero recorded leakage.",
  },
  {
    icon: Activity,
    title: "Train and select the model",
    description: "Two Random Forest versions were compared using grouped validation inside the training set only.",
    decision: "Select the class-balanced model because it produced the stronger mean validation ranking.",
    result: "A saved 100-tree Random Forest with checksums for its data and model file.",
  },
  {
    icon: FlaskConical,
    title: "Evaluate the result",
    description: "The frozen model scored the 66 compounds it had never seen during training.",
    decision: "Report the baseline, class-specific errors and tied scores—not only overall accuracy.",
    result: "58 of 66 classified correctly; 11 of the displayed Top 12 were historically active.",
  },
];

function ResearchProcessPage() {
  return <main className="subpage process-page">
    <span className="plain-label"><ListChecks size={15} /> Research process</span>
    <h1>How the project moved from raw records to a tested model</h1>
    <p className="subpage-intro">Each stage had a different purpose: define the biological question, protect data quality, prevent an unfair test, and preserve enough evidence to check every result.</p>

    <div className="process-summary">
      <div><strong>26,600</strong><span>source activity records</span></div>
      <i />
      <div><strong>329</strong><span>validated L858R compounds</span></div>
      <i />
      <div><strong>263 + 66</strong><span>training and test compounds</span></div>
      <i />
      <div><strong>Top 12</strong><span>highest test-set scores</span></div>
    </div>

    <section className="process-timeline">
      {researchStages.map((stage, index) => <article key={stage.title}>
        <div className="stage-marker"><stage.icon /><span>{index + 1}</span></div>
        <div className="stage-content">
          <h2>{stage.title}</h2>
          <p>{stage.description}</p>
          <dl><div><dt>Key decision</dt><dd>{stage.decision}</dd></div><div><dt>Output</dt><dd>{stage.result}</dd></div></dl>
        </div>
      </article>)}
    </section>

    <section className="process-principles">
      <h2>Rules that guided the work</h2>
      <div><p><strong>Do not mix different biological questions.</strong> A biochemical enzyme test is not interchangeable with cell growth or patient response.</p><p><strong>Do not let the model study its final exam.</strong> The 66 test compounds remained outside training and model selection.</p><p><strong>Keep the path back to the source.</strong> Compound, assay, activity and document identifiers remain attached to the processed data.</p></div>
    </section>
  </main>;
}

function AboutPage() {
  return <main className="subpage about-page">
    <span className="plain-label"><BookOpen size={15} /> About this project</span>
    <h1>What EGFRank can—and cannot—tell us</h1>
    <p className="subpage-intro">The project asks whether chemical structure can help researchers prioritize compounds for a laboratory test involving EGFR L858R.</p>
    <div className="about-grid">
      <article><Target /><h2>The question</h2><p>Can past chemical structures and laboratory results help rank other compounds for testing?</p></article>
      <article><ShieldCheck /><h2>The data</h2><p>329 compounds passed the project’s data-quality rules: 281 active and 48 inactive.</p></article>
      <article><Activity /><h2>The result</h2><p>The model correctly classified 58 of 66 held-back compounds. It found 55 of 56 active compounds, but only 3 of 10 inactive compounds.</p></article>
    </div>
    <section className="plain-explanation"><h2>Important limitation</h2><p>Most compound labels come from only one eligible measurement, and inactive compounds are uncommon. The model score is not a clinical probability and does not predict whether a patient will respond to treatment.</p></section>
    <section className="plain-explanation"><h2>A few useful terms</h2><dl><div><dt>EGFR</dt><dd>A protein involved in cell-growth signaling.</dd></div><div><dt>L858R</dt><dd>A particular change in the EGFR protein.</dd></div><div><dt>Active</dt><dd>A compound that met this project’s laboratory cutoff of 1,000 nM or lower.</dd></div><div><dt>IC50</dt><dd>The amount of compound needed to produce half of the measured inhibition. Lower is stronger within the same kind of test.</dd></div></dl></section>
  </main>;
}

export default App;
