# The twelve slots

> **Speculative.** The measurements this argument rests on are in
> [bottlenecks.md](bottlenecks.md) and are reproducible from this repository.
> The world described here is not a prediction. It is a near-future scenario —
> roughly a year out, requiring no new technology — and it could be wrong.

## Monday morning

A researcher at a cancer drug discovery lab opens her dashboard. Overnight the
integrated prediction system has worked through more than 8,000 candidate
compounds and classified about 200 as promising. Her lab can afford to test
**twelve**.

Before she commits weeks of work to the first twelve names on the screen, she
wants to know two things: what earned these compounds their scores, and how
often a ranking like this has been right.

The second question has an answer, and it is not the one the interface implies.
On the benchmark behind this project, the model is 95.6% accurate — and
predicting "active" for everything is 87.2% accurate. Its genuine contribution
is identifying 29 of 41 inactive compounds, which is worth real money to
someone with twelve slots. But the first question has no answer at all, because
**164 of the 320 held-out compounds share the top score of 1.00**. Her top
twelve is twelve names pulled from a 164-way tie, ordered by database
identifier.

She is not being given a ranking. She is being given a shortlist that looks
like a ranking, and the difference is invisible unless someone builds an
interface that admits it.

## What fills the gap

A tie of 164 does not stop a decision from being made. Twelve compounds still
get tested on Monday. The score simply stops being what decides, and something
else moves into the space it leaves.

*Speculative from here.* In a world where this allocation happens thousands of
times a day across the industry, the candidates for what fills that gap are
roughly:

- **Chemical diversity** — pick twelve compounds unlike each other, to learn
  more per experiment. Defensible, and the measurements support it: accuracy
  collapses away from familiar chemistry, so the unfamiliar candidates are
  where the model is least informative and the experiment most informative.
- **Cost and convenience** — pick what is cheap to acquire and quick to assay.
  Invisible in any published result.
- **What the lab already believes** — pick the compounds that confirm the
  current hypothesis, because a confirming result is easier to publish.
- **Expected commercial return** — pick what a funder or investor will want to
  see progressed.

Nothing in the score distinguishes between these. All four produce a list of
twelve compounds, all drawn from the same tie, all equally consistent with the
model's output. The ranking cannot referee the choice, but it can lend it the
appearance of having been computed.

## Where it goes wrong

Two candidates reach the dashboard. One has a high prediction score and targets
a common cancer. The other has a lower confidence score and targets a rare
cancer with almost no existing treatment options.

The system recommends the first: stronger computational evidence, and greater
commercial potential. The second is deprioritised.

The thing worth noticing is that the recommendation is *not wrong on its own
terms*. The first candidate does have more supporting data. But the measurements
say why it has more data: the model is most confident about chemistry resembling
compounds already published, and compounds get published when someone funded the
work. Common diseases attract funding, funding produces measurements,
measurements produce model confidence, and model confidence is then presented as
a scientific reason to fund the common disease again. The rare-disease candidate
scores lower partly *because* it has been neglected.

A score that quietly encodes the field's existing funding pattern, and is then
used to allocate funding, is a loop. The loop is not malicious and no one in it
has to make a mistake. It just needs confidence to be mistaken for evidence,
and for nobody to print the baseline next to the result.

## The two questions, taken seriously

**Will AI-driven drug discovery make healthcare more accessible?**

Partly, and not automatically. The measured upside is real: identifying 29 of
41 inactive compounds means a lab with twelve slots wastes fewer of them, and
cheaper triage genuinely lowers the cost of asking a question. That helps small
labs more than large ones, which pushes toward access.

But the same measurements show the mechanism pointing the other way. The model
is most reliable where the published record is densest, and the record is
densest where money has already been spent. A tool that is most trustworthy on
well-funded chemistry, deployed to decide what gets funded, concentrates
attention rather than spreading it. Access is not a property of the model. It
depends on whether the record it learns from is broadened on purpose, and on
whether the interface tells a researcher when the model has nothing to say.

**Should economic profitability influence which diseases receive research
funding?**

It already does, and the interesting version of the question is narrower:
should profitability be allowed to operate *through* a confidence score, where
it is no longer visible as a value judgement?

That one has a defensible answer of no, and it does not require settling the
larger funding argument. A lab choosing the common-cancer candidate for
commercial reasons has made a decision it can be held to. A system that
surfaces the same candidate as the higher-scoring option has made the same
decision while presenting it as a measurement. The first is a priority; the
second is a priority disguised as a fact. Whatever one believes about
profitability in research, the disguise is the part worth refusing.

## What this asks of the tool

The useful conclusion is not that ranking tools should not be built. It is a
short list of things a tool has to do before it is trusted with twelve slots —
and these are all things EGFRank does, which is the only claim this project can
actually support:

1. **Print the baseline next to the result.** 95.6% means nothing without 87.2%
   beside it.
2. **Show the ties.** If the twelfth and thirteenth compounds have the same
   score, the interface says so instead of ordering them silently.
3. **Report distance from the evidence.** A prediction about unfamiliar
   chemistry is a different object from a prediction about a close analogue, and
   should not be displayed as the same kind of number.
4. **Make the ground truth traceable.** Every label in this project links to
   the assay and the paper it came from, and carries a grade recording how many
   measurements support it — usually one.
5. **Separate what was measured from what was estimated.** A scientist measured
   the IC50. The model estimated a likelihood. Keeping those visibly distinct is
   what lets a researcher disagree with the model.

None of the five improves the prediction. All five are about preserving the
researcher's ability to make the decision — which, given a 164-way tie, is
where the decision actually lives.

## Scope

This is early-stage research, and the model answers one narrow question:
whether a compound meets a laboratory cutoff for EGFR inhibition. Whether a
compound could help someone with NSCLC would additionally require evidence
about its behaviour in cells, its safety, and its behaviour in the body. The
purpose here is to make the first selection of experiments better informed —
and to be honest about how much better.
