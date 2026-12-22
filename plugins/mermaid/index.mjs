// mdplus plugin: ```mermaid blocks drawn by Mermaid 13, which draws without a browser, so the page
// gets SVG and no script. Each block is drawn twice, in Mermaid's light and dark themes, and the
// page shows the one that matches it: by mdplus's toggle or, before any choice, the system setting.
// (Mermaid's own "auto" theme keeps some light colours, such as sequence participants, in the dark.)
import mermaid from "mermaid";

// Which of the two drawings shows; the same few rules with every block.
const SWITCH = "<style>.mm-dark{display:none}@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .mm-dark{display:block}:root:not([data-theme=light]) .mm-light{display:none}}:root[data-theme=dark] .mm-dark{display:block}:root[data-theme=dark] .mm-light{display:none}</style>";

// A diagram may name its own theme (front matter or %%{init}%%), which then holds in light and dark.
const THEMES = ["default", "dark", "base", "forest", "neutral", "neo", "neo-dark", "redux", "redux-dark", "redux-color", "redux-dark-color", "classic", "classic-dark", "auto", "null"];

export default {
  // Every diagram type and theme Mermaid has, loaded once (about 0.2 s), so drawing can be sync.
  async load() {
    const types = [];
    for (const { id } of mermaid.getRegisteredDiagramsMetadata()) {
      try { await mermaid.preload({ types: [id] }); types.push(id); } catch { /* not a drawable type */ }
    }
    await mermaid.preload({ types, themes: THEMES });
  },

  render(src) {
    let light, dark;
    try {
      light = mermaid.renderSync(src, { config: { theme: "default" } });
      dark = mermaid.renderSync(src, { config: { theme: "dark" } });
    } catch (e) {
      return { diags: [{ level: "error", message: (e?.shortMessage ?? e?.message ?? String(e)).trim(), line: e?.line }] };
    }
    const diags = (light.warnings ?? []).map((w) => ({ level: "warning", message: w.message ?? String(w), line: w.line }));
    return { html: `${SWITCH}<div class="mm-light">${light.svg}</div><div class="mm-dark">${dark.svg}</div>`, diags };
  },
};
