// load() is async; render() works only after it.
let ready = false;
export default {
  async load() { await new Promise((r) => setTimeout(r, 5)); ready = true; },
  render(src) { if (!ready) throw new Error("not loaded"); return { html: `<p class="slow">${src.trim().length} characters</p>` }; },
};
