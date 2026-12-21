// mdplus plugin: ```csv and ```tsv blocks as tables, from the block's rows or a file.
//
//   ```csv {file=results/sweep.csv}     rows from a file (watched: the page updates when it changes)
//   ```csv {header=false}               no header row
//   ```csv {sep=;}                      another separator (```tsv: a tab)
//
// Columns whose cells are all numbers are right-aligned, in figures of one width. With a caption
// line (`: Caption {#tab:x}`) the block is a numbered table, as a Markdown table is.

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const NUMBER = /^[-+−]?(\d[\d,_ ]*)?\.?\d+(e[-+]?\d+)?%?$/i;

export default {
  render(src, block) {
    const text = block.attrs.file ? block.readFile(block.attrs.file) : src;
    const sep = block.attrs.sep === "tab" || block.lang === "tsv" ? "\t" : block.attrs.sep ?? ",";
    if (sep.length !== 1) return { diags: [{ level: "error", message: `sep must be one character or "tab", not "${sep}"` }] };
    const { rows, error } = parse(text, sep);
    if (error) return { diags: [{ level: "error", ...error, line: block.attrs.file ? undefined : error.line }] };
    if (!rows.length) return { diags: [{ level: "error", message: block.attrs.file ? `${block.attrs.file} has no rows` : "the block has no rows" }] };
    const head = block.attrs.header === "false" ? null : rows[0], body = head ? rows.slice(1) : rows;
    const width = Math.max(...rows.map((r) => r.length));
    const numeric = Array.from({ length: width }, (_, c) => body.some((r) => r[c]?.trim()) && body.every((r) => !r[c]?.trim() || NUMBER.test(r[c].trim())));
    const cell = (tag, c, v) => `<${tag}${numeric[c] ? ' style="text-align: right; font-variant-numeric: tabular-nums"' : ""}>${esc((v ?? "").trim())}</${tag}>`;
    const row = (tag) => (r) => `<tr>${Array.from({ length: width }, (_, c) => cell(tag, c, r[c])).join("")}</tr>`;
    return { html: `<table>${head ? `<thead>${row("th")(head)}</thead>` : ""}<tbody>${body.map(row("td")).join("")}</tbody></table>` };
  },
};

/** RFC 4180: quoted fields hold separators, line breaks and doubled quotes; blank lines are skipped. */
export function parse(text, sep = ",") {
  const rows = [];
  let row = [], field = "", quoted = false, line = 1, at = 1, i = 0;
  const end = () => { row.push(field); field = ""; };
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else { if (ch === "\n") line++; field += ch; }
    } else if (ch === '"' && !field.trim()) { quoted = true; field = ""; at = line; }
    else if (ch === sep) end();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      end();
      if (row.some((f) => f.trim())) rows.push(row);
      row = []; line++;
    } else field += ch;
  }
  if (quoted) return { rows, error: { message: "a quoted field is not closed", line: at } };
  end();
  if (row.some((f) => f.trim())) rows.push(row);
  return { rows };
}
