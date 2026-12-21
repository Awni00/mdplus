// A template for an mdplus plugin: copy this folder, rename the package and the language, and
// install it with `mdplus plugin add ./your-folder` (linked: your edits count after a restart of
// running previews). The contract is in docs/plugins.md; in short:
//
// - package.json names the plugin API ("api": 1), the fence languages it draws ("langs") and, for a
//   block that is a table rather than a figure, "kind": "tab". mdplus reads only this until a note
//   uses one of the languages, so a plugin costs nothing elsewhere.
// - The module's default export has render(), and optionally load(), check() and client.

let ready = false;

export default {
  // Optional, async: runs once per process, before the first note that uses the plugin is drawn.
  // Load a WebAssembly module or other heavy part here, so that render() can be sync.
  async load() { ready = true; },

  // Sync. `src` is the block's text; `block` is { lang, attrs, classes, line, readFile }:
  //   attrs   {key=value} after the language (```shout {size=2} → { size: "2" })
  //   classes {.name} after the language
  //   line    the fence's line in the note
  //   readFile(path) reads a file from the note's folder, and watches it for live reload
  // Return { svg } (drawn in the page; use currentColor so it follows light and dark), or { html },
  // and optionally diags: [{ level: "error" | "warning", message, line }], line counted in the
  // block. An error shows the block as code under the message.
  render(src, block) {
    if (!ready) throw new Error("not loaded");
    const size = Number(block.attrs.size ?? 1);
    if (!(size > 0)) return { diags: [{ level: "error", message: `size must be a positive number, not ${block.attrs.size}` }] };
    const lines = src.trimEnd().split("\n");
    const diags = lines.flatMap((l, i) => (l.trim() ? [] : [{ level: "warning", message: "an empty line", line: i + 1 }]));
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return { html: `<p style="font-size: ${size}em; font-weight: 700">${lines.map((l) => esc(l.toUpperCase())).join("<br>")}</p>`, diags };
  },

  // Optional: diagnostics for `mdplus check` only, for a plugin that draws in the browser and so
  // cannot find its errors while rendering.
  // check(src, block) { return []; },

  // Optional: scripts (paths from this folder, or absolute) inlined into pages that have one of the
  // plugin's blocks, each in its own <script>. They run after the page's own; redraw on the
  // "mdplus:update" event (the content was replaced) and "mdplus:theme" (detail: "light" or
  // "dark"; mdplus.theme() gives the current one).
  // client: ["client.js"],
};
