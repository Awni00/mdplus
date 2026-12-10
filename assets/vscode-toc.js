// VS Code preview: highlight the current section in the ToC sidebar, and open a closed proof or
// callout that a link points into, as page.js does on the page. The preview updates its content in
// place while you type, so the links are looked up each time.
(function () {
  function update() {
    var links = document.querySelectorAll(".toc a");
    if (!links.length) return;
    var current = null;
    links.forEach(function (a) {
      var id = a.getAttribute("href").slice(1), h;
      try { id = decodeURIComponent(id); } catch (e) {}
      h = document.getElementById(id);
      if (h && h.getBoundingClientRect().top < 120) current = a;
    });
    links.forEach(function (a) { a.classList.toggle("active", a === (current || links[0])); });
  }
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
  addEventListener("scroll", update, { passive: true });
  addEventListener("vscode.markdown.updateContent", update);
  addEventListener("load", update);
  update();
})();
