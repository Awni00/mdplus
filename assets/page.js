// Theme toggle, ToC highlighting, and opening <details> for printing.
(function () {
  var root = document.documentElement;
  document.querySelector(".theme-toggle").addEventListener("click", function () {
    var current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    var next = current === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("mdplus-theme", next); } catch (e) {}
  });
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
  var opened = [];
  addEventListener("beforeprint", function () {
    document.querySelectorAll("details:not([open])").forEach(function (d) { d.open = true; opened.push(d); });
  });
  addEventListener("afterprint", function () { opened.forEach(function (d) { d.open = false; }); opened = []; });
})();
