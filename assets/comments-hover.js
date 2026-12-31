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
// Every thread folds to one line: its first author and words, and a switch with the number of comments,
// in the colour of whoever wrote the last. On an open card the switch is at the end of the first name
// row, in the same place, so a second click undoes the first. A long thread has a second one at its
// bottom. An open long thread shows its first comment and its last turn (the comments its last author ends
// with, and the ones by another they answer); a row between them shows the earlier ones and hides them
// again, until the thread is folded.
// A page starts with the long threads folded that would push the next card away from its text (on narrow
// pages, where cards push the text itself apart, all long ones); from then on a thread stays as it was
// set, also when the page is drawn anew. Clicking a highlight unfolds its thread.
// Without the script, and in print, all threads are open in full and there are no switches.
//
// A pill at the bottom of the cards' column (#cm-nav) goes from thread to thread: an arrow on either side
// of their number, which opens a list of them all. n and p step too. A step unfolds and pins the thread, and
// scrolls the page with the slide, so that the text and its card come level at the same place each time. It
// also reaches the threads whose card is below their text. The pill is outside the part of the page that
// serve and the panel swap.
(function () {
  var cur = null, on = [], pinned = null, key = "", anim = 0;
  var nth = -1, from = null, nav = null, listed = false;   // the pill: see step() and makeNav()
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
  // The cards slide until the pinned one is level with its text. With `goal` the page scrolls in the same
  // animation: true, by as much as the cards slide, so that the card stays where it is on the screen; a
  // number, to there.
  function slide(goal) {
    var root = document.getElementById("mdplus-root") || document.querySelector("main"), t = first(pinned), c = t === null ? null : cardOf(t), a = c && anchorOf(t);
    if (!root) return;
    cancelAnimationFrame(anim);
    root.style.removeProperty("--cm-slide-t");
    document.documentElement.style.removeProperty("scroll-behavior");
    if (!a && typeof goal !== "number") { root.style.removeProperty("--cm-slide"); return; }
    var y = 0;
    for (var e = c; e; e = e.offsetParent) y += e.offsetTop;   // where the card is without the slide (offsets leave out translate)
    var to = a ? Math.round(a.getBoundingClientRect().top + scrollY - y) : 0;
    if (!goal && goal !== 0) { root.style.setProperty("--cm-slide", to + "px"); return; }
    var was = parseFloat(root.style.getPropertyValue("--cm-slide")) || 0, d = to - was, y0 = scrollY, dy = goal === true ? d : goal - y0, t0 = performance.now();
    var ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300;
    root.style.setProperty("--cm-slide-t", "0s");
    document.documentElement.style.setProperty("scroll-behavior", "auto");   // the page's own is smooth
    (function step(now) {
      var k = ms ? Math.min(1, Math.max(0, now - t0) / ms) : 1, f = 1 - Math.pow(1 - k, 3);
      root.style.setProperty("--cm-slide", Math.round(was + d * f) + "px");
      scrollTo(scrollX, y0 + dy * f);
      if (k < 1) anim = requestAnimationFrame(step);
      else { root.style.removeProperty("--cm-slide-t"); document.documentElement.style.removeProperty("scroll-behavior"); }
    })(t0);
  }
  // Without a card in the margin only a step pins a thread (it gives a number), and it stays pinned.
  function pin(ts, goal) {
    if (ts !== null && (!anchorOf(first(ts)) || !(cardOf(first(ts)) || ts === pinned || typeof goal === "number"))) ts = null;
    if (ts === null && nth >= 0) from = { i: nth, y: scrollY };
    pinned = ts;
    key = ts === null ? "" : anchorOf(first(ts)).textContent;
    slide(ts === null ? undefined : goal);
    light(ts);
    showNav();
  }
  // How many comments an open long thread hides after its first, from who wrote each: all before its last
  // turn (the run of comments by the last author, and the run by another before it), if that is two or
  // more. While a draft is open, none from number `kept` on, so that what was in view stays.
  function hides(by, kept) {
    var i = by.length - 1;
    while (i > 0 && by[i - 1] === by[i]) i--;
    if (i > 0) i--;
    while (i > 0 && by[i - 1] === by[i]) i--;
    if (kept < i) i = kept;
    return i > 2 ? i - 1 : 0;
  }
  function authors(t) { return [].map.call(comments(t), name); }
  // Which cards start folded, from the top down: { top: where its text is, open: its height, long, below: on a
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
  function has(ts, t) { return ts !== null && ts.split(" ").indexOf(t) >= 0; }
  function shown() {
    return [].filter.call(document.querySelectorAll(".cm-thread[data-t]"), function (c) { return mine(c) && c.offsetParent !== null && (!c.checkVisibility || c.checkVisibility()); });
  }
  function el(tag, cls, inner) { var e = document.createElement(tag); e.className = cls; if (inner) e.append(inner); return e; }
  function chevron(d) {
    var t = document.createElement("template");
    t.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
    return t.content;
  }
  function name(c) { var b = c.querySelector(":scope > .cm-by"), n = b && [].find.call(b.childNodes, function (x) { return x.nodeType === 3; }); return n ? n.textContent.trim() : ""; }
  function comments(t) { return t.querySelectorAll(":scope > .cm-c"); }
  function button(cls, open, title) {
    var b = el("button", cls);
    b.type = "button"; b.title = title; b.setAttribute("data-fold", ""); b.setAttribute("aria-expanded", String(open));
    return b;
  }
  // The switch: the number of comments, if there are several, and an arrow.
  function count(e, t, open) {
    var cs = comments(t), last = cs[cs.length - 1];
    e.classList.add("cm-n");
    if (cs.length > 1) e.append(String(cs.length)); else e.classList.add("cm-n1");
    if (last && last.hasAttribute("data-a")) e.setAttribute("data-a", last.getAttribute("data-a"));
    e.append(chevron(open ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"));
    return e;
  }
  // The line a folded card shows. All of it is the button.
  function line(t) {
    var cs = comments(t), end = cs.length > 1 ? name(cs[cs.length - 1]) : "";
    var b = button("cm-fold", false, "Unfold thread" + (cs.length > 1 ? " (" + cs.length + " comments" + (end ? ", the last by " + end : "") + ")" : ""));
    brief(b, t);
    b.append(count(el("span", ""), t, false));
    return b;
  }
  // A thread in one line: its first author and words.
  function brief(b, t) {
    var c = comments(t)[0], by = name(c || t);
    var verb = (c || t).querySelector(":scope > .cm-by > .sg-verb"), text = c ? c.cloneNode(true) : el("span", "");
    text.querySelectorAll(".cm-by, .cm-tools").forEach(function (x) { x.remove(); });
    text.querySelectorAll("a").forEach(function (x) { x.replaceWith.apply(x, x.childNodes); });   // a click is the line's
    if (by) b.append(el("span", "cm-fold-by", by));
    var words = b.appendChild(el("span", "cm-fold-text"));
    if (verb) words.append(el("span", "sg-verb", verb.textContent), " ");
    words.append.apply(words, text.childNodes);
  }
  // Gives a card its folded line and its switches: one in its first name row (without a name, in the
  // first line), after Edit and Delete (comments.js), and one at the bottom, which shows on a long
  // card without a footer (in the footer, comments.js has its own).
  function dress(t, anew) {
    if (anew) t.querySelectorAll(":scope > .cm-fold, .cm-sw, :scope > .cm-more, :scope > .cm-end").forEach(function (x) { x.remove(); });
    else if (t.querySelector(":scope > .cm-fold")) return;
    var c = comments(t)[0] || t, row = c.querySelector(":scope > .cm-by") || c, tools = row.querySelector(":scope > .cm-tools");
    t.prepend(line(t));
    if (!tools) { tools = el("span", "cm-tools"); row.insertBefore(tools, row === t ? row.children[1] : row.firstChild); }
    var sw = tools.appendChild(count(button("cm-sw", true, "Fold thread"), t, true)), n = comments(t).length;
    sw.setAttribute("aria-label", n > 1 ? "Fold thread (" + n + " comments)" : "Fold thread");   // (its text is the number alone)
    var end = button("cm-end-fold", true, "Fold thread");
    end.append("Fold", chevron("m4 10 4-4 4 4"));
    t.append(el("span", "cm-end", end));
    if (hides(authors(t))) { var more = el("button", "cm-more"); more.type = "button"; c.after(more); }
  }
  // Marks the comments a long card leaves out (.cm-mid) and words the row that shows them. With `all`
  // they are shown.
  function part(t, h, all) {
    var row = t.querySelector(":scope > .cm-more");
    t.classList.toggle("cm-part", h > 0);
    t.classList.toggle("cm-all", h > 0 && all);
    comments(t).forEach(function (c, i) { c.classList.toggle("cm-mid", i > 0 && i <= h); });
    if (!row || !h) return;
    row.textContent = all ? "Hide earlier comments" : h + " earlier comments";
    row.setAttribute("aria-expanded", String(all));
  }

  // The threads set by hand, by number: { open, all: with its earlier comments, kept: see hides, said: the
  // first comment, on: what the thread is on }.
  var set = {};
  function said(t) {
    var c = comments(t)[0], x;
    if (!c) return "";
    if (c.hasAttribute("data-src")) return c.getAttribute("data-src");
    x = c.cloneNode(true);
    x.querySelectorAll(".cm-by, .cm-tools").forEach(function (y) { y.remove(); });
    return x.textContent;
  }
  function choose(card, open, all, kept) {
    var t = card.getAttribute("data-t"), a = anchorOf(t);
    set[t] = { open: open, all: !!all, kept: kept, said: said(card), on: a ? a.textContent : "" };
  }
  // The same threads on a page drawn anew, where their numbers may have changed: `now` is its threads,
  // { t, said, on }. A thread is known by its first comment and what it is on, then by either.
  function follow(was, now) {
    var to = {}, left = Object.keys(was);
    [function (a, b) { return a.said === b.said && a.on === b.on; },
     function (a, b) { return a.said && a.said === b.said; },
     function (a, b, t) { return a.on === b.on && t === b.t; }].forEach(function (same) {
      left = left.filter(function (t) {
        var fit = now.filter(function (n) { return !to[n.t] && same(was[t], n, t); });
        var n = fit.filter(function (x) { return x.t === t; })[0] || fit[0];
        if (n) to[n.t] = { open: was[t].open, all: was[t].all, kept: was[t].kept, said: n.said, on: n.on };
        return !n;
      });
    });
    return to;
  }
  function refollow() {
    var seen = {}, now = [];
    if (Object.keys(set).length) document.querySelectorAll(".cm-thread[data-t]").forEach(function (c) {
      var t = c.getAttribute("data-t"), a;
      if (seen[t] || !mine(c)) return;
      seen[t] = 1; a = anchorOf(t);
      now.push({ t: t, said: said(c), on: a ? a.textContent : "" });
    });
    set = follow(set, now);
  }

  // Folds and unfolds every card as it is set, or else as the page starts. That does not depend on what
  // is set, so folding one thread never folds another. The cards are all opened for a moment to be measured:
  // the browser must not scroll to make up for that (nor for a thread that opens, whose top stays in place).
  function fold(anew) {
    var root = document.documentElement, cs = shown(), rem = parseFloat(getComputedStyle(root).fontSize) || 16;
    if (!anew) root.style.setProperty("overflow-anchor", "none");
    document.querySelectorAll(".cm-folded, .cm-long, .cm-part").forEach(function (c) { c.classList.remove("cm-folded", "cm-long", "cm-part", "cm-all"); });
    cs.forEach(function (c) { dress(c, anew); });
    var cards = cs.map(function (c) {
      var below = !!c.closest(".cm-below"), a = below ? null : anchorOf(c.getAttribute("data-t"));
      return { top: (a || c).getBoundingClientRect().top, below: below, long: c.offsetHeight > 9 * rem };
    });
    cs.forEach(function (c, i) { c.classList.toggle("cm-long", cards[i].long); if (cards[i].long) part(c, hides(authors(c)), false); });
    cs.forEach(function (c, i) { cards[i].open = c.offsetHeight; });
    crowded(cards, 2 * rem, rem / 2, 1.25 * rem).forEach(function (f, i) {
      var c = cs[i], by = set[c.getAttribute("data-t")];
      // (cm-busy: a reply or an edit is being written, comments.js; its draft stays beside the thread)
      c.classList.toggle("cm-folded", !c.classList.contains("cm-busy") && (by ? !by.open : f));
      if (by && cards[i].long) part(c, hides(authors(c), by.kept), by.all);
    });
    if (!anew) { root.getBoundingClientRect(); root.style.removeProperty("overflow-anchor"); }
  }
  // A click on one of a card's switches.
  function toggle(b) {
    var card = b.closest(".cm-thread"), draft = card.classList.contains("cm-busy") && document.querySelector("#cm-pop textarea");
    if (draft) { draft.focus(); return; }            // what is being written there comes first
    var open = card.classList.contains("cm-folded"), was = card.getBoundingClientRect();
    choose(card, open);
    fold();
    var is = card.getBoundingClientRect(), by = 0;
    // From the bottom of a card in the text, what comes after it stays where it is, and the folded line
    // comes to the pointer. Elsewhere the page moves only if the line would be out of view.
    if (!open && card.closest(".cm-below") && !b.matches(".cm-sw")) by = is.bottom - was.bottom;
    if (!open && is.top - by < 0) by = is.top - 16;
    if (by) scrollBy({ top: by, behavior: "instant" });
    var to = card.querySelector(card.classList.contains("cm-folded") ? ":scope > .cm-fold" : ".cm-sw");
    if (to) to.focus({ preventScroll: true });
  }

  // A click on a card's row of earlier comments. What is being written stays beside its comment, or below
  // the card it answers; a comment being edited is not hidden.
  function earlier(row) {
    var card = row.closest(".cm-thread"), all = !card.classList.contains("cm-all"), pop = document.getElementById("cm-pop");
    var by = card.querySelector(":scope > .cm-c.cm-busy") || (card.classList.contains("cm-busy") ? card : null);
    if (pop && by && !all && by.classList.contains("cm-mid")) { pop.querySelector("textarea").focus(); return; }
    var foot = function () { return by ? by.getBoundingClientRect().bottom + scrollY : 0; };
    var was = foot(), s = set[card.getAttribute("data-t")];
    choose(card, true, all, s && s.kept);
    fold();
    if (pop) pop.style.top = parseFloat(pop.style.top) + foot() - was + "px";
  }

  document.addEventListener("click", function (e) {
    if (!e.target.closest) return;
    var b = e.target.closest("[data-fold]"), row = e.target.closest(".cm-more");
    if (b) { toggle(b); return; }
    if (row) { earlier(row); return; }
    if (e.detail > 1) return;                        // the second click of a double click
    if (e.target.closest("#cm-pop, #cm-pill, #cm-blk, #cm-nav, a, button, summary, input, textarea")) return;
    if (String(getSelection())) return;              // the end of a selection, which may become a comment
    var card = e.target.closest(".cm-thread");
    if (card) {                                      // a card in the margin: its highlight comes level with it
      var n = card.getAttribute("data-t");
      if (n !== null && mine(card) && !card.closest(".cm-below") && !has(pinned, n)) pin(n, true);
      return;
    }
    var t = at(e.target);
    if (t === null && document.querySelector(".cm-thread.cm-busy")) return;   // its draft stays beside its card
    if (t === pinned && t !== null) t = null;        // a second click on the same highlight lets go
    if (t !== null) {
      var folded = shown().filter(function (c) { return c.classList.contains("cm-folded") && has(t, c.getAttribute("data-t")); });
      folded.forEach(function (c) { choose(c, true); });
      if (folded.length) fold();
    }
    if (t !== pinned) pin(t);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !(e.target.closest && e.target.closest("#cm-pop"))) {
      if (listed) openList(false);                   // the list first, then the pinned thread
      else if (pinned !== null) pin(null);
    }
  });
  addEventListener("resize", function () { fold(); slide(); showNav(); });
  // A draft was begun or closed. A thread that was written in stays open afterwards, and while it is, none
  // of the comments in view gives way to new ones.
  addEventListener("mdplus:draft", function () {
    for (var t in set) set[t].kept = undefined;
    document.querySelectorAll(".cm-thread.cm-busy").forEach(function (c) {
      var s = set[c.getAttribute("data-t")];
      choose(c, true, s && s.all, c.classList.contains("cm-part") ? c.querySelectorAll(":scope > .cm-mid").length + 1 : 1);
    });
    fold(); slide();
  });
  addEventListener("mdplus:update", function () {
    cur = null; on = [];
    refollow();
    fold(true);
    listNav();
    if (pinned === null) { showNav(); return; }
    var a = anchorOf(first(pinned)), stays = a && a.textContent === key;
    pin(stays ? pinned : null);
    if (!stays && from) from.gone = true;            // resolved, most likely: the one after it has its place
  });
  // VS Code's built-in preview changes its page in place too.
  addEventListener("vscode.markdown.updateContent", function () { refollow(); fold(true); });

  // Moving between threads.
  function threads() {
    var seen = {}, ts = [];
    document.querySelectorAll("main .cm-thread[data-t]").forEach(function (c) {
      var t = c.getAttribute("data-t");
      if (!seen[t] && mine(c) && anchorOf(t)) { seen[t] = 1; ts.push(t); }
    });
    return ts;
  }
  // Which thread a step goes to, by its place in the order: `by` is 1 or -1, `i` the place it starts from
  // (-1: none, then `tops` decides, where the text of each is from the top of the window) and `gone` whether
  // the thread there is no more, so that the next one has its place. The last is followed by the first.
  function next(by, i, tops, gone) {
    var n = tops.length, at = -1;
    if (i >= 0) return (i + (gone && by > 0 ? 0 : by) + n) % n;
    tops.forEach(function (y, k) { if (by > 0 ? at < 0 && y >= 0 : y < 0) at = k; });
    return at >= 0 ? at : by > 0 ? 0 : n - 1;
  }
  // The closed proofs and callouts a thread's text is hidden in, from the inside out. Their titles show.
  function hiding(a) {
    var ds = [];
    for (var d = a.closest("details"); d; d = d.parentElement.closest("details")) {
      var s = d.querySelector(":scope > summary");
      if (!d.open && !(s && s.contains(a))) ds.push(d);
    }
    return ds;
  }
  function topOf(a) { return (a.getClientRects()[0] || a.getBoundingClientRect()).top; }
  function drafting() {              // what is being written comes first
    var draft = document.querySelector("#cm-pop textarea");
    if (draft) draft.focus();
    return !!draft;
  }
  function step(by) {
    var ts = threads();
    if (!ts.length || drafting()) return;
    // After Esc, or once the pinned thread is resolved, it goes on from there, unless the reader has moved away.
    var near = pinned === null && from && Math.abs(scrollY - from.y) < innerHeight / 2 ? from : null;
    var tops = ts.map(function (t) { var a = anchorOf(t), ds = hiding(a); return topOf(ds.length ? ds[ds.length - 1] : a); });
    go(ts[next(by, near ? near.i : ts.indexOf(first(pinned)), tops, near && near.gone)]);
  }
  function go(t) {
    var a = anchorOf(t), mark = function (c) { return c.getAttribute("data-t") === t; };
    hiding(a).forEach(function (d) { d.open = true; });
    if (shown().filter(mark).some(function (c) { return c.classList.contains("cm-folded"); })) choose(shown().filter(mark)[0], true);
    fold();
    // The text comes to the same height each time, higher where the card needs the room (one below the text
    // needs what is between them too) or the list has it.
    var card = cardOf(t), low = card ? null : shown().filter(mark)[0], top = topOf(a);
    if (listed && low && nav.querySelector(".cm-nav-list").offsetWidth > innerWidth / 2) openList(false);   // it would cover the card
    var room = card ? card.offsetHeight : low ? low.getBoundingClientRect().bottom - top : 0;
    var line = Math.max(32, Math.min(innerHeight * (listed ? 0.1 : 0.28), innerHeight - room - 72));
    pin(t, Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, scrollY + top - line)));
    var by = card || low;
    nav.querySelector("[aria-live]").textContent = "Comment " + (nth + 1) + " of " + threads().length + (by ? ". " + name(comments(by)[0] || by) + ": " + said(by) : "");
  }

  // The pill and its list.
  function arrow(by, title) {
    var b = el("button", "cm-nav-step", chevron(by < 0 ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"));
    b.type = "button"; b.title = title; b.setAttribute("data-by", by);
    return b;
  }
  function makeNav() {
    nav = el("div", ""); nav.id = "cm-nav"; nav.hidden = true;
    nav.setAttribute("role", "group"); nav.setAttribute("aria-label", "Comments");
    var pill = el("div", "cm-nav-pill"), all = el("button", "cm-nav-all"), live = el("span", "cm-nav-live");
    all.type = "button"; all.title = "All comments"; all.setAttribute("aria-expanded", "false");
    live.setAttribute("aria-live", "polite");
    pill.append(arrow(-1, "Previous comment (p)"), all, arrow(1, "Next comment (n)"));
    nav.append(pill, el("div", "cm-nav-list"), live);
    document.body.append(nav);
    nav.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b === all) openList(!listed);
      else if (b.hasAttribute("data-by")) step(+b.getAttribute("data-by"));
      else if (!drafting()) go(b.getAttribute("data-go"));
    });
    document.addEventListener("click", function (e) {
      if (listed && e.target.isConnected && !e.target.closest("#cm-nav, .cm-thread, #cm-pop")) openList(false);
    });
    document.addEventListener("keydown", function (e) {
      if ((e.key !== "n" && e.key !== "p") || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable], dialog")) return;
      step(e.key === "n" ? 1 : -1);
    });
    listNav();
    showNav();
  }
  function openList(yes) {
    var all = nav.querySelector(".cm-nav-all");
    if (!yes && nav.querySelector(".cm-nav-list").contains(document.activeElement)) all.focus({ preventScroll: true });
    listed = yes;
    nav.classList.toggle("cm-nav-open", yes);
    all.setAttribute("aria-expanded", String(yes));
    if (yes) inView();
  }
  // The list, made again with the page: a line for each thread, with the number of comments as on its card.
  function listNav() {
    if (!nav) return;
    var list = nav.querySelector(".cm-nav-list"), at = [].indexOf.call(list.children, document.activeElement);
    list.textContent = "";
    threads().forEach(function (t) {
      var c = [].find.call(document.querySelectorAll('main .cm-thread[data-t="' + t + '"]'), mine), b = el("button", "cm-nav-row"), cs = comments(c), last = cs[cs.length - 1];
      b.type = "button"; b.setAttribute("data-go", t);
      if (c.hasAttribute("data-a")) b.setAttribute("data-a", c.getAttribute("data-a"));
      brief(b, c);
      if (cs.length > 1) {
        var n = b.appendChild(el("span", "cm-n", String(cs.length)));
        if (last.hasAttribute("data-a")) n.setAttribute("data-a", last.getAttribute("data-a"));
      }
      list.append(b);
    });
    if (at >= 0 && list.children.length) list.children[Math.min(at, list.children.length - 1)].focus({ preventScroll: true });
  }
  function inView() {
    var list = nav.querySelector(".cm-nav-list"), b = list.querySelector("[aria-current]");
    if (!b) return;
    var r = b.getBoundingClientRect(), l = list.getBoundingClientRect();
    if (r.top < l.top + 6) list.scrollTop += r.top - l.top - 6;
    else if (r.bottom > l.bottom - 6) list.scrollTop += r.bottom - l.bottom + 6;
  }
  // The pill as things are: which thread is pinned, of how many, and where the cards end on the right.
  function showNav() {
    var ts = threads(), n = ts.length;
    nth = ts.indexOf(first(pinned));
    if (!nav) return;
    var all = nav.querySelector(".cm-nav-all"), card = shown().filter(function (c) { return !c.closest(".cm-below"); })[0];
    nav.hidden = n < 2;
    if (nav.hidden && listed) openList(false);
    nav.style.setProperty("--digits", String(n).length);
    all.textContent = "";
    if (nth >= 0) all.append(el("b", "", String(nth + 1)), el("i", "", "/"), String(n));
    else {
      all.append(chevron("M3.6 2.75h8.8a1.35 1.35 0 0 1 1.35 1.35v5.3a1.35 1.35 0 0 1-1.35 1.35H7.6L4.9 13.2v-2.45H3.6A1.35 1.35 0 0 1 2.25 9.4V4.1A1.35 1.35 0 0 1 3.6 2.75Z"), String(n));
    }
    all.setAttribute("aria-label", (nth >= 0 ? "Comment " + (nth + 1) + " of " + n : n + " comments") + ", list all");
    [].forEach.call(nav.querySelector(".cm-nav-list").children, function (b, i) { if (i === nth) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    if (listed) inView();
    nav.style.right = card ? Math.round(document.documentElement.clientWidth - card.offsetParent.getBoundingClientRect().left - card.offsetLeft - card.offsetWidth) + "px" : "";
  }

  fold();
  if (document.querySelector("main")) makeNav();     // (not in VS Code's built-in preview)
  addEventListener("load", function () { fold(); slide(); showNav(); });   // the page's own script may have added to the cards
  // What moves the text or resizes a card: images and fonts that arrive, a callout that opens, zoom.
  if (window.ResizeObserver) new ResizeObserver(function () { fold(); }).observe(document.getElementById("mdplus-root") || document.body);
})();
