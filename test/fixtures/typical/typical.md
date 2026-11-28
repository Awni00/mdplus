---
title: A typical note
toc: true
numbering: { sections: true }
---

## Section 1 {#sec:s1}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t1a and [@erm, Theorem 1], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 1) {#thm:t1a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e1}
:::

::: proof
By @eq:e1, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l1}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 1 {#tab:t1}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

## Section 2 {#sec:s2}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t2a and [@erm, Theorem 2], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 2) {#thm:t2a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e2}
:::

::: proof
By @eq:e2, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l2}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 2 {#tab:t2}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

## Section 3 {#sec:s3}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t3a and [@erm, Theorem 3], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 3) {#thm:t3a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e3}
:::

::: proof
By @eq:e3, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l3}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 3 {#tab:t3}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

## Section 4 {#sec:s4}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t4a and [@erm, Theorem 4], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 4) {#thm:t4a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e4}
:::

::: proof
By @eq:e4, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l4}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 4 {#tab:t4}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

## Section 5 {#sec:s5}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t5a and [@erm, Theorem 5], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 5) {#thm:t5a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e5}
:::

::: proof
By @eq:e5, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l5}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 5 {#tab:t5}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

## Section 6 {#sec:s6}

We study the sample mean $\bar X_n = \frac{1}{n} \sum_{i=1}^n X_i$ of $n$ samples from $P \in \simplex(\calX)$, where $\eps \in (0, 1)$.
By @thm:t6a and [@erm, Theorem 6], the rate is $O(\log |\calH| / n)$; see also @pacbayes.

::: theorem (Result 6) {#thm:t6a}
For every $\theta \in \Theta$ and $t > 0$,
$$
\Prob*{\abs{\bar X_n - \Expect{X}} \geq t} \leq \frac{\Var(X)}{n t^2} \leq \frac{\Lnorm<2>[P]{X}^2}{n \, t^2}.
$$ {#eq:e6}
:::

::: proof
By @eq:e6, $\Expect[x \sim P]{\log \frac{p(x)}{q(x)}} = \Div(P \| Q)$ and $\abs{a - b} \leq \norm{a} + \norm{b}$.
The inner product $\inner{u}{v} = u\transp v$ satisfies $\abs{\inner{u}{v}} \leq \norm{u} \norm{v}$.
$$
\begin{aligned}
\Var(\bar X_n) &\eqstep{a}{=} \frac{1}{n^2} \sum_{i=1}^{n} \Var(X_i) \\
&= \frac{\Var(X)}{n} \\
&\leq \paren*{\frac{1}{n} \sum_{i} \Lnorm{X_i}}^2.
\end{aligned}
$$
Step $\stepref{a}$ uses independence; the sets $\set{x \given x > 0}$ and $\bbR$ and $\calA \subseteq \calX$ are standard.
:::

::: lemma {#lem:l6}
If $X \indep Y$ then $\Cov(X, Y) = 0$, $\Prob[x \sim P]{h(x) \neq y} \geq \eps$ for every $h$, and $\Var(X) \leq \Expect{X^2}$.
:::

> [!note]
> The constant $c = \exp(-\Ren<\alpha>[P](X))$ depends on $\alpha$ and $n$.

| Quantity | Value | Bound |
|---|---:|---|
| $\eps$ | $0.1$ | $\leq 1$ |
| $d$ | $10$ | $\geq 1$ |
| $n$ | $1000$ | $\geq \log \abs{\calH}$ |

: Parameters for section 6 {#tab:t6}

- The map $x \mapsto A x$ is linear, and $\pinv+{A}$ is its pseudo-inverse.
- The derivative $\diffp{f}{x} \evalat{x = 0}$ vanishes, with $\dd x$ the Lebesgue measure.
- The ratio $\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

```python
def entropy(p):
    return -sum(x * math.log(x) for x in p if x > 0)
```
