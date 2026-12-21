// Marks each glow block with the theme; a string with a closing script tag tests the escaping.
(function () {
  var tag = "</script>";
  function draw() { document.querySelectorAll("pre.glow").forEach(function (p) { p.dataset.drawn = mdplus.theme(); p.dataset.tag = tag.length; }); }
  draw();
  addEventListener("mdplus:update", draw);
  addEventListener("mdplus:theme", draw);
})();
