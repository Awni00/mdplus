# Benchmarks: mdplus against Quarto and pandoc

The same notes rendered by each tool, timed by [`bench/compare.mjs`](../bench/compare.mjs).

## Summary

For the typical note (300 lines, about 250 math expressions, theorems, cross-references, citations, a table and code), measured on 2026-11-24:

| | mdplus | Quarto | |
|---|---:|---:|---|
| Cold render (one-shot CLI run) | 179 ms | 2.50 s | 14× faster |
| Live update (save → updated page) | 80 ms | 968 ms | 12× faster |
| Output | 1 file, 666 KB, self-contained | 13 files, 942 KB, plus CDN scripts | |

On the long note (about 3,000 lines), the live update takes 0.25 s with mdplus and 5.5 s with Quarto (22× faster).

## Results

Medians of 7 runs. The spread of each cell, from fastest to slowest run, stays within about ±15% of the median.

| Note | Tool | Cold render | Live update | HTML | Total written | Files written next to the note | Loaded at view time |
|---|---|---:|---:|---:|---:|---|---|
| short | mdplus | 156 ms | 62 ms | 340 KB | 340 KB | `note.html` | nothing |
| short | pandoc | 186 ms | – | 13 KB | 13 KB | `note.html` | KaTeX from cdn.jsdelivr.net |
| short | Quarto | 2.12 s | 694 ms | 27 KB | 913 KB | `note.html`, `note_files/` (12 files) | `note_files/`, MathJax and others from CDNs |
| typical | mdplus | 179 ms | 80 ms | 666 KB | 666 KB | `note.html` | nothing |
| typical | pandoc | 233 ms | – | 35 KB | 35 KB | `note.html` | KaTeX from cdn.jsdelivr.net |
| typical | Quarto | 2.50 s | 968 ms | 57 KB | 942 KB | `note.html`, `note_files/` (12 files) | `note_files/`, MathJax and others from CDNs |
| long | mdplus | 293 ms | 252 ms | 4.19 MB | 4.19 MB | `note.html` | nothing |
| long | pandoc | 576 ms | – | 274 KB | 274 KB | `note.html` | KaTeX from cdn.jsdelivr.net |
| long | Quarto | 7.42 s | 5.50 s | 376 KB | 1.26 MB | `note.html`, `note_files/` (12 files) | `note_files/`, MathJax and others from CDNs |
| `typical.md` (real) | mdplus | 195 ms | 78 ms | 692 KB | 692 KB | `typical.html` | nothing |

## Interpretation

- **Quarto** starts several runtimes for every render: Deno, then a pandoc subprocess with Lua filters. That costs about 2 s for any note, and the long note costs much more. Its live update re-runs most of that pipeline, so it ranges from 0.7 s to 5.5 s, and the browser then reloads the whole page and typesets the math with MathJax, which the table does not count. Quarto also writes a `note_files/` folder next to every note.
- **mdplus** is limited by Node startup and module loading on short notes: an empty `node -e 0` takes 39 ms. On the long note the cost is mostly KaTeX and the 4 MB page. Its live update runs in the already-warm process with the math cache and pushes only the new page body to the browser. Of the 62 ms on the short note, 40 ms is the deliberate debounce after a save.
- **pandoc** is fast but does not typeset math at render time: with `--katex`, the browser does it later from a CDN, so its times leave that work out and its page does not work offline. It has no theorems or cross-references (see below).
- **Output size.** mdplus pages are larger because the math is already typeset, and KaTeX's markup is verbose, and the KaTeX fonts a page uses are inlined, which is most of the short page's 340 KB. In return the page works offline and opens without layout shifts. Quarto's page is small, but it needs `note_files/` (about 900 KB) and network access.
- **Cold means a fresh process, not a first launch.** Every cell has one untimed warm-up run, so each tool's files are in the disk cache, and the cold times above are a best case for every tool. A first launch of Quarto took 8.1 s on a short page.

## Plugins

A plugin is loaded only for a note with one of its blocks, so a note without one costs what it
did. Measured on 2026-12-21 with the starter plugins installed: small notes with one block each,
medians of 7 cold runs (after a warm-up), and of 20 warm renders in one process, each with a
changed block so the drawing cache does not answer.

| Note | Cold render | Warm render | HTML |
|---|---:|---:|---:|
| no plugin block (one formula) | 51 ms | – | 201 KB |
| ```` ```dot ```` (graphviz) | 85 ms | 0.4 ms | 25 KB |
| ```` ```mermaid ```` (mermaid) | 237 ms | 0.8 ms | 28 KB |
| ```` ```csv ```` (csv) | 43 ms | 0.1 ms | 23 KB |
| all three | 271 ms | – | 31 KB |

- **Loading** is most of the cold cost: Graphviz's WebAssembly about 35 ms, Mermaid's 41 diagram
  types and all its themes about 200 ms. `serve` and VS Code pay it once, at start.
- **Drawing** a small diagram takes under a millisecond warm; larger ones take longer. Mermaid
  draws each block twice, for the light and the dark theme.
- **Pages stay small:** the drawings are SVG with no script; the page without a plugin is larger
  only because of its KaTeX font.
- Machine: Apple M5 Pro (18 cores), macOS 27.3, Node v22.23.5; load 3.0; an empty Node process
  22 ms. Script: [`bench/plugins.mjs`](../bench/plugins.mjs), given the repository, a config
  folder with the starter plugins installed (as `XDG_CONFIG_HOME`) and a scratch folder.

## Method

- **Notes.** The real `test/fixtures/typical/typical.md` uses project macros from `.sty` files with starred and optional-argument forms (`\Prob*`, `\Lnorm<2>[P]`) that no other tool can parse. So the script generates portable notes in standard LaTeX:
  - Each section mirrors one section of `typical.md`: a theorem with a labelled equation, a proof with an `aligned` display, a lemma, a callout, a captioned table, a list and a Python code block, with citations from `test/fixtures/refs.bib`.
  - **short** is 1 section (55 lines), **typical** 6 sections (300 lines, like `typical.md`), **long** 60 sections (2,946 lines).
  - Each note exists in mdplus syntax (`.md`) and in Quarto syntax (`.qmd`: `::: {#thm-…}`, `@thm-…`, `.callout-note`, `{#tbl-…}`), both with a table of contents and numbered sections.
  - pandoc reads the `.md` file.
  - mdplus is also timed on the real `typical.md` with its macros and config (last row).
- **What baselines cannot render.**
  - pandoc has no theorem environments and no cross-references: `@thm:…` and `@eq:…` are treated as missing citations, and callouts become plain blockquotes.
  - Quarto renders every feature in the note, with its own syntax.
- **Commands.**
  - mdplus: `node dist/cli.js render note.md -o note.html`
  - pandoc: `pandoc -s --katex --citeproc --toc --number-sections note.md -o note.html`
  - Quarto: `quarto render note.qmd --to html` with default HTML options, so not `embed-resources`.
- **Cold render.**
  - Wall time of one command run in a fresh folder that holds only the note and `refs.bib`.
  - One untimed warm-up run, then 7 timed runs, each in a new folder.
  - "Files written" lists what is in the folder afterwards, besides the inputs.
- **Live update.**
  - mdplus: `mdplus serve` is started and the page requested once. The script then subscribes to the page's update stream, `/__mdplus/events`, as the browser does, and times from writing the note (with a new marker line) to receiving the update event that contains the marker.
  - Quarto: `quarto preview --no-browser` is started and the script waits for the page. It then times from writing the note to the served page containing the marker, polling every 10 ms.
  - Both exclude the browser's work after that point. For mdplus that is a DOM swap; for Quarto it is a full reload plus MathJax.
  - 7 saves per tool and note.
- **Conditions.** The script records the load and an empty `node -e 0` start time before running. It refuses to run if the 1-minute load is above half the cores or the empty Node process takes over 100 ms (pass `--force` to override). An earlier attempt at load 16–33 was discarded.
- **Machine.**
  - Apple M4 (10 cores), 16 GB, macOS 26.2 (Darwin 25.2.0), Node v22.22.3.
  - Load 3.4 before and 3.2 after the run; empty Node process 39 ms.
  - Swap was nearly full (17.6 of 18.4 GB) because of other applications, which can add noise.
- **Versions.** mdplus 0.1.0 (this commit), Quarto 1.10.18 and pandoc 3.9.0.2.

## Rerun

```bash
npm run build
node bench/compare.mjs
```

- `--tools mdplus,quarto` and `--sizes typical` select a subset.
- `--runs N` sets the number of runs (default 7).
- `--no-live` skips the preview servers.
- `--json file` saves the raw results.
- `--write-notes dir` only writes the generated notes, for inspection.
- Everything runs in a fresh folder under the OS temp folder, which is removed at the end. Missing tools fail the run, so pass `--tools` to leave them out.
