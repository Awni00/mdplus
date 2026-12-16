---
title: Concentration of the sample mean
author: A. Student
---

We study the mean $\bar X_n = \frac1n \sum_{i=1}^n X_i$ of $n$ samples drawn from {~~a distribution~>$P \in \simplex(\calX)$~~}{>>@claude: Name the distribution: the theorem below refers to $P$.<<}, and ask how fast it {~~gets close to~>concentrates around~~}{>>@claude:<<} its expectation.

## Setting {#sec:setting}

The samples are independent, with $\Expect{X} = \mu$ and $\Var(X) = \sigma^2 < \infty$.{++ Nothing else is assumed: no boundedness, no sub-Gaussian tail.++}{>>@claude: Worth saying, since the last paragraph compares with sub-Gaussian tails.<<}{>>@awni: Agreed, but keep it to one sentence.<<} We write $\Prob$ for probabilities under $P^{\otimes n}$.

## A first bound {#sec:chebyshev}

::: theorem (Chebyshev) {#thm:chebyshev}
For every $\eps > 0$ and every $n \in \naturals$,

$$ \Prob\big(|\bar X_n - \mu| \ge \eps\big) \le \frac{\sigma^2}{n \eps^2}. $$ {#eq:chebyshev} {>>@awni: Should we also state the two-sided version with $\eps\sqrt{n}$?<<}
:::

::: proof
By independence, $\Var(\bar X_n) = \sigma^2 / n$. Markov's inequality applied to {--the random variable --}{>>@claude: Redundant before a formula.<<}$(\bar X_n - \mu)^2$ gives the claim.
:::

The bound in @eq:chebyshev holds for every $n$, but it decays {~~very slowly~>only like $1/n$~~}{>>@claude: Say the rate instead of "very slowly".<<}{>>@awni: Yes, and add that the tail is polynomial in $\eps$.<<}; under a bounded or sub-Gaussian tail, the decay in $\eps$ is exponential instead [@cover, ch. 11].

## Your turn

This paragraph has no suggestions yet. Once proposing from the page is built, select a phrase here, press Suggest, and type the replacement: the page writes the suggestion into the note, and you can accept or reject it like the ones above. A sentence that is far too long and that could easily be made a good deal shorter is a natural place to try it out.
