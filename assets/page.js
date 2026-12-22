// Theme toggle, ToC highlighting, printing (in light, with every <details> open), and opening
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
    links.forEach(function (a) { a.classList.toggle("active", a === (current || links[0])); });
  }
  addEventListener("scroll", update, { passive: true });
  addEventListener("mdplus:update", update);
  update();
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
