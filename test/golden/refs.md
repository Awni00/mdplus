---
numbering: { sections: true }
---

## First {#sec:first}

::: theorem {#thm:a}
A.
:::

::: theorem {#thm:b}
B.
:::

::: theorem {#thm:c}
C.
:::

::: lemma {#lem:d}
D.
:::

$$ x = y $$ {#eq:xy}

## Second

Single @thm:a, forward @sec:later, pair [@thm:a; @thm:b], range [@thm:a; @thm:b; @thm:c], mixed [@thm:a; @lem:d], number only [-@eq:xy] and [-@thm:b], equation @eq:xy, section @sec:first.

## Later {#sec:later}

Unnumbered sections are referred to by title when numbering is off.

In marks: {==@thm:a==}{>>@awni: Or the lemma?<<} and {++@thm:a++}.
