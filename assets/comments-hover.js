// Comments: pointing at a highlight lights up its card, and pointing at a card its highlight. A
// thread is in the page twice (a card in the margin, and one below its block for narrow pages) and
// the stylesheet shows one, which a highlight's neighbour selectors cannot reach; so the highlight
// and both cards carry the thread's number (data-t), and all of them get .cm-hot together.
// Copies in the ToC and in tooltips are left alone.
(function () {
  var cur = null, on = [];
  function light(t) {
    if (t === cur && (!on.length || on[0].isConnected)) return;   // (serve swaps the page in place)
    cur = t;
    on.forEach(function (e) { e.classList.remove("cm-hot"); });
    on = t === null ? [] : [].filter.call(document.querySelectorAll('mark.cm[data-t="' + t + '"], .cm-thread[data-t="' + t + '"]'),
      function (e) { return !e.closest(".toc, .mdplus-tip"); });
    on.forEach(function (e) { e.classList.add("cm-hot"); });
  }
  document.addEventListener("mouseover", function (e) {
    var x = e.target.closest && e.target.closest("mark.cm[data-t], .cm-thread[data-t]");
    light(x && !x.closest(".toc, .mdplus-tip") ? x.getAttribute("data-t") : null);
  });
  document.documentElement.addEventListener("mouseleave", function () { light(null); });
})();
