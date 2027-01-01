<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Awni00/mdplus/HEAD/assets/lockup-dark.svg">
    <img src="assets/lockup.svg" height="72" alt="mdplus">
  </picture>
</p>

<p align="center"><b>Rich documents from simple Markdown, in real time.</b></p>

<p align="center">
  Math · Theorems · Cross-references · Citations · Callouts · Diagrams<br>
  Real-time preview · In-page annotations · Single-file output · VS Code extension · Agent skill
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#use">Use</a> ·
  <a href="#syntax">Syntax</a> ·
  <a href="#plugins">Plugins</a> ·
  <a href="#comments">Comments</a> ·
  <a href="#configuration">Configuration</a>
</p>

https://github.com/user-attachments/assets/930be33e-a618-4cab-a43d-c66ca77e4f85

## Why I made this

I like having simple Markdown notes in my projects, both for myself and as persistent
information for agents working in the project. But raw Markdown is missing some important
features I need to produce nice-looking, rich, interactive documents. Projects like Quarto
have these features, but they are too slow and clunky. `mdplus` is a tool I created for
myself to produce nice-looking, customizable documents from Markdown, while being fast and
lightweight.

## Speed

On a typical note (300 lines, about 250 math expressions, theorems, references and
citations):

| | mdplus | Quarto |
|---|---:|---:|
| Render from the command line | 0.18 s | 2.5 s |
| Live update after a save | 0.08 s | 1.0 s |
| Output | 1 file, works offline | 13 files, needs CDNs |

On a 3,000-line note, a live update takes 0.25 s against 5.5 s. Method and full results:
[docs/benchmarks.md](docs/benchmarks.md).

The same note in both live previews, with the same four saves (the Quarto copy is translated
from the note on each save):

<p align="center"><img src="docs/images/demo-vs-quarto.gif" width="720" alt="Side by side: the note in VS Code, the mdplus serve page and the quarto preview page; after each save mdplus updates at once while Quarto re-renders over a few seconds"></p>

## Install

Requires Node 20 or later.

```bash
npm i -g @awni/mdplus
```

All libraries are bundled at build time, so the installed tool has no dependencies.

**From source** (for development, and for the agent skill below):

```bash
git clone https://github.com/Awni00/mdplus && cd mdplus && npm install && npm i -g .
```

**VS Code.** The extension adds mdplus to VS Code's built-in Markdown preview (scroll sync and
live updates included), and has its own preview panel showing the full page, where you can
also comment and zoom (`Cmd+=`, `Cmd+-`, `Cmd+0`, or pinch). It ships with the package, so it always matches your version of mdplus:

```bash
mdplus vscode
```

Run it again after an upgrade. For another editor, name its command: `mdplus vscode --editor cursor`.
Details are in [vscode/README.md](vscode/README.md).

**Claude Code.** An agent skill for writing and checking notes is in
[skill/mdplus](skill/mdplus/SKILL.md). From a clone, link it into your skills folder:

```bash
ln -s "$PWD/skill/mdplus" ~/.claude/skills/mdplus
```

## Use

```bash
mdplus render note.md      # → note.html, one self-contained file
mdplus serve note.md       # live preview; updates in place on save; select text to comment
mdplus serve notes/        # the folder's README and a list of its notes; move between them
mdplus serve notes/ --lan  # the same, also on your other devices (tablet, phone, laptop)
mdplus check notes/        # errors with file:line; exit 1 if any; writes nothing
mdplus comments note.md    # the comment threads, with their lines; --wait: wait for a call to the agent
mdplus config note.md      # the settings that apply and where each comes from
mdplus vscode              # install or update the VS Code extension
mdplus plugin add mermaid  # install a plugin (see Plugins)
```

`-o out.html` picks the output file, and `--set key=value` overrides a setting (e.g.
`--set toc=true`); `mdplus --help` lists the rest.

With `--lan`, `serve` prints a link and a QR code that open the notes on any device in the same
network, with live updates and comments. The link carries a key, which stays the same between runs.
The connection is not encrypted, so use it on networks you trust.

## Syntax

GitHub-flavoured Markdown, plus:

````markdown
---
title: Gradient descent
bibliography: refs.bib
---

::: theorem (Descent lemma) {#thm:descent}
If $f$ is $L$-smooth and $\eta \le 1/L$, then
$$ f(x - \eta \nabla f(x)) \le f(x) - \tfrac{\eta}{2} \|\nabla f(x)\|^2. $$ {#eq:descent}
:::

::: proof
Expand $f$ around $x$ ...
:::

By @thm:descent and [-@eq:descent], the loss decreases [see @nesterov, ch. 2].

> [!tip] Choosing the step size
> Any $\eta \le 1/L$ works.
````

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Awni00/mdplus/HEAD/docs/images/example-dark.png">
  <img src="docs/images/example-light.png" width="640" alt="The example rendered by mdplus: a numbered theorem with a labelled equation, a proof, linked references and a citation, a tip callout and the reference list">
</picture>

- **Math:** `$...$` and `$$...$$`, typeset at build time with KaTeX.
- **Theorem-like blocks:** theorem, lemma, definition, proof, remark and others, numbered.
  Proofs can fold (`::: proof-` starts closed, `::: proof+` open) and can open with a one-line
  `Sketch:` that stays visible when folded.
- **References**, in cleveref style: `@thm:descent` → "Theorem 1",
  `[@thm:a; @lem:b]` → "Theorem 1 and Lemma 2".
- **Citations** from BibTeX, in Pandoc syntax: `@key`, `@key [Thm. 6]`, `[see @key, ch. 2]`;
  author-year or numbered. Hovering a citation or reference shows
  the entry or the block.
- **Callouts** in Obsidian/GitHub style, with custom kinds from the config.
- **Comments** in CriticMarkup: `{==text==}{>>@you: a comment<<}` (see [Comments](#comments)).
- **Suggested edits** in CriticMarkup: `{~~old~>new~~}`, `{--old--}`, `{++new++}`, shown as tracked
  changes that you accept or reject on the page.
- **Multi-file notes:** a line `[Methods](sections/methods.md){.include}` puts that file's text
  in its place, as LaTeX's `\input` does; references and numbering work across files.
- **Also:** figures and tables with captions, footnotes, task lists, a table of contents, and
  code highlighting.

The full syntax is in [skill/mdplus/SKILL.md](skill/mdplus/SKILL.md).

## Plugins

`mdplus` has a plugin system that works through fenced code blocks. A plugin claims a block
language, such as `mermaid`, and turns the text of each such block into a drawing, a table or
other HTML. `mdplus` does the rest: the result can have a caption, a number, `@` references and
comments, like any other figure or table.

````markdown
```mermaid
flowchart LR
  data[(Data)] --> train[Train] --> eval{Good enough?}
  eval -->|no| train
  eval -->|yes| done[Report]
```

: The training loop. {#fig:loop}

@fig:loop shows when a run stops.
````

This can be used for diagrams, charts, tables built from data files, or blocks specific to your
own project. There are a few plugins I made that you can install:

```bash
mdplus plugin add mermaid    # flowcharts, sequence diagrams, Gantt charts, ...
mdplus plugin add graphviz   # graphs in the DOT language
mdplus plugin add csv        # tables from CSV data, in the note or in a file
```

[This demo note](demo/plugins/batch-size.md) uses all three. You can also make your own: a plugin
is a small npm package with a function that takes a block's text and returns SVG or HTML.
[docs/plugins.md](docs/plugins.md) explains how, and [plugins/template](plugins/template) is a
starting point to copy.

## Comments

Comments let you and an agent discuss a specific place in a note. They are written in the
source, in [CriticMarkup](https://criticmarkup.com), so both of you read and write them there:

```markdown
a bound that {==holds for every $n$==}{>>@you: Say "non-asymptotic"?<<}{>>@claude: Agreed, changed.<<}
```

- **Shown** as a highlight with the thread on a card: in the right margin on a wide page, below
  the paragraph on a narrow one. A comment alone, `{>>@you: ...<<}`, marks a point.
- **On a whole equation, block, figure or table**, the thread goes after the closing `$$`, on
  the opening `:::` line, after the figure's image or at the end of the table's caption line,
  never inside the TeX: the display, the block's head or the "Figure 1." label is highlighted.

  ```markdown
  $$
  f(x - \eta \nabla f(x)) \le f(x) - \tfrac{\eta}{2}\|\nabla f(x)\|^2
  $$ {#eq:descent} {>>@you: For $\eta \le 1/L$ only?<<}

  ::: theorem (Descent lemma) {#thm:descent} {>>@you: Merge with Lemma 3?<<}

  ![Training loss](loss.png){#fig:loss} {>>@you: Log scale?<<}

  : Results on the test set {#tab:results} {>>@you: Add standard deviations.<<}
  ```
- **Added** in three ways, all writing the same syntax:
  - on a page shown by `mdplus serve`, or in the VS Code preview panel: select text and press
    **Comment**, or point at a display, a figure, or a block's head or a table's caption for its **Comment**
    button; a card has
    **Reply** and **Resolve** at its foot, and each comment **Edit** (your own) and **Delete** when pointed at;
  - in the VS Code editor: **mdplus: Add comment** (`Cmd+Alt+M` / `Ctrl+Alt+M`);
  - by typing it.
- **Listed** by `mdplus comments note.md`, with file and line, which is how an agent finds what
  to answer.
- **Calling an agent:** start a comment with `/agent`, as in `/agent is this right?`. An agent that runs
  `mdplus comments note.md --wait` in the background is woken by it, and uses nothing while it waits. The
  skill above tells Claude Code to do this.
- **Resolved** by deleting the thread; the highlighted text stays.
- **Hidden** for a clean page with `comments: hide` in the config, or `--set comments=hide`.

## Configuration

None is needed to start. The nearest `.mdplus/config.yaml` (or `mdplus.yaml`) above a note
applies to it:

```yaml
macros: { sty: [tex/macros.sty] }   # your LaTeX macros, read from .sty files
bibliography: tex/refs.bib
numbering: { sections: true }       # Theorem 2.1, Equation (2.3)
toc: true
```

Macros are read from `.sty` files: `\newcommand`, `\def`, `\DeclareMathOperator`,
`\DeclarePairedDelimiter`, and xparse `\NewDocumentCommand` with starred and optional
arguments. Front matter and `--set key=value` override the config for one note.

## Develop

```bash
npm test               # golden files, check and unit tests, VS Code plugin, speed budgets
UPDATE=1 npm test      # rewrite the golden HTML after an intended change
```

Design and decisions: [docs/design.md](docs/design.md). How the demo clips are recorded:
[demo/README.md](demo/README.md).

## Licence

[MIT](LICENSE).
