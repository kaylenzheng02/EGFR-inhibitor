# Worldbuilding

The scenario this project was designed around:

> A screening system flags 200 promising compounds overnight. The lab can
> afford to test **twelve**. Someone has to choose those twelve.

EGFRank exists to ask what a prediction tool can honestly contribute to that
choice, and how much trust it has earned. This folder is the forward-looking
half: the near-future world in which that decision is made at scale, and by
whom.

It follows one rule, because without it this folder would be science fiction
wearing a lab coat:

> **Every claim is either traced to a measurement in this repository, or marked
> speculative in the text.** Measured claims cite the file they come from.
> Speculative claims are labelled and presented as scenarios that could be
> wrong, not predictions.

The rule matters here more than usual. The project's central measured result is
that the model **cannot produce a top twelve**: 164 of the 320 held-out
compounds share the single highest score of 1.00, and the prototype orders them
by ChEMBL identifier because nothing else is available to order them by. A
worldbuilding document that extrapolated confidently from a 95.6% accuracy
figure would be making exactly the error the benchmark was built to expose.

## Contents

| Document | What it is |
| --- | --- |
| [bottlenecks.md](bottlenecks.md) | Four measured reasons the ranking cannot choose the twelve by itself. The load-bearing document. |
| [the-twelve-slots.md](the-twelve-slots.md) | The near-future scenario: who decides, on what grounds, and who benefits. Speculative, and labelled as such. |

Interface and pipeline sketches live in [`../sketches`](../sketches).

## Why the measurements come first

The two central questions behind the project are about authority, not accuracy:

1. Will AI-driven drug discovery make healthcare more accessible?
2. Should economic profitability influence which diseases receive research
   funding?

Neither can be argued from an accuracy figure. They can be argued from what the
accuracy figure turns out to be made of — a model that mostly agrees with a
constant guess, that cannot separate half its candidates from each other, and
that is most reliable on chemistry closely resembling what it has already seen.
Those are the measured facts in [bottlenecks.md](bottlenecks.md), and they are
what decide whether a ranking is evidence or a tiebreaker wearing a score.

A condensed version of both documents is the frontend's overview page, which is
the project's primary statement rather than an introduction to it.
