# mdplus plugins

Plugins draw fenced blocks that mdplus does not know itself. Each folder here is one npm package,
published on its own; `mdplus plugin add <name>` installs it. See
[docs/plugins.md](../docs/plugins.md) for using and writing plugins.

| Plugin | Draws | How |
|---|---|---|
| [graphviz](graphviz) | ```` ```dot ````, ```` ```graphviz ```` | Graphviz in WebAssembly, SVG at render time |
| [mermaid](mermaid) | ```` ```mermaid ```` | Mermaid 13, SVG at render time; no script in the page |
| [csv](csv) | ```` ```csv ````, ```` ```tsv ```` | tables from the block or a file; no dependencies |
| [template](template) | ```` ```shout ```` | a commented starting point for your own |

To work on one from this repository: install its dependencies, link it, and run its tests.

```bash
npm install --prefix plugins/graphviz
mdplus plugin add ./plugins/graphviz
npm run test:plugins
```
