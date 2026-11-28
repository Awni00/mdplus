// VS Code preview: highlight the current section in the ToC sidebar, as page.js does on the page.
// The preview updates its content in place while you type, so the links are looked up each time.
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
  addEventListener("scroll", update, { passive: true });
  addEventListener("vscode.markdown.updateContent", update);
  addEventListener("load", update);
  update();
})();
