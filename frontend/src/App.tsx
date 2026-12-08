import { useEffect, useMemo, useState } from "react";
import type { Candidate } from "./types";
import "./App.css";

type Page = "home" | "compounds" | "process";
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
      <button className="logo" onClick={() => setPage("home")} aria-label="Return to homepage">
        <svg className="compound-mark" viewBox="0 0 64 32" aria-hidden="true">
          <path d="M8 16 16 3h16l8 13-8 13H16L8 16Zm32 0h12l6-10M52 16l6 10" />
          <circle cx="8" cy="16" r="2.5" />
          <circle cx="58" cy="6" r="2.5" />
          <circle cx="58" cy="26" r="2.5" />
        </svg>
      </button>
      <nav aria-label="Main navigation">
        <button className={page === "process" ? "active" : ""} onClick={() => setPage("process")}>Research</button>
        <button className={page === "compounds" ? "active" : ""} onClick={() => setPage("compounds")}>Results</button>
      </nav>
    </header>

    {failed ? <main className="message" role="alert">The project data could not be loaded.</main>
      : candidates.length === 0 ? <main className="message" role="status">Loading the project…</main>
      : page === "home" ? <HomePage setPage={setPage} />
      : page === "compounds" ? <CompoundsPage candidates={visible} chosen={chosen} total={filtered.length} query={query} setQuery={setQuery} showAll={showAll} setShowAll={setShowAll} openId={openId} setOpenId={setOpenId} picks={picks} togglePick={togglePick} />
      : <ResearchProcessPage />}
  </div>;
}

function HomePage({ setPage }: { setPage: (page: Page) => void }) {
  return <main className="home-page">
    <section className="hero home-hero">
      <div className="ascii-art-background" aria-hidden="true">
        <ascii-art piece="transverse-longitudinal" look="dots" speed="0.35" mono all />
      </div>
      <div className="hero-copy">
        <span className="hero-kicker">Single-mutant EGFR L858R · Biochemical IC50</span>
        <h1>EGFRank</h1>
        <h2>Structure-based ranking for EGFR L858R inhibition.</h2>
        <p>A class-balanced Random Forest trained on 263 curated ChEMBL compounds and evaluated on a leakage-controlled holdout of 66 compounds.</p>
        <div className="hero-actions"><button onClick={() => setPage("compounds")}>Results</button><button className="secondary" onClick={() => setPage("process")}>Research</button></div>
      </div>
      <div className="hero-metrics" aria-label="Project evidence summary">
        <div><strong>329</strong><span>validated compounds</span></div>
        <div><strong>263</strong><span>training compounds</span></div>
        <div><strong>66</strong><span>held-out compounds</span></div>
        <div><strong>58</strong><span>correct classifications</span></div>
      </div>
    </section>
  </main>;
}

type CompoundsProps = {
  candidates: Candidate[]; chosen: Candidate[]; total: number; query: string; setQuery: (value: string) => void;
  showAll: boolean; setShowAll: (value: boolean) => void; openId: string;
  setOpenId: (id: string) => void; picks: Set<string>; togglePick: (id: string) => void;
};

function CompoundsPage(props: CompoundsProps) {
  return <main>
    <section className="explore-section">
      <div className="section-heading">
        <div><span>Results</span><h2>Why these compounds rank highest</h2></div>
        <label className="search-box"><span className="sr-only">Search compounds</span><input value={props.query} onChange={event => props.setQuery(event.target.value)} placeholder="Search compound ID" /></label>
      </div>
      <div className="results-context"><p>These compounds are ranked by how strongly their molecular structures match patterns the model learned from previously active EGFR L858R inhibitors. The Top 12 received the highest model scores among 66 held-out test compounds that were not used during training. The ranking does not measure safety, selectivity, solubility or clinical effectiveness.</p><div><p><strong>Model performance:</strong> The model identified 55 of 56 active compounds, but only 3 of 10 inactive compounds. It is better at finding likely actives than rejecting inactive compounds.</p><p><strong>Tied scores:</strong> Seven compounds shared the cutoff score of 0.98. Four positions were filled using ChEMBL ID as a reproducible tie-breaker. These are historical evaluation compounds—not newly discovered drug candidates.</p></div></div>
      <TopPicksSection candidates={props.chosen} togglePick={props.togglePick} />
      <div className="list-heading"><h3>Full ranked list</h3><p>Open a compound to review its laboratory result and scientific details.</p></div>
      <div className="column-guide"><span>Compound</span><span>Model score</span><span>Past lab result</span><span>Top 12</span></div>
      <div className="compound-list">
        {props.candidates.map(candidate => <CompoundRow key={candidate.id} candidate={candidate} open={props.openId === candidate.id} setOpen={props.setOpenId} picked={props.picks.has(candidate.id)} togglePick={props.togglePick} full={props.picks.size >= MAX_PICKS} />)}
      </div>
      {!props.query && <button className="show-more" onClick={() => props.setShowAll(!props.showAll)}>{props.showAll ? "Show only the first 12" : `Show all ${props.total} compounds`}</button>}
    </section>
  </main>;
}

function CompoundRow({ candidate, open, setOpen, picked, togglePick, full }: { candidate: Candidate; open: boolean; setOpen: (id: string) => void; picked: boolean; togglePick: (id: string) => void; full: boolean }) {
  return <article className={open ? "compound-row open" : "compound-row"}>
    <button className="row-main" onClick={() => setOpen(open ? "" : candidate.id)} aria-expanded={open}>
      <div className="compound-identity"><img src={candidate.structure} alt="" /><div><strong>{candidate.id}</strong><span>View explanation</span></div></div>
      <div className="plain-score"><strong>{candidate.score.toFixed(2)}</strong><span>{candidate.score >= .8 ? "More promising" : candidate.score >= .5 ? "Middle range" : "Less promising"}</span><i><b style={{ width: `${candidate.score * 100}%` }} /></i></div>
      <div className={`lab-result ${candidate.label}`}><strong>{candidate.label === "active" ? "Active" : "Inactive"}</strong><span>in the past test</span></div>
      <span aria-hidden="true">{open ? "−" : "+"}</span>
    </button>
    <button className={picked ? "pick-button picked" : "pick-button"} onClick={() => togglePick(candidate.id)} disabled={!picked && full}>{picked ? "Chosen" : "Choose"}</button>
    {open && <div className="simple-details">
      <div className="definition"><p><strong>What the lab found</strong>This compound was <b>{candidate.label}</b>. Its measured IC50 was {formatIC50(candidate)}. For this experiment, a lower IC50 means stronger inhibition.</p></div>
      <details><summary>Scientific details</summary><p>Evidence grade {candidate.evidenceGrade} · {candidate.measurements} eligible measurement{candidate.measurements === 1 ? "" : "s"} · Assay {candidate.assayIds.join(", ")}</p><div className="similar-box"><strong>Most similar training compounds</strong>{candidate.trainingAnalogues.map(item => <span key={item.id}>{item.id}<b>{Math.round(item.similarity * 100)}% similar · {item.label}</b></span>)}</div><code>{candidate.smiles}</code></details>
    </div>}
  </article>;
}

function TopPicksSection({ candidates, togglePick }: { candidates: Candidate[]; togglePick: (id: string) => void }) {
  const active = candidates.filter(candidate => candidate.label === "active").length;
  return <section className="merged-top-picks" aria-labelledby="top-picks-title">
    <div><span>Selected test set</span><h3 id="top-picks-title">Top 12</h3><p>These start as the 12 highest-ranked compounds. Remove one here, then choose another from the full list.</p></div>
    <div className="result-summary"><div><strong>{active} of these {candidates.length} compounds were active</strong><p>Because this is a look-back test, we already know the historical laboratory results.</p></div></div>
    <div className="pick-grid">{candidates.map(candidate => <article key={candidate.id}><img src={candidate.structure} alt="" /><div><strong>{candidate.id}</strong><span>Score {candidate.score.toFixed(2)} · Lab result: {candidate.label}</span></div><button onClick={() => togglePick(candidate.id)} aria-label={`Remove ${candidate.id}`}>Remove</button></article>)}</div>
  </section>;
}

const researchStages = [
  {
    title: "Data",
    description: "Start with a dated ChEMBL snapshot and define one question: biochemical inhibition of human EGFR carrying L858R.",
    decision: "Keep the source traceable and separate other mutations, cellular experiments and measurement types.",
    result: "A reproducible source dataset with compound, assay and document links preserved.",
  },
  {
    title: "Validation",
    description: "Review eligible experiments, group measurements by compound and check structures, values and label consistency.",
    decision: "Call a compound active only when all eligible results were at or below 1,000 nM.",
    result: "329 validated compounds: 281 active and 48 inactive.",
  },
  {
    title: "Training",
    description: "Keep chemically related compounds together, freeze the test set and compare models using only grouped training validation.",
    decision: "Select the class-balanced Random Forest without using the 66 held-out compounds.",
    result: "263 training compounds and a saved, checksummed model.",
  },
  {
    title: "Evaluation",
    description: "The frozen model scored the 66 compounds it had never seen during training.",
    decision: "Report the baseline, class-specific errors and tied scores—not only overall accuracy.",
    result: "58 of 66 classified correctly; 11 of the displayed Top 12 were historically active.",
  },
];

function ResearchProcessPage() {
  const [selectedStage, setSelectedStage] = useState(0);
  const stage = researchStages[selectedStage];

  return <main className="subpage process-page">
    <span className="plain-label">Research process</span>
    <h1>From source data to a tested model</h1>
    <p className="subpage-intro">First, understand the biological target and the limits of the question. Then explore the four stages used to build and evaluate the model.</p>

    <section className="research-context" aria-labelledby="research-context-title">
      <div className="context-heading"><span>Biological context</span><h2 id="research-context-title">Why EGFR L858R matters</h2><p>The project focuses on one specific mutation and one laboratory endpoint. These definitions explain what that means before the modeling process begins.</p></div>
      <div className="context-grid">
        <article><h3>What is EGFR?</h3><p>EGFR is a receptor protein involved in signaling pathways that control cell growth, division and survival. Changes in the EGFR gene can disrupt this signaling and contribute to cancer-cell growth.</p><a href="https://www.cancer.gov/publications/dictionaries/cancer-terms/def/egfr" target="_blank" rel="noreferrer">NCI definition</a></article>
        <article><h3>What is L858R?</h3><p>L858R is an activating mutation in exon 21 of EGFR. Its name describes a change at position 858 of the protein, where leucine is replaced by arginine. The change affects the kinase region targeted by EGFR inhibitors.</p></article>
        <article><h3>Why does it matter in NSCLC?</h3><p>L858R is found in tumors from some people with non-small cell lung cancer. It is clinically relevant because approved EGFR-targeted treatments specifically include tumors with exon 21 L858R mutations.</p><a href="https://www.fda.gov/drugs/cancer-approvals/fda-approves-osimertinib-chemotherapy-egfr-mutated-non-small-cell-lung-cancer" target="_blank" rel="noreferrer">FDA treatment context</a></article>
        <article><h3>What does EGFRank test?</h3><p>EGFRank asks whether molecular structure can help rank compounds for biochemical inhibition of single-mutant EGFR L858R. It models laboratory IC50 activity—not patient response, tumor response, safety, selectivity or clinical effectiveness.</p></article>
      </div>
    </section>

    <section className="interactive-process" aria-labelledby="process-title">
      <div className="process-heading"><span>Model workflow</span><h2 id="process-title">Explore the research process</h2><p>Select a stage to bring its decisions and output into focus.</p></div>
      <div className="process-track" role="tablist" aria-label="Research stages">
        {researchStages.map((item, index) => <button key={item.title} role="tab" aria-selected={selectedStage === index} aria-controls="selected-stage" className={selectedStage === index ? "active" : ""} onClick={() => setSelectedStage(index)}><span>{index + 1}</span><strong>{item.title}</strong></button>)}
      </div>

      <article className="stage-focus" id="selected-stage" role="tabpanel" key={stage.title} aria-live="polite">
        <header><span>Stage {selectedStage + 1} of {researchStages.length}</span><h2>{stage.title}</h2></header>
        <p>{stage.description}</p>
        <dl><div><dt>Key decision</dt><dd>{stage.decision}</dd></div><div><dt>Output</dt><dd>{stage.result}</dd></div></dl>
        <div className="stage-controls">
          <button onClick={() => setSelectedStage(index => index - 1)} disabled={selectedStage === 0}>← Previous step</button>
          <button onClick={() => setSelectedStage(index => index + 1)} disabled={selectedStage === researchStages.length - 1}>Next step →</button>
        </div>
      </article>
    </section>

    <a className="method-download" href={`${import.meta.env.BASE_URL}methodology.md`} download>Download the full methodology</a>
  </main>;
}

export default App;
