# Two futures, 2040

> **Speculative.** Nothing on this page is a measurement or a prediction. These
> are two scenarios built on one question: does the measurement record — the
> fourth bottleneck in [bottlenecks.md](bottlenecks.md) — get fixed or not?
> Every numbered claim in the diagnosis they share is measured; the scenarios
> themselves are not.

The shared starting point is the finding, not the model: a random forest beats
"predict active for everything" by two compounds out of 66, cannot distinguish
54 of them from each other, and is accurate mainly where the chemistry is close
to what it has already seen. The reason is that it learned from a literature
that publishes successes.

Both futures assume models keep improving. They differ only in whether the
record they learn from changes.

---

## Future A — The paper mill

*Speculative: the record stays a publication record.*

Models get much better at the task they are actually given, which is predicting
what a paper would report. Benchmark numbers climb past 95% on public
retrospective splits and keep climbing. Each new architecture is validated the
way the last one was: accuracy on a held-out slice of ChEMBL, with no baseline
reported beside it.

What follows from the four bottlenecks:

- **Interpolation at scale.** Because accuracy tracks distance from training
  data (bottleneck 3), the systems become extremely reliable at proposing
  analogues of known actives. Virtual libraries grow to billions of compounds
  that are all near-neighbours of published chemistry. Scaffold novelty is
  measured and reported; chemical novelty is not.
- **False positives are the product.** Seven of eight errors in this benchmark
  are inactives called active (bottleneck 4). At industrial scale that becomes
  synthesis queues full of compounds that do not work, absorbed as the cost of
  doing business because the failures are never published and so never enter the
  next model's training set. The loop closes on itself.
- **Ties are hidden by interface.** Bottleneck 2 does not disappear; it becomes
  invisible. A ranked list with scores to four decimal places looks decisive.
  Nothing in the presentation tells a chemist that positions 8 through 14 are
  one undifferentiated group ordered by identifier.
- **The field cannot tell.** Without baselines in the literature, there is no
  way to distinguish a genuinely better model from a better-balanced test set.
  Progress is real in the metric and unverifiable in the laboratory.

This future is not a collapse. It is a plateau that reads as progress, and it is
the default — it requires no one to make a mistake, only for evaluation practice
to stay as it is.

---

## Future B — The negative-results commons

*Speculative: the record becomes an experimental record.*

The change is institutional rather than architectural. Assay results are
published whether or not the compound worked, because funders and journals
require deposition of measurements rather than conclusions, and because
automated assay platforms make a negative result cost roughly what a positive
one costs to record.

What follows:

- **A learnable boundary.** Models see measured inactives in proportion to how
  often inactivity actually occurs, rather than 204 out of 1,600. The decision
  boundary becomes something a classifier can locate, and the majority-class
  baseline stops being competitive — which is the first sign a model is doing
  real work.
- **Depth replaces inference.** Where 65 of 66 compounds here rest on a single
  measurement (bottleneck 4), replication becomes ordinary. Label noise can be
  estimated instead of assumed, which puts a measurable ceiling on benchmark
  accuracy and ends the race past it.
- **Uncertainty becomes the output.** With density of measurement known across
  chemical space, a model can report *where* it is interpolating. The useful
  output is not a rank but a pair: a prediction and the distance to the nearest
  evidence supporting it. Bottleneck 3 stops being a hidden failure mode and
  becomes a displayed quantity.
- **Experiments get chosen, not confirmed.** The scarce resource is assay time.
  A model that knows where the record is thin directs experiments to compounds
  that would most reduce uncertainty, rather than to compounds it is already
  confident about.

The hard part of Future B is not the modelling. It is that negative results have
no author incentive, and the work of depositing them falls on people who gain
nothing from it.

---

## What distinguishes them

| | Future A | Future B |
| --- | --- | --- |
| What the model learns | what gets published | what was measured |
| Majority baseline | still competitive | left behind |
| Model's best region | near known chemistry | known, and reported |
| Primary output | a ranked list | a prediction with its evidence distance |
| Cost of a false positive | absorbed, unpublished | measured, fed back |
| What limits progress | evaluation practice | assay throughput |

The two are not separated by a breakthrough. They are separated by whether a
baseline gets printed next to a result — which is a choice about reporting, and
the one thing this project can actually demonstrate at a scale of 66 compounds.

## Where this project sits

EGFRank is a small instance of the Future B discipline applied retrospectively:
it reports the baselines, publishes the ties, measures accuracy against distance
from training data, grades the evidence behind every label, and states in the
interface that the result is retrospective. None of that improves the model. All
of it is what would have to be routine for the second future to be the one that
happens.
