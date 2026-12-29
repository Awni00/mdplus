// Theme toggle, ToC (its highlighting and folding), printing (in light, with every <details> open), and opening
// <details> for links into them.
(function () {
  var root = document.documentElement;
  // On the document, since the toggle is in the part of the page that serve and the panel swap.
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".theme-toggle")) return;
    var current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    var next = current === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("mdplus-theme", next); } catch (e) {}
  });
  // Plugins' scripts read the theme from mdplus.theme() and redraw on "mdplus:theme" (its detail:
  // "light" or "dark"), fired however it changes: the toggle, the system, the VS Code panel.
  var dark = matchMedia("(prefers-color-scheme: dark)");
  function shown() { return root.dataset.theme || (dark.matches ? "dark" : "light"); }
  var last = shown();
  function changed() {
    var t = shown();
    if (t !== last) { last = t; dispatchEvent(new CustomEvent("mdplus:theme", { detail: t })); }
  }
  new MutationObserver(changed).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (dark.addEventListener) dark.addEventListener("change", changed);
  window.mdplus = { theme: shown };
  function update() {
    var links = document.querySelectorAll(".toc a");
    if (!links.length) return;
    var current = null;
    links.forEach(function (a) {
      var h = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
      if (h && h.getBoundingClientRect().top < 120) current = a;
    });
    current = current || links[0];
    var dashes = document.querySelectorAll(".toc-show i");
    links.forEach(function (a, i) {
      a.classList.toggle("active", a === current);
      if (dashes[i]) dashes[i].classList.toggle("active", a === current);
    });
    // The list follows the text, but does not move under the pointer.
    var toc = document.querySelector(".toc"), list = toc.querySelector(".toc-box");
    if (!list || toc.matches(":hover")) return;
    if (list.scrollHeight <= list.clientHeight + 2 || getComputedStyle(list).position === "static") list = toc;
    var a = current.getBoundingClientRect(), b = list.getBoundingClientRect();
    if (list.scrollHeight > list.clientHeight && (a.top < b.top + 40 || a.bottom > b.bottom - 40)) list.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2;
  }
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  addEventListener("mdplus:update", update);
  update();
  // The ToC. .toc-open on the root opens it for now: over the text from the rail, or below its line on a
  // narrow page. data-toc is the reader's choice of sidebar ("open") or rail ("closed"), kept only
  // while it differs from what the width gives. Both are outside the part that serve and the panel swap.
  function openToc(on) {
    root.classList.toggle("toc-open", on);
    var b = document.querySelector(".toc-show");
    if (b) b.setAttribute("aria-expanded", on);
  }
  function over() { var b = document.querySelector(".toc-box"); return !b || getComputedStyle(b).position === "fixed"; }   // else in the page's flow, where closing it moves the text
  function isRail() { return getComputedStyle(document.querySelector(".toc-show")).display !== "none"; }
  function keepToc() {
    var next = isRail() ? "open" : "closed";
    delete root.dataset.toc;
    if (isRail() === (next === "open")) root.dataset.toc = next;
    try { if (root.dataset.toc) localStorage.setItem("mdplus-toc", next); else localStorage.removeItem("mdplus-toc"); } catch (e) {}
    openToc(false);
    update();
    dispatchEvent(new Event("resize"));   // the comment cards moved: they fold and slide again
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (t.closest(".toc-keep")) keepToc();
    else if (t.closest(".toc-show")) openToc(!root.classList.contains("toc-open"));
    else if (root.classList.contains("toc-open") && (t.closest(".toc a") || (!t.closest(".toc") && over()))) openToc(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && root.classList.contains("toc-open")) openToc(false);
    if (e.key !== "t" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable], dialog")) return;
    var keep = document.querySelector(".toc-keep");
    if (keep && getComputedStyle(keep).display !== "none") keepToc();
  });
  addEventListener("mdplus:update", function () { openToc(root.classList.contains("toc-open")); });
  // A link to a place inside a closed proof or callout opens it first.
  function reveal(id) {
    try { id = decodeURIComponent(id); } catch (e) {}
    for (var t = id && document.getElementById(id); t; t = t.parentElement) if (t.tagName === "DETAILS") t.open = true;
  }
  addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a) reveal(a.getAttribute("href").slice(1));
  }, true);
  addEventListener("hashchange", function () { reveal(location.hash.slice(1)); });
  if (location.hash) reveal(location.hash.slice(1));
  // Paper is light. The theme itself changes for the print, so that themes' and plugins' own rules for
  // dark follow, as well as the page's.
  var opened = [], before = null;
  addEventListener("beforeprint", function () {
    if (!before) before = { theme: root.dataset.theme };
    root.dataset.theme = "light";
    document.querySelectorAll("details:not([open])").forEach(function (d) { d.open = true; opened.push(d); });
  });
  addEventListener("afterprint", function () {
    if (before && before.theme) root.dataset.theme = before.theme; else if (before) delete root.dataset.theme;
    before = null;
    opened.forEach(function (d) { d.open = false; });
    opened = [];
  });
})();
