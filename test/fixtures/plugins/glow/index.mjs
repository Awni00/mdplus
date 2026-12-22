// A browser plugin: the page script draws <pre class="glow"> blocks; check() flags "oops".
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
export default {
  render: (src) => ({ html: `<pre class="glow">${esc(src)}</pre>` }),
  check: (src, block) => (block.attrs.file ? block.readFile(block.attrs.file) : src).split("\n").flatMap((l, i) => (l.includes("oops") ? [{ level: "warning", message: "oops found", line: i + 1 }] : [])),
  client: ["client.js"],
};
