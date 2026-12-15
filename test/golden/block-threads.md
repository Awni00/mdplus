A display with two threads, the first with a reply:

$$
f(x) = \sum_i w_i x_i
$$ {#eq:a} {>>@awni: Why a sum?<<}{>>@claude: A linear model.<<} {>>@claude: Second thread.<<}

The label may also come after the threads, and an unnumbered display takes them too:

$$ g(x) = 1 $$ {>>@awni: Unnumbered.<<}

$$ h(x) = 2 $$ {>>@awni: Before the label.<<} {#eq:h}

::: theorem (Descent lemma) {#thm:d} {>>@awni: Merge with Lemma 3? See @eq:a and $x^2$.<<}
If $f$ is smooth, it descends.
:::

::: proof- {>>@awni: A folded proof.<<}
Sketch: expand.

Details.
:::

::: remark {>>@awni: A remark that opens with a display.<<}
$$ x = 1 $$
:::

Text after the display is not a thread, so this stays a paragraph: $$ y $$ {>>@awni: A point.<<}

A figure takes threads after its image, with or without a label, and a table at the end of its caption line:

![A figure with a thread](../fixtures/tour/figure.svg){#fig:a} {>>@awni: Use a log scale?<<}{>>@claude: Done.<<}

![No label](../fixtures/tour/figure.svg) {>>@awni: Label this.<<}

| Model | Loss |
|---|---|
| A | 0.31 |

: Results on the test set {#tab:r} {>>@awni: Add standard deviations.<<}

A highlight in a caption, its comment and a label after it, is not a thread on the table:

| Model | Loss |
|---|---|
| A | 0.31 |

: Results {==here==}{>>@awni: In the caption.<<} {#tab:s}

An image after text, or a highlight after an image, is not a figure thread: ![x](../fixtures/tour/figure.svg) {>>@awni: A point.<<}

![Highlighted](../fixtures/tour/figure.svg) {==after==}{>>@awni: Not a figure.<<}
