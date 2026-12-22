# @awni/mdplus-plugin-graphviz

Draws ```` ```dot ```` blocks (also ```` ```graphviz ````) in [mdplus](https://github.com/Awni00/mdplus)
notes with [Graphviz](https://graphviz.org), compiled to WebAssembly: no Graphviz install needed.
The diagram is an SVG in the page, drawn in the page's text colour, so it reads in light and dark
themes; colours you name in the graph stay as they are.

```bash
mdplus plugin add graphviz
```

````markdown
```dot
digraph { rankdir=LR; "Lemma 2" -> "Theorem 5"; "Lemma 3" -> "Theorem 5" }
```

: How the results depend on each other {#fig:deps}
````

- **Layout engine:** ```` ```dot {engine=neato} ```` (dot, neato, fdp, sfdp, circo, twopi, osage, patchwork).
- **Labels** are sans-serif unless the graph sets `fontname`.
- **Errors** (`mdplus check`) name the line in the note.
- Loading takes about 35 ms, once per process; a diagram then about 10 ms.
