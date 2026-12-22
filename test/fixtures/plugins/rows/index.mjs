// A table from comma-separated lines, from the block or {file=...}.
export default {
  render(src, block) {
    const text = block.attrs.file ? block.readFile(block.attrs.file) : src;
    const rows = text.trim().split("\n").map((l) => l.split(","));
    const cell = (tag) => (c) => `<${tag}>${c.trim()}</${tag}>`;
    return { html: `<table><thead><tr>${rows[0].map(cell("th")).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map(cell("td")).join("")}</tr>`).join("")}</tbody></table>` };
  },
};
