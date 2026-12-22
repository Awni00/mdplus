---
title: How large a batch is worth it?
subtitle: A short bound, and a sweep to test it
date: 2027-03-12
numbering: { sections: true }
---

> [!note] Illustrative
> This note shows what mdplus and its plugins can do. The mathematics is standard; the
> experiment, its numbers and its dates are invented.

Doubling the batch size lets SGD take a step twice as large, and so reach the same loss in half
the steps. This cannot go on forever. A convergence bound (@thm:convergence) says where it
should stop, and a sweep (@tab:sweep) agrees.

## The bound

We minimise $f$ with steps $x_{t+1} = x_t - \eta g_t$, where $g_t$ averages the gradients of $B$
independent samples. Assume that $f$ is $L$-smooth and bounded below by $f^\star$, and that one
sample's gradient is unbiased with variance at most $\sigma^2$. @fig:proof shows how the
argument fits together.

```dot
digraph {
  rankdir=LR; nodesep=0.35; ranksep=0.45
  node [shape=box, style=rounded]
  smooth [label="f is L-smooth", shape=plaintext]
  indep  [label="independent\nsamples", shape=plaintext]
  descent [label="Descent"]
  variance [label="Batch\nvariance"]
  step [label="One step"]
  main [label="Convergence", style="rounded,filled", fillcolor=lightblue]
  scaling [label="Linear\nscaling"]
  smooth -> descent -> step
  indep -> variance -> step
  step -> main [label="sum over t "]
  main -> scaling [label="scale η, B "]
}
```

: How the results depend on each other. Assumptions are in plain text. {#fig:proof}

::: lemma (Descent) {#lem:descent}
For all $x, y$: $\; f(y) \le f(x) + \langle \nabla f(x), y - x \rangle + \tfrac{L}{2} \|y - x\|^2$.
:::

::: lemma (Batch variance) {#lem:variance}
$\mathbb{E}\, \|g_t\|^2 \le \|\nabla f(x_t)\|^2 + \sigma^2 / B$, where the expectation is over the batch at step $t$.
:::

::: lemma (One step) {#lem:step}
If $\eta \le 1/L$, then
$$
\mathbb{E}\, f(x_{t+1}) \le f(x_t) - \frac{\eta}{2} \|\nabla f(x_t)\|^2 + \frac{L \eta^2 \sigma^2}{2B}.
$$
:::

::: proof
Apply @lem:descent with $y = x_{t+1}$ and take expectations. By @lem:variance, the right-hand side is at most
$$
f(x_t) - \eta \Bigl( 1 - \frac{L\eta}{2} \Bigr) \|\nabla f(x_t)\|^2 + \frac{L \eta^2 \sigma^2}{2B},
$$
and $1 - L\eta/2 \ge 1/2$.
:::

::: theorem (Convergence) {#thm:convergence}
If $\eta \le 1/L$, then after $T$ steps
$$
\frac{1}{T} \sum_{t=0}^{T-1} \mathbb{E}\, \|\nabla f(x_t)\|^2
\;\le\; \frac{2\,(f(x_0) - f^\star)}{\eta T} + \frac{L \eta \sigma^2}{B}.
$$ {#eq:bound}
:::

::: proof
Sum @lem:step over $t = 0, \dots, T-1$, use $f(x_T) \ge f^\star$, and multiply by $2 / (\eta T)$.
:::

::: corollary (Linear scaling) {#cor:scaling}
Multiply both $B$ and $\eta$ by $c$. As long as $c\,\eta \le 1/L$, the bound in @eq:bound stays the same
with $T/c$ steps. Once $\eta = 1/L$, a larger batch shrinks only the second term.
:::

So @cor:scaling predicts two regimes: first the number of steps halves with each doubling of the
batch, at no cost in samples; then it levels off, and extra samples are wasted.

## The experiment

@fig:pipeline shows the path from raw images to a row of results. Every 100 steps, the latest
checkpoint is scored on the held-out images. Each run stops when it reaches the target loss, so the runs differ in length, not in quality.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 25, "nodeSpacing": 30}}}%%
flowchart LR
  raw[(Raw images)] -->|90%| train[Train]
  raw -->|10%, held out| done{Loss ≤ 0.25?}
  train -->|checkpoint| done
  done -->|no| train
  done -->|yes| store[(Results store)]
```

: The training pipeline. The loss on held-out images decides when a run stops. {#fig:pipeline}

@fig:config is the configuration of the sweep. The step size grows with the batch up to 0.8, the
largest value at which training was stable; it plays the role of $1/L$.

```yaml
sweep:
  batch_size: [128, 256, 512, 1024, 2048, 4096]
  step_size: min(0.1 * batch_size / 128, 0.8)
train:
  optimizer: sgd
  stop_at: { loss: 0.25 }
  checkpoint_every: 100
slurm: { gpus: 1, time: "04:00:00", requeue: true }
```

: The sweep's configuration, `sweep.yaml`. {#fig:config}

Each batch size is one Slurm job. A job that is preempted resumes from its last checkpoint
(@fig:jobs), so an interruption costs at most 100 steps.

```mermaid
%%{init: {"sequence": {"actorMargin": 30, "width": 120, "mirrorActors": false}}}%%
sequenceDiagram
  participant L as Launcher
  participant S as Slurm
  participant W as Worker
  participant R as Results store
  L->>S: one job per batch size
  S->>W: start
  loop every 100 steps
    W->>R: checkpoint, loss
  end
  opt preempted
    S->>W: stop, restart
    R-->>W: last checkpoint
  end
  W->>R: final metrics
  L->>R: collect the table
```

: How the launcher, Slurm, a worker and the results store interact in one run. {#fig:jobs}

## Results

```csv {file=sweep.csv}
```

: Cost of reaching the target loss, by batch size. Every run uses the configuration in @fig:config. {#tab:sweep}

@tab:sweep shows both regimes of @cor:scaling:

- **Up to 1024**, each doubling of the batch nearly halves the steps, and the number of samples grows by only 11%.
- **Beyond 1024**, the step size is at its limit. Quadrupling the batch saves 9% of the steps and costs 3.6 times the samples.

Validation accuracy varies by half a point, with no clear trend. For this problem, 1024 is the largest batch worth using.

## Timeline

The project takes ten weeks (@fig:timeline). The remaining work is to repeat the sweep with three seeds and on a second dataset.

```mermaid
%%{init: {"gantt": {"useWidth": 720}}}%%
gantt
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  todayMarker off
  section Theory
    Bound and proofs        :done, theory, 2027-01-18, 3w
  section Experiments
    Data pipeline           :done, data, 2027-01-25, 2w
    Batch-size sweep        :done, sweep, after data, 3w
    Three seeds             :active, seeds, 2027-03-08, 1w
    Second dataset          :second, after seeds, 2w
  section Writing
    This note               :done, note, 2027-03-08, 5d
    Paper draft             :paper, after note, 2w
```

: The project's timeline, as of 12 March. {#fig:timeline}
