---
title: A tour of mdplus
subtitle: Every v1 feature on one page
author: [Ada Lovelace, Alan Turing]
date: 2026-11-24
---

This page uses the macros from the config: the Rényi entropy $\Ren<\alpha>[P](X)$ of a variable on $\calX$, a Rényi divergence $\Div<\beta>(P \| Q)$ and a set $\set{x \in \reals \given x > 0}$.

## Math and labels {#sec:math}

Inline math $\paren*{\frac{1}{n}\sum_{i=1}^n x_i}^2$ and a labelled display:

$$
\Expect[x \sim P]*{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)
$$ {#eq:kl}

An unlabelled display is not numbered:

$$
\begin{aligned}
\Var(X) &\eqstep{a}{=} \Expect*{\paren{X - \Expect{X}}^2} \\
&= \Expect{X^2} - \Expect{X}^2.
\end{aligned}
$$

Step $\stepref{a}$ is the definition of the variance, @eq:kl is the KL divergence, and a price of $5 stays text.

## Results {#sec:results}

::: theorem (Chebyshev's inequality) {#thm:chebyshev}
For every random variable $X$ with finite variance and every $t > 0$,
$$
\Prob{\abs{X - \Expect{X}} \geq t} \leq \frac{\Var(X)}{t^2}.
$$ {#eq:chebyshev}
:::

::: proof
Apply Markov's inequality to $\paren{X - \Expect{X}}^2$ and the threshold $t^2$; this gives @eq:chebyshev.
:::

::: lemma {#lem:pinv}
For every matrix $A$, the pseudo-inverse $\pinv+{A}$ satisfies $A \pinv+{A} A = A$.
:::

::: definition (Entropy) {#def:entropy}
For $X \sim P$ on a finite set $\calX$, $\Ren(X) = \Expect[x \sim P]{-\log p(x)} = -\sum_{x} p(x) \log p(x)$.
:::

::: remark*
Starred blocks are unnumbered.
:::

By @thm:chebyshev and [@lem:pinv; @def:entropy], the bound follows; see also [@thm:chebyshev; @lem:pinv] and [-@eq:kl].
Back to @sec:math.

### A subsection {#sec:sub}

::: corollary {#cor:mean}
Under @thm:chebyshev, the sample mean of $n$ independent copies is within $t$ of $\Expect{X}$ with probability at least $1 - \Var(X) / (n t^2)$.
:::

## Callouts

> [!NOTE]
> Plain GitHub alerts still work.

> [!warning] Watch the sample size
> The estimate is biased when $n \ll d$.

> [!decision]- Decided: use the unbiased estimator
> Divide by $n - 1$, not $n$.

> [!question]
> Spectral or Frobenius norm?

## Citations, figures and tables

Fast rates hold under curvature [@erm, Theorem 3], as @pacbayes and @fractional show; see [see @cover, ch. 2; -@fractional].

| Distribution | Support | $\Var(X)$ |
|---|---|---:|
| Bernoulli | $\set{0, 1}$ | $p(1-p)$ |
| Uniform | $[0, 1]$ | $1/12$ |

: Two distributions and their variances {#tab:variants}

![A small figure with $\alpha$ in the caption](figure.svg){#fig:tiny}

@fig:tiny and @tab:variants are referenced here.

## Code, footnotes and tasks

```python
def entropy(p: list[float]) -> float:
    return -sum(x * math.log(x) for x in p if x > 0)  # Shannon
```

A claim with a footnote.[^1]

- [x] Write the tour
- [ ] Check it

[^1]: Footnotes go at the end, with math: $\eps > 0$.
