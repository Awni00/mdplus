# @awni/mdplus-plugin-mermaid

Draws ```` ```mermaid ```` blocks in [mdplus](https://github.com/Awni00/mdplus) notes with
[Mermaid](https://mermaid.js.org) 13, which draws without a browser: the page gets an SVG, not a
script, so it stays small and works offline. Each block is drawn in Mermaid's light and dark
themes, and the page shows the one that matches its theme toggle.

```bash
mdplus plugin add mermaid
```

````markdown
```mermaid
flowchart LR
  A[Lemma 2] --> C{Theorem 5}
  B[Lemma 3] -->|needs μ > 0| C
```

: How the results depend on each other {#fig:deps}
````

- Every diagram type Mermaid 13 draws: flowcharts, sequence, class, state, ER, Gantt, pie,
  mind maps, timelines, XY charts and more.
- **Width:** a diagram wider than the text column (about 670 px) is shrunk to fit, and its text
  with it.
  - A Gantt chart is 1200 px wide unless its first line sets the width:
    `%%{init: {"gantt": {"useWidth": 670}}}%%`.
  - Draw a long flowchart top-down (`flowchart TD`) rather than left to right. Closer nodes help a
    little: `%%{init: {"flowchart": {"rankSpacing": 25, "nodeSpacing": 30}}}%%`.
  - Narrow a sequence diagram with many participants:
    `%%{init: {"sequence": {"actorMargin": 30, "width": 120}}}%%`.
- **Errors** (`mdplus check`) name the line in the note.
- Loading takes about 0.2 s, once per process; a diagram then takes a few ms (twice, one per theme).
- Clickable nodes and tooltips (which need a script) are not supported.
