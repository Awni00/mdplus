# mdplus: design

## Goal

A small, fast tool that turns Markdown with math into rich HTML pages: a lightweight
replacement for Quarto for notes, plans and reports. It is written for people and for
coding agents alike: notes and task documents in a project, rendered or checked in a
fraction of a second.

**Guiding principle:** using the tool must be easy and minimal, and it must be very fast.
This decides what goes in and what stays out.

## Why Quarto is slow and heavy, and the rules that follow

Quarto takes 2.5 s to render a typical note from the command line and writes 13 files
(measurements in [benchmarks.md](benchmarks.md)). Where that time and weight come from, and
the rule mdplus follows instead:

| Quarto cost | mdplus rule |
|---|---|
| Several runtimes (Deno, then a Pandoc subprocess), each started per render | **One process, one pass:** Markdown → tokens → HTML string. No subprocesses, no format conversions, no reprocessing of the HTML. |
| Long Lua filter chain over Pandoc's tree, then HTML post-processing | Features are markdown-it plugins working on one token stream. |
| Bootstrap SCSS compiled into CSS on every render | **No style compile:** plain prebuilt CSS; a theme is a CSS file or a set of CSS variables. |
| Every page checked for code; Jupyter kernels; freeze/caching | **No code execution, ever.** Computation happens outside; pages display its results. |
| Project scanning, navigation, search index, sitemap | Single documents. A site mode, if it comes, is incremental. |
| Heavy output (Bootstrap, several JS bundles) | **Minimal output:** our CSS plus KaTeX's; scripts only for features a page uses. |
| `.quarto/`, `_freeze/`, `*_files/`, `site_libs/` left in the project | **Writes only what is asked for** (see Requirements). |

Further rules:
- **Each feature costs time only when a page uses it** (code highlighting, citations, ToC).
- **Zero configuration to start:** the config is optional, and front matter overrides it.

## Requirements

- **Speed:** under 100 ms to render a typical note in a warm process (`serve`, VS Code);
  under 0.5 s for a cold `render`. A benchmark in the test suite enforces this.
- **Nothing extra written to the project:**
  - `render` writes exactly one file (default `<note>.html` next to the source, or `-o`),
    with CSS, KaTeX fonts and images packed in;
  - `serve`, `check`, `config` and the VS Code extension write nothing;
  - installing writes nothing to projects (one global install; no `node_modules/` or
    `package.json` in project repos);
  - no hidden folders, caches or temp files.
- **Maintenance budget:** core of about 1,500 lines; under ten runtime dependencies,
  counting bundled libraries.

## Scope

| | Contents |
|---|---|
| **v1 (single documents)** | GitHub Markdown; callouts (Obsidian syntax); math with LaTeX macros from `.sty` files; front-matter title block; ToC; section numbering; theorem-like blocks with labels and cross-references (`sec`, `thm`, `eq`, `fig`, ...); figures and tables with captions; citations from `.bib` (two styles); hover tips for references and citations; footnotes; code highlighting; themes (light/dark toggle, print CSS); commands `render`, `serve`, `check`, `config`; VS Code extension; an agent skill |
| **Possible later** | Interactive figures and simple built-in charts; data includes; wide and margin figures; tabsets; mermaid; a multi-page site from a folder; wiki links and backlinks |
| **Non-goals** | Code execution; LaTeX, Word or PDF output (beyond printing the page); slides |

## Syntax

Plain GitHub Markdown stays valid. Additions:

- **Callouts:** Obsidian syntax, a superset of GitHub alerts, so plain alerts still render on GitHub.
  ```markdown
  > [!note]- Open question        (- collapsed, + open, neither: not collapsible)
  > Body text.
  ```
  The five GitHub types are built in; custom types (e.g. `decision`, `question`) are
  defined in the config with a colour and an icon.
- **Theorem-like blocks:** `:::` containers with an optional title and label. Nesting uses
  more colons (`::::`).
  ```markdown
  ::: theorem (Chain rule) {#thm:chain-rule}
  ...
  :::

  ::: proof
  ...
  :::
  ```
  Kinds: theorem, proposition, lemma, corollary, claim, conjecture, definition, example,
  remark, exercise (numbered, shared counter by default), plus proof and unnumbered kinds
  (intuition, note). Starred kinds are unnumbered.
- **Labels:** `type:key` (`sec`, `def`, `thm`, `prop`, `lem`, `cor`, `clm`, `rem`, `ex`,
  `eq`, `fig`, `tab`).
  - sections: `## Chain rule {#sec:chain-rule}`;
  - equations: `$$ ... $$ {#eq:chain-rule}`;
  - figures: `![Caption](path){#fig:curves}`;
  - tables: a caption line after the table, `: Caption {#tab:results}`.
- **References:** `@thm:chain-rule` renders as "Theorem 2" with a link (cleveref style).
  `@key` and `[@key, p. 3]` without a known type prefix are citations (Pandoc syntax).
- **Front matter (YAML):** `title`, `subtitle`, `date`, `author`, plus any config key as an override.

## Math and macros

- KaTeX, rendered at build time (no client-side math rendering).
- **Macros** are read from the project's LaTeX `.sty` files, so notes and papers share one
  set of definitions:
  - `\newcommand`, `\renewcommand`, `\def`, `\DeclareMathOperator`, `\DeclarePairedDelimiter`,
    and xparse `\NewDocumentCommand` with starred, optional and delimited arguments
    (e.g. `\Info<\alpha>[D]`) convert to KaTeX macros automatically;
  - `macros.define` gives hand-written expansions for what can't be converted;
  - `mdplus check` lists macros it could not convert and macros used in a note but defined nowhere.

## Commands

| Command | Does |
|---|---|
| `mdplus render <note.md> [-o out.html]` | Writes one self-contained HTML file. |
| `mdplus serve <note.md or folder>` | Renders in memory; live reload on save; updates the page in place, keeping the scroll position. Prints the URL. |
| `mdplus check <files...>` | Reports KaTeX errors, unknown macros, broken images, undefined references and citations; nonzero exit on errors. Writes nothing. |
| `mdplus config <note.md>` | Prints the settings that apply to a note and which file or scope each came from. |

## Configuration

- **Format:** YAML, the same keys in the config and in front matter.
- **Two forms, in any folder** (both in one folder is an error):
  - `.mdplus/config.yaml`: tucked away; `.mdplus/` also holds `theme.css`, other stylesheets, icons;
  - `mdplus.yaml`: a single visible file.
- **Discovery:** from the note's folder up to the git root; the nearest config wins. If none
  is found, `~/.config/mdplus/config.yaml` applies when it exists. `--config` names one explicitly.
- **Paths:** all paths and patterns in a config are relative to the folder containing
  `.mdplus/` or `mdplus.yaml`.
- **Scopes:** `scopes:` is a list of `{paths: [globs], ...settings}` that apply different
  settings to parts of the repo.
- **Precedence (lowest first):** built-in defaults, config, matching scopes in order,
  front matter, command-line flags.
- **Merging:** settings with named entries (`macros.define`, `callouts`, `theme`) merge
  key by key; lists (`macros.sty`) replace.
- **Not included:** `extends:` between configs (scopes cover the need).

Example:

```yaml
# .mdplus/config.yaml
macros:
  sty: [paper/macros.sty]
  define: { '\Info': '\mathcal I' }
bibliography: paper/refs.bib
citations: author-year            # or numbered
theme: { css: .mdplus/theme.css }
callouts:
  decision: { color: '#2b7a4b', icon: check }
  question: { color: '#7a5bd1', icon: help }
numbering: { sections: true, theorems: shared }
toc: true

scopes:
  - paths: ['plans/**']
    theme: { css: .mdplus/plans.css }
    numbering: { sections: false }
    toc: false
  - paths: ['experiments/**']
    citations: numbered
```

## Themes

- One base stylesheet built on CSS variables (colours, fonts, widths, callout colours).
- A theme is a CSS file that overrides variables or adds rules.
- Light and dark modes with a toggle; follows the system setting by default.
- Print CSS so a page prints cleanly to PDF.

## Citations

- Our own small BibTeX parser (no citeproc).
- Two styles: author-year and numbered. Journal-specific styles are out of scope; they
  belong in the manuscript.
- A reference list at the end of the page, or where `::: references` is placed.

## VS Code extension

- Contributes the same markdown-it plugins and stylesheet to VS Code's built-in preview
  (`markdown.markdownItPlugins`, `markdown.previewStyles`, `markdown.previewScripts`),
  turns off VS Code's own math (`markdown.math.enabled: false`), and reads macros and theme
  from the project config.
  - The content looks as on the full page, with the title block and the ToC; the width is
    set by the preview, and light/dark follows the VS Code theme.
  - Keeps VS Code's scroll sync, double-click to source, and updates as you type.
- **Exact layout check:** `mdplus serve` in VS Code's Simple Browser (no extension code needed).
- **Possible later:** an own preview panel showing exactly the `render` output, with its
  own scroll sync and live updates. Only if the differences bother in practice.

## Architecture and packaging

- **Node + TypeScript**, bundled with esbuild into one file per package.
- **One repo, two packages:** core + CLI (`mdplus`), and the VS Code extension, which imports the core.
- **Install:** `npm i -g` from the repo; publish to npm later.
- **Dependencies:** markdown-it (with its container and footnote plugins), KaTeX, a YAML
  parser and highlight.js, all bundled at build time. No file-watcher library (`fs.watch`),
  no WebSocket library (server-sent events), no argument parser.
- **Tests:** golden-file tests (Markdown in, HTML out) per feature; a speed benchmark;
  `check` tests on broken inputs.
- **Agent skill:** `skill/mdplus/SKILL.md`, about 60 lines on syntax, commands and config,
  so a coding agent can write, check and show notes.
