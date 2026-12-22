// Draws the block's text in capitals as an SVG; "BAD" on a line is an error there, "WARN" a warning.
export default {
  render(src) {
    const lines = src.split("\n");
    const diags = [];
    lines.forEach((l, i) => {
      if (l.includes("BAD")) diags.push({ level: "error", message: "BAD is not allowed", line: i + 1 });
      if (l.includes("WARN")) diags.push({ level: "warning", message: "WARN is a warning", line: i + 1 });
    });
    if (diags.some((d) => d.level === "error")) return { diags };
    const text = src.trim().toUpperCase().replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return {
      diags,
      svg: `<?xml version="1.0"?>\n<!DOCTYPE svg>\n<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><defs><path id="p" d="M0 0"/></defs><text fill="currentColor" y="15">${text}</text><use href="#p"/><use href="#elsewhere"/></svg>`,
    };
  },
};
