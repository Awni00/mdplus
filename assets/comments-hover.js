// Comments: pointing at a highlight lights up its card, and pointing at a card its highlight. A
// thread is in the page twice (a card in the margin, and one below its block for narrow pages) and
// the stylesheet shows one, which a highlight's neighbour selectors cannot reach; so the highlight
// and both cards carry the thread's number (data-t), and all of them get .cm-hot together.
// A display, ::: block, figure or table with threads lists all their numbers; a ::: block is pointed
// at by its head, a figure or table by its label.
// Copies in the ToC and in tooltips are left alone.
//
// Clicking a highlight pins its thread: it stays lit until Esc or a click elsewhere, and the cards in
// the margin slide together until its card is level with it, so a card pushed down by its neighbours
// can be read and answered. The slide is one value on the page's root (--cm-slide), which a new
// drawing of the page keeps, so its cards are drawn already in place; the pin stays if its thread is
// still there. A block with several threads pins them all. Narrow pages have no margin: there a
// click does nothing.
// Clicking a card pins its thread the other way round: the card stays under the pointer and the
// page scrolls with the slide, so its highlight comes level with it (where the page can scroll that
// far). The two move together in one animation, as a smooth scroll would not keep time with the
// slide's transition; the transition is off meanwhile (--cm-slide-t).
(function () {
  var cur = null, on = [], pinned = null, key = "", anim = 0;
  function mine(e) { return !e.closest(".toc, .mdplus-tip"); }
  function light(ts) {
    if (ts === cur && (!on.length || on[0].isConnected)) return;   // (serve swaps the page in place)
    cur = ts;
    on.forEach(function (e) { e.classList.remove("cm-hot"); });
    on = [];
    if (ts) ts.split(" ").forEach(function (t) {
      var q = '="' + t + '"], ';
      on = on.concat([].filter.call(document.querySelectorAll("mark.cm[data-t" + q + ".cm-thread[data-t" + q +
        '.math-display[data-t~="' + t + '"], .env[data-t~="' + t + '"], figure[data-t~="' + t + '"]'), mine));
    });
    on.forEach(function (e) { e.classList.add("cm-hot"); });
  }
  function at(n) {
    var x = n.closest && n.closest("mark.cm[data-t], .cm-thread[data-t], .math-display[data-t], .env-head, .fig-label");
    if (x && x.classList.contains("fig-label")) x = x.closest("figure[data-t]");
    else if (x && x.classList.contains("env-head")) {
      var b = x.parentElement && x.parentElement.parentElement;
      x = b && b.matches(".env[data-t]") && x.parentElement.matches(":is(p, summary):first-child") ? b : null;
    }
    return x && mine(x) ? x.getAttribute("data-t") : null;
  }
  document.addEventListener("mouseover", function (e) { light(at(e.target) || pinned); });
  document.documentElement.addEventListener("mouseleave", function () { light(pinned); });

  // What a thread's card is level with: its highlight, its display, its ::: block's head, or its
  // figure's or table's label.
  function anchorOf(t) {
    var a = [].find.call(document.querySelectorAll('main mark.cm[data-t="' + t + '"], main .math-display[data-t~="' + t + '"], main .env[data-t~="' + t + '"], main figure[data-t~="' + t + '"]'), mine);
    return !a ? a : a.matches(".env") ? a.querySelector(":scope > :is(p, summary):first-child > .env-head") : a.matches("figure") ? a.querySelector(".fig-label") : a;
  }
  function cardOf(t) {
    return [].find.call(document.querySelectorAll('main .cm-thread[data-t="' + t + '"]'), function (c) { return c.offsetParent !== null && !c.closest(".cm-below"); });
  }
  function first(ts) { return ts === null ? null : ts.split(" ")[0]; }
  function slide(still) {
    var root = document.getElementById("mdplus-root") || document.querySelector("main"), t = first(pinned), c = t === null ? null : cardOf(t), a = c && anchorOf(t);
    if (!root) return;
    cancelAnimationFrame(anim);
    root.style.removeProperty("--cm-slide-t");
    document.documentElement.style.removeProperty("scroll-behavior");
    if (!a) { root.style.removeProperty("--cm-slide"); return; }
    var y = 0;
    for (var e = c; e; e = e.offsetParent) y += e.offsetTop;   // where the card is without the slide (offsets leave out translate)
    var to = Math.round(a.getBoundingClientRect().top + scrollY - y);
    if (!still) { root.style.setProperty("--cm-slide", to + "px"); return; }
    // The card stays where it is on the screen: the page scrolls by as much as the cards slide.
    var from = parseFloat(root.style.getPropertyValue("--cm-slide")) || 0, d = to - from, y0 = scrollY, t0 = performance.now();
    var ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300;
    root.style.setProperty("--cm-slide-t", "0s");
    document.documentElement.style.setProperty("scroll-behavior", "auto");   // the page's own is smooth
    (function step(now) {
      var k = ms ? Math.min(1, Math.max(0, now - t0) / ms) : 1, f = 1 - Math.pow(1 - k, 3);
      root.style.setProperty("--cm-slide", Math.round(from + d * f) + "px");
      scrollTo(scrollX, y0 + d * f);
      if (k < 1) anim = requestAnimationFrame(step);
      else { root.style.removeProperty("--cm-slide-t"); document.documentElement.style.removeProperty("scroll-behavior"); }
    })(t0);
  }
  function pin(ts, still) {
    if (ts !== null && (!cardOf(first(ts)) || !anchorOf(first(ts)))) ts = null;
    pinned = ts;
    key = ts === null ? "" : anchorOf(first(ts)).textContent;
    slide(still && ts !== null);
    light(ts);
  }
  document.addEventListener("click", function (e) {
    if (e.detail > 1 || !e.target.closest) return;   // the second click of a double click
    if (e.target.closest("#cm-pop, #cm-pill, #cm-blk, a, button, summary, input, textarea")) return;
    if (String(getSelection())) return;              // the end of a selection, which may become a comment
    var card = e.target.closest(".cm-thread");
    if (card) {                                      // a card in the margin: its highlight comes level with it
      var n = card.getAttribute("data-t");
      if (n !== null && mine(card) && !card.closest(".cm-below") && (pinned === null || pinned.split(" ").indexOf(n) < 0)) pin(n, true);
      return;
    }
    var t = at(e.target);
    if (t !== pinned) pin(t);
    else if (t !== null) pin(null);                  // a second click on the same highlight lets go
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && pinned !== null && !(e.target.closest && e.target.closest("#cm-pop"))) pin(null);
  });
  addEventListener("resize", function () { slide(); });
  addEventListener("mdplus:update", function () {
    cur = null; on = [];
    if (pinned === null) return;
    var a = anchorOf(first(pinned));
    pin(a && a.textContent === key ? pinned : null);
  });
})();
