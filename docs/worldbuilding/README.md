# Worldbuilding

This folder holds the forward-looking half of EGFRank: what the benchmark's
measured limits imply about a future in which computational models are expected
to carry drug discovery.

It follows one rule, because without it this folder would be science fiction
wearing a lab coat:

> **Every claim is either traced to a measurement in this repository, or marked
> speculative in the text.** Measured claims cite the file they come from.
> Speculative claims are labelled `Speculative:` and are presented as scenarios
> that could be wrong, not predictions.

The rule exists because the project's own finding is about overclaiming. A model
that scores 87.9% on held-out compounds sounds like a capable instrument until
you measure what predicting "active" for everything scores — 84.8% — and the
distinction between a result and an artefact becomes the whole story. A
worldbuilding document that extrapolated from the 87.9% would reproduce exactly
the error the benchmark was built to detect.

## Contents

| Document | What it is |
| --- | --- |
| [bottlenecks.md](bottlenecks.md) | The four measured constraints, with their evidence. The load-bearing document. |
| [two-futures.md](two-futures.md) | Two 2040 scenarios that differ only in which bottleneck gets solved. Speculative, and labelled as such. |

Interface and pipeline sketches live in [`../sketches`](../sketches).

A condensed version of both documents is the frontend's overview page, which is
the project's primary statement rather than an introduction to it.

## How this connects to the code

The benchmark is the evidence base, not an illustration. Each bottleneck in
[bottlenecks.md](bottlenecks.md) names the script that measures it and the
report it writes, so a reader can regenerate the number rather than take it on
trust. The frontend's `/findings` and `/method` pages report those measurements
in full; this folder is the long form of the argument the overview makes, and
where it is allowed to extend past what was measured, under a label.
