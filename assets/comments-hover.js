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
//
// A long thread that would push the next card away from its text folds to one line: its first author
// and words, and how many comments it has, in the colour of whoever wrote the last. Pinning opens it,
// over the cards below, which stay where they are; letting go folds it. On narrow pages, where cards
// push the text itself apart, every long thread folds, and a click opens it as well. Without the
// script, and in print, all threads are open.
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
  // Which cards fold, from the top down: { top: where its text is, open: its height, long, below: on a
  // narrow page }. A long card stays open while the next one keeps its place, give or take a line.
  function crowded(cards, folded, gap, line) {
    var y = -Infinity;
    return cards.map(function (c, i) {
      var at = Math.max(y, c.top), next = cards[i + 1];
      var f = c.long && (c.below || (!!next && at + c.open + gap > next.top + line));
      y = at + (f ? folded : c.open) + gap;
      return f;
    });
  }
  var opened = null, okey = "";   // the threads clicked open, and what they are on (as `key` for the pin)
  function has(ts, t) { return ts !== null && ts.split(" ").indexOf(t) >= 0; }
  function shown() {
    return [].filter.call(document.querySelectorAll(".cm-thread[data-t]"), function (c) { return mine(c) && c.offsetParent !== null && (!c.checkVisibility || c.checkVisibility()); });
  }
  function textOf(ts) { var a = ts === null ? null : anchorOf(first(ts)); return a ? a.textContent : ""; }
  function name(c) { var b = c.querySelector(":scope > .cm-by"), n = b && b.firstChild; return n && n.nodeType === 3 ? n.textContent.trim() : ""; }
  function span(cls, text) { var e = document.createElement("span"); e.className = cls; if (text) e.textContent = text; return e; }
  // The line a folded card shows, and the button that folds an open one.
  function line(t) {
    var cs = t.querySelectorAll(":scope > .cm-c"), last = cs[cs.length - 1], by = name(cs[0]), end = name(last);
    var b = document.createElement("button"), text = cs[0].cloneNode(true), row = text.querySelector(":scope > .cm-by"), verb = row && row.querySelector(".sg-verb");
    b.type = "button"; b.className = "cm-fold"; b.setAttribute("aria-expanded", "false");
    b.title = cs.length > 1 ? cs.length + " comments" + (end ? ", the last by " + end : "") : "Show the whole comment";
    if (row) row.remove();
    text.querySelectorAll(".cm-cacts").forEach(function (x) { x.remove(); });
    text.querySelectorAll("a").forEach(function (x) { x.replaceWith.apply(x, x.childNodes); });   // a click opens the thread
    if (by) b.appendChild(span("cm-fold-by", by));
    var cut = b.appendChild(span("cm-fold-text"));
    if (verb) { cut.appendChild(span("sg-verb", verb.textContent)); cut.append(" "); }
    while (text.firstChild) cut.appendChild(text.firstChild);
    if (cs.length > 1) { var n = b.appendChild(span("cm-fold-n", String(cs.length))); if (last.hasAttribute("data-a")) n.setAttribute("data-a", last.getAttribute("data-a")); }
    return b;
  }
  function closer() {
    var b = document.createElement("button");
    b.type = "button"; b.className = "cm-close"; b.title = "Fold this thread"; b.setAttribute("aria-label", b.title);
    b.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 4-4 4 4"/></svg>';
    return b;
  }
  function fold(anew) {
    var cs = shown(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    document.querySelectorAll(".cm-folded, .cm-open").forEach(function (c) { c.classList.remove("cm-folded", "cm-open"); c.style.marginBottom = ""; });
    var cards = cs.map(function (c) {
      var below = !!c.closest(".cm-below"), a = below ? null : anchorOf(c.getAttribute("data-t")), h = c.offsetHeight;
      return { top: (a || c).getBoundingClientRect().top, open: h, below: below, long: h > 9 * rem && !!c.querySelector(":scope > .cm-c") };
    });
    cs.forEach(function (c, i) {
      if (!cards[i].long) return;
      var old = c.querySelector(":scope > .cm-fold");
      if (old && anew) { old.remove(); old = null; }
      if (!old) c.insertBefore(line(c), c.firstChild);
      if (!c.querySelector(":scope > .cm-close")) c.appendChild(closer());
      c.classList.add("cm-folded");
    });
    var one = cs.filter(function (c, i) { return cards[i].long; })[0], h = one ? one.offsetHeight : 0;
    var is = cs.map(function (c) { return has(opened, c.getAttribute("data-t")) || c.classList.contains("cm-busy"); });   // busy: a reply or an edit is being written (comments.js)
    crowded(cards, h, rem / 2, 1.25 * rem).forEach(function (f, i) {
      var c = cs[i], open = is[i];
      if (!f || open) c.classList.remove("cm-folded");
      if (!f || !open) return;
      c.classList.add("cm-open");
      // The room it takes stays that of the folded card, so it lies over the cards below (but not over
      // the next one open with it: a block's threads open together).
      if (!cards[i].below && !is[i + 1]) c.style.marginBottom = rem / 2 - (cards[i].open - h) + "px";
    });
  }
  // Opens these threads and folds the others; `keep` stays where it is on the screen (on a narrow
  // page the text moves as cards open and fold above it).
  function show(ts, keep) {
    var y = keep && keep.getBoundingClientRect().top;
    opened = ts; okey = textOf(ts);
    fold();
    if (keep) { var d = keep.getBoundingClientRect().top - y; if (d) scrollTo({ top: scrollY + d, behavior: "instant" }); }
  }
  function close() {
    var c = document.activeElement && document.activeElement.closest(".cm-open");
    show(null, c);
    pin(null);
    if (c && c.classList.contains("cm-folded")) c.querySelector(":scope > .cm-fold").focus({ preventScroll: true });
  }

  document.addEventListener("click", function (e) {
    if (e.detail > 1 || !e.target.closest) return;   // the second click of a double click
    if (e.target.closest(".cm-close")) { close(); return; }
    var folded = e.target.closest(".cm-fold");
    if (!folded && e.target.closest("#cm-pop, #cm-pill, #cm-blk, a, button, summary, input, textarea")) return;
    if (!folded && String(getSelection())) return;   // the end of a selection, which may become a comment
    var card = e.target.closest(".cm-thread");
    if (card) {                                      // a card in the margin: its highlight comes level with it
      var n = card.getAttribute("data-t");
      if (n === null || !mine(card)) return;
      if (!has(opened, n)) show(n, card);
      if (!card.closest(".cm-below") && !has(pinned, n)) pin(n, true);
      if (folded && !e.detail) card.querySelector(":scope > .cm-close").focus({ preventScroll: true });   // from the keyboard
      return;
    }
    var t = at(e.target);
    if (t === null && document.querySelector(".cm-thread.cm-busy")) return;   // its draft stays beside its card
    if (t === opened && t !== null) t = null;        // a second click on the same highlight lets go
    if (t !== opened) show(t, t === null ? null : e.target);
    if (t !== pinned) pin(t);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && (pinned !== null || opened !== null) && !(e.target.closest && e.target.closest("#cm-pop"))) close();
  });
  addEventListener("resize", function () { fold(); slide(); });
  // A draft was closed or begun: a thread let go of meanwhile had stayed open for it (cm-busy).
  addEventListener("mdplus:draft", function () { fold(); slide(); });
  addEventListener("mdplus:update", function () {
    cur = null; on = [];
    if (opened !== null && textOf(opened) !== okey) opened = null;
    fold(true);
    if (pinned === null) return;
    var a = anchorOf(first(pinned));
    pin(a && a.textContent === key ? pinned : null);
  });
  // VS Code's built-in preview changes its page in place too.
  addEventListener("vscode.markdown.updateContent", function () { fold(true); });
  fold();
  addEventListener("load", function () { fold(); slide(); });   // the page's own script may have added to the cards
  // What moves the text or resizes a card: images and fonts that arrive, a callout that opens, zoom.
  if (window.ResizeObserver) new ResizeObserver(function () { fold(); }).observe(document.getElementById("mdplus-root") || document.body);
})();
