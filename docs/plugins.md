# Plugins

A plugin draws fenced blocks that mdplus does not know itself: a diagram from ```` ```dot ```` or
```` ```mermaid ````, a table from ```` ```csv ````. mdplus keeps the frame around the drawing: the
caption, the number, the label and `@` references, comments, hover tips and scroll sync. On
GitHub, and wherever no plugin is installed, the block shows as code.

[demo/plugins/batch-size.md](../demo/plugins/batch-size.md) is a short research note that uses
all three starter plugins. With them installed, open it with `mdplus serve demo/plugins/batch-size.md`.

## Using plugins

```bash
mdplus plugin add graphviz       # a starter plugin by name
mdplus plugin add ./my-plugin    # a folder of your own (linked: your edits count)
mdplus plugin list               # what is installed, the languages each draws, any problem
mdplus plugin guide [name]       # how to write their blocks: each plugin's README, or one's
mdplus plugin remove graphviz
```

| Plugin | Draws | How |
|---|---|---|
| graphviz | ```` ```dot ````, ```` ```graphviz ```` | Graphviz in WebAssembly; `{engine=neato}` and the other layouts |
| mermaid | ```` ```mermaid ```` | Mermaid 13, in the page's light or dark theme |
| csv | ```` ```csv ````, ```` ```tsv ```` | a table from the block or `{file=data.csv}` |

- **Where they live:** `~/.config/mdplus/plugins/` (under `XDG_CONFIG_HOME` when set), never in
  a project. `mdplus plugin` runs npm there; rendering never does.
- **Installed means on** in every project. A config, a scope or front matter can switch one off:
  `plugins: { graphviz: false }`.
- **Cost:** a plugin is loaded only for a note that has one of its blocks (`render`, `check`), or
  once at start (`serve`, VS Code). A running `serve` or VS Code sees a newly added plugin after
  a restart.
- **A folder of your own** is linked, not copied: run `npm install` in it first if it has
  dependencies.

## In a note

````markdown
```dot
digraph { rankdir=LR; "Lemma 2" -> "Theorem 5"; "Lemma 3" -> "Theorem 5" }
```

: How the results depend on each other {#fig:deps}
````

- **Caption:** a `: Caption {#fig:key}` line after a fenced block, as for tables, makes it a
  numbered figure, captioned below. A plugin that draws tables (csv) makes it a numbered
  table, captioned above. Without a caption line the drawing stands alone, unnumbered.
- **Any fenced block** takes a caption line, drawn or not: plain code becomes a numbered
  listing (a table with a `tab:` label). So a reference still works where the plugin is missing.
- **Source instead of the drawing:** ```` ```dot {.code} ````.
- **Attributes** after the language go to the plugin: ```` ```csv {file=results/sweep.csv} ````.
- **Errors** (`mdplus check`) are reported at their line in the note. A block that cannot be drawn
  shows as code under a red line with the error. A captioned block in a starter plugin's language
  with no plugin installed gets a warning naming the command to install it.

## Writing a plugin

Copy [plugins/template](../plugins/template) and install it with `mdplus plugin add ./folder`. A
plugin is an npm package; its `package.json` says what it draws, so mdplus reads no plugin code
until a note needs it:

```json
{
  "name": "mdplus-plugin-shout",
  "type": "module",
  "main": "index.mjs",
  "mdplus": { "api": 1, "langs": ["shout"] }
}
```

- `api`: the plugin API it is written for (1). A plugin for another version is reported, not loaded.
- `langs`: the fence languages it draws. Two installed plugins claiming one language is an error
  at each such block, until one is switched off.
- `kind`: `"tab"` for a plugin whose blocks are tables (caption above, "Table N", `tab:`
  labels); the default is `"fig"`.
- The settings name is the package name without its scope and a `plugin-` or `mdplus-plugin-`
  prefix: `@awni/mdplus-plugin-graphviz` is `graphviz`.

The module's default export:

```js
export default {
  async load() {},           // optional: once per process, before the first note that needs it
  render(src, block) {},     // sync: returns { svg } | { html }, with diags if any
  check(src, block) {},      // optional: diagnostics for `mdplus check` only
  client: ["client.js"],     // optional: scripts for pages with the plugin's blocks
};
```

- **`render(src, block)`** is sync, so a render never waits: load a WebAssembly module or other
  heavy part in `load()`. `src` is the block's text; `block` is
  `{ lang, attrs, classes, line, readFile }`:
  - `attrs` and `classes` come from braces after the language (`{file=a.csv .wide}`);
  - `line` is the fence's line in the note;
  - `readFile(path)` reads a file from the note's folder (the included file's, in an include) and
    watches it, so the page updates when it changes. A path may go anywhere, as an image's may.
- **What it returns:**
  - `{ svg }` is put in the page inline. mdplus drops anything before `<svg` (an XML prolog) and
    gives element ids a prefix per block, so two drawings cannot clash.
  - `{ html }` is put in the page as it is.
  - `diags: [{ level: "error" | "warning", message, line }]`, `line` counted in the block, are
    reported at the note's line. An error shows the block as code under the message; so does a
    throw.
- **Colours:** draw with `currentColor`, so a drawing follows light and dark. The theme's
  variables work in inline SVG and HTML: `--fg`, `--muted`, `--rule`, `--accent`, `--bg`,
  `--code-bg`, `--font-ui`, `--font-body`. A `<style>` in the output can follow the page's
  theme with `:root[data-theme=dark]` (the toggle) and `@media (prefers-color-scheme: dark)`
  with `:root:not([data-theme=light])` (the system, until the toggle is used): the mermaid
  plugin draws twice and shows one this way.
- **Caching:** a drawing is kept in memory by plugin, language, attributes, folder and source,
  and redrawn when a file it read changes. `render` must not depend on anything else.

### The README is the guide

`mdplus plugin guide` prints the README in the plugin's folder, and the agent skill sends agents
there, so document the plugin's blocks in it and nowhere else:

1. What it draws, in a sentence or two, then one block that works as it stands.
2. A bullet for each attribute and class, with its default.
3. The limits: what it does not draw, and what a reader would have to work around.

Keep it to about 40 lines of plain Markdown, without badges or images: it is read in a terminal.
A plugin without a README still works; the guide then gives only its languages.

### Plugins that draw in the browser

A plugin whose library needs a browser gives `render` an `{ html }` placeholder (the source, so
the block reads without the script) and lists its scripts in `client`, paths from its package
folder or absolute.

- The scripts are inlined in every page that has one of its blocks, each in its own `<script>`,
  after the page's own; the page then needs nothing from the network. `</script` and `<!--` in
  them are escaped. In the VS Code panel they run with the panel's nonce.
- They draw on load, and again on two events: `mdplus:update`, after `serve` or the panel swapped
  in new content, and `mdplus:theme` (detail `"light"` or `"dark"`), after the theme changed.
  `mdplus.theme()` gives the current theme.
- `serve` and the panel load the whole page again when the set of plugin scripts on it changes,
  so the first block of a kind brings its script.
- VS Code's built-in preview runs no plugin scripts: it leaves these blocks to VS Code (whose own
  Mermaid draws ```` ```mermaid ````). Plugins that draw at render time draw there too.
- Such a plugin finds no errors while rendering; `check()` can report them for `mdplus check`.

### Testing

Test the module directly with `node:test` (each starter plugin has a `test.mjs`;
`npm run test:plugins` runs them), and the whole path with `mdplus plugin add ./folder` and
`mdplus check` on a note. Running previews load a plugin once: restart them after a change.

## Safety

A plugin is code that runs when a note is rendered. Only you install plugins, with
`mdplus plugin add`; a project's config can only switch installed ones off, so a cloned
repository never brings code that runs. Plugins read files only through `readFile` by
convention, not by force: install plugins you trust, as you would an editor extension.
