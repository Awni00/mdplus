---
title: Concentration of the sample mean
subtitle: Chebyshev and Hoeffding bounds
author: Author
date: "Created 4 Dec 2026 · Updated 18 Dec 2026"
toc: false
---

We study the mean $\bar X_n = \frac1n \sum_{i=1}^n X_i$ of $n$ independent samples with $\Expect{X} = \mu$ and $\Var(X) = \sigma^2 < \infty$, and ask how fast it gets close to $\mu$.

## A first bound {#sec:chebyshev}

::: theorem (Chebyshev) {#thm:chebyshev}
For every $\eps > 0$ and every $n \in \naturals$,

$$ \Prob\big(|\bar X_n - \mu| \ge \eps\big) \le \frac{\sigma^2}{n \eps^2}. $$ {#eq:chebyshev}
:::

::: proof-
Sketch: Markov's inequality applied to $(\bar X_n - \mu)^2$.

By independence, $\Var(\bar X_n) = \sigma^2 / n$. Markov's inequality applied to the random variable $(\bar X_n - \mu)^2$ gives the claim.
:::

The bound in @eq:chebyshev holds for every $n$, but it decays very slowly in $\eps$.
