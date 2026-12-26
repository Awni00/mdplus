// Moving between notes (serve and the VS Code panel): the "go to note" box, and on a folder's
// landing page the filter, the order and the folded introduction. The page's content is swapped in
// place on an update, so what the reader chose is kept here and put back on "mdplus:update".
(function () {
  var d = document;
  function all(s, r) { return [].slice.call((r || d).querySelectorAll(s)); }
  function words(q) { return q.toLowerCase().split(/\s+/).filter(Boolean); }
  function has(text, ws) { return ws.every(function (w) { return text.indexOf(w) >= 0; }); }
  function key(e, k) { return e.key === k && !e.metaKey && !e.ctrlKey && !e.altKey; }

  // The landing page.
  var list = d.querySelector(".n-list"), name = list && "mdplus-list:" + list.dataset.dir;
  var state = { q: "", sort: "folder", open: false }, typing = false;
  // Titles only, or details too: one choice for all folders, kept for later visits.
  var full = false;
  try { full = localStorage.getItem("mdplus-details") === "on"; } catch (e) { /* no storage */ }
  // The folders folded on this page, by name, kept for later visits too.
  var shut = [];
  function recall() { try { shut = JSON.parse(localStorage.getItem("mdplus-folded:" + list.dataset.dir)) || []; } catch (e) { /* no storage */ } }
  if (list) {
    try { state = Object.assign(state, JSON.parse(sessionStorage.getItem(name))); } catch (e) { /* no storage */ }
    // Back (or a reload) finds the list as it was left; a link to the folder finds all its notes.
    // The VS Code panel says which it is in __mdplusCame.
    var nav = performance.getEntriesByType("navigation")[0], came = window.__mdplusCame || (nav && nav.type);
    if (!/^(back|reload)/.test(came)) state.q = "";
    recall();
    apply();
    // A page that needs new styles is loaded again, also while the filter is being typed in.
    if (state.typing && came === "reload") refocus();
    delete state.typing;
    addEventListener("resize", fold);
    addEventListener("mdplus:update", function () {
      var y = scrollY;
      apply();
      if (typing) refocus();
      scrollTo({ top: y, behavior: "instant" });
    });
    d.addEventListener("focusin", function (e) {
      typing = e.target.matches(".n-bar input"); save();
      // Tabbing into the hidden part of the introduction shows it.
      var intro = e.target.closest(".n-body") && d.querySelector(".n-intro.long");
      if (intro && !state.open) set({ open: true });
    });
    d.addEventListener("input", function (e) { if (e.target.matches(".n-bar input")) set({ q: e.target.value }); });
    d.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b && !e.target.matches("input")) { typing = false; save(); }
      if (!b) return;
      if (b.matches(".n-sort button")) set({ sort: b.dataset.k });
      if (b.matches(".n-details")) { full = !full; try { localStorage.setItem("mdplus-details", full ? "on" : "off"); } catch (e) { /* no storage */ } apply(); }
      if (b.matches(".n-fold")) {
        recall();     // another tab may have folded some too
        var s = b.closest("section"), f = s.dataset.name;
        shut = shut.filter(function (x) { return x !== f; }).concat(s.classList.contains("shut") ? [] : f);
        try { localStorage.setItem("mdplus-folded:" + list.dataset.dir, JSON.stringify(shut)); } catch (e) { /* no storage */ }
        apply();
      }
      if (b.matches(".n-more")) { set({ open: !state.open }); if (!state.open) scrollTo({ top: 0, behavior: "instant" }); }
    });
  }
  function save() { try { sessionStorage.setItem(name, JSON.stringify(Object.assign({ typing: typing }, state))); } catch (e) { /* no storage */ } }
  function set(change) { Object.assign(state, change); save(); apply(); }
  function refocus() { var i = d.querySelector(".n-bar input"); typing = true; i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); }
  function apply() {
    var input = d.querySelector(".n-bar input"), groups = d.querySelector(".n-groups"), flat = d.querySelector(".n-flat"), ws = words(state.q), any = false;
    if (input.value !== state.q) input.value = state.q;
    all(".n-sort button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.k === state.sort); });
    d.querySelector(".n-list").classList.toggle("full", full);
    d.querySelector(".n-details").setAttribute("aria-pressed", full);
    input.placeholder = full ? "Filter by title, folder or details" : "Filter by title or folder";
    fold();
    if (!groups) return;     // an empty folder
    var byFolder = state.sort === "folder";
    groups.hidden = !byFolder;
    flat.hidden = byFolder;
    flat.textContent = "";
    if (!byFolder) all(".note", groups).sort(function (a, b) {
      return (state.sort === "open" ? b.dataset.open - a.dataset.open : 0) || b.dataset.ms - a.dataset.ms;
    }).forEach(function (n) { flat.appendChild(n.cloneNode(true)); });
    all(".note", byFolder ? groups : flat).forEach(function (n) { n.hidden = !has(n.dataset.q + (full ? " " + n.dataset.info : ""), ws); any = any || !n.hidden; });
    all("section", groups).forEach(function (s) {
      s.hidden = !s.querySelector(".note:not([hidden])");
      // The filter also finds notes in folded folders, so while it is on all are open, without arrows.
      var fold = s.querySelector(".n-fold"), closed = !ws.length && shut.indexOf(s.dataset.name) >= 0;
      if (!fold) return;
      s.classList.toggle("shut", closed);
      fold.setAttribute("aria-expanded", !closed);
      fold.disabled = ws.length > 0;
    });
    d.querySelector(".n-none").hidden = any;
  }
  // A long introduction shows its first lines; one only a little longer than those is shown whole.
  function fold() {
    var intro = d.querySelector(".n-intro"), more = d.querySelector(".n-more");
    if (!intro) return;
    var rem = parseFloat(getComputedStyle(d.documentElement).fontSize);
    intro.classList.toggle("long", d.querySelector(".n-body").scrollHeight > 1.5 * 13 * rem);
    intro.classList.toggle("open", state.open);
    more.setAttribute("aria-expanded", state.open);
    more.textContent = state.open ? "Show less" : "Show all of " + more.dataset.name;
  }

  // The "go to note" box. The host gives the list when the box opens: serve at an address, the
  // VS Code panel through __mdplusNotes. Notes of the same folder come first.
  var box, input, items, none, notes, on = 0;
  var ask = window.__mdplusNotes || function (done) { fetch("/__mdplus/notes").then(function (r) { return r.json(); }).then(done, function () { done(null); }); };
  function build() {
    box = d.createElement("dialog");
    box.className = "go";
    box.setAttribute("aria-label", "Go to note");
    box.innerHTML = '<input type="search" placeholder="Go to note" aria-label="Go to note" role="combobox" aria-expanded="true" aria-controls="go-list" autocomplete="off" spellcheck="false"><ol id="go-list" role="listbox" aria-label="Notes"></ol><p></p>';
    d.body.appendChild(box);
    input = box.querySelector("input"); items = box.querySelector("ol"); none = box.querySelector("p");
    input.addEventListener("input", function () { on = 0; draw(); });
    box.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on += e.key === "ArrowDown" ? 1 : -1; mark(); }
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); var a = items.children[on] && items.children[on].firstChild; if (a) a.click(); }
      e.stopPropagation();   // Esc here closes the box only
    });
    box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("a")) box.close(); });
  }
  function open(crumbs) {
    if (!box) build();
    if (box.open) return;
    input.value = ""; on = 0;
    box.showModal();
    input.focus();
    draw();
    ask(function (l) {
      var file = crumbs.dataset.file, dir = file.slice(0, file.lastIndexOf("/") + 1);
      function near(n) { return n.file.indexOf(dir) === 0 ? 0 : 1; }
      function folder(n) { return n.file.slice(0, n.file.lastIndexOf("/") + 1); }
      notes = l && l.filter(function (n) { return n.file !== file; }).sort(function (a, b) {
        return near(a) - near(b) || folder(a).localeCompare(folder(b)) || a.title.localeCompare(b.title);
      });
      draw(l ? "" : "The list of notes could not be loaded.");
    });
  }
  function draw(problem) {
    var ws = words(input.value);
    items.textContent = "";
    (notes || []).forEach(function (n) {
      if (!has((n.title + " " + n.file).toLowerCase(), ws)) return;
      var li = d.createElement("li"), a = d.createElement("a"), t = d.createElement("span"), s = d.createElement("small");
      li.setAttribute("role", "option"); li.id = "go-" + items.children.length;
      a.href = n.href; a.tabIndex = -1; t.textContent = n.title;
      s.textContent = (n.open ? n.open + (n.open > 1 ? " open threads" : " open thread") + " · " : "") + n.file.slice(0, Math.max(0, n.file.lastIndexOf("/")));
      a.append(t, s); li.append(a); items.append(li);
    });
    none.textContent = problem || (notes ? "No notes match." : "Listing the notes…");
    none.hidden = items.children.length > 0;
    mark();
  }
  function mark() {
    var l = items.children;
    on = Math.max(0, Math.min(on, l.length - 1));
    for (var i = 0; i < l.length; i++) l[i].setAttribute("aria-selected", i === on);
    if (l[on]) { l[on].scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", l[on].id); }
    else input.removeAttribute("aria-activedescendant");
  }

  d.addEventListener("click", function (e) { if (e.target.closest(".goto")) open(d.querySelector(".crumbs")); });
  d.addEventListener("keydown", function (e) {
    var t = e.target, filter = d.querySelector(".n-bar input");
    if (filter && t === filter && e.key === "Escape") { typing = false; set({ q: "" }); filter.blur(); return; }
    if (!key(e, "/") || (t.closest && t.closest("input, textarea, select, [contenteditable]"))) return;
    var crumbs = d.querySelector(".crumbs[data-file]");
    if (filter) { e.preventDefault(); filter.focus(); } else if (crumbs) { e.preventDefault(); open(crumbs); }
  });
})();
