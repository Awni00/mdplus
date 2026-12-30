// Add, reply to, edit, delete and resolve comments from the page (mdplus serve, and the VS Code
// extension); suggest an edit on a selection, edit, accept or reject one. Each action is sent to the host, which edits the note; the page then updates like
// after any other change. The host sets window.__mdplusEdit = { token, rev, author, send? } and
// puts source lines on text blocks (data-l), numbers on threads (data-t) and each comment's source
// on it (data-src). Nothing here runs in a rendered file: the script and its styles are added by
// the host only.
(function () {
  var E = window.__mdplusEdit;
  if (!E) return;

  var css = [
    ":root{--cmu-field:color-mix(in srgb,var(--fg) 3.5%,var(--bg));--cmu-ring:color-mix(in srgb,var(--accent) 24%,transparent);--cmu-shadow:0 2px 4px rgb(0 0 0/.08),0 8px 22px rgb(0 0 0/.14);--cmu-ok:var(--c-tip)}",
    ".cm-btn{-webkit-appearance:none;appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;height:26px;padding:0 10px;font:600 12px/1 var(--font-ui);color:var(--fg);background:var(--bg);border:1px solid var(--rule);border-radius:6px;cursor:pointer;user-select:none;-webkit-user-select:none;transition:background .12s,border-color .12s,color .12s,box-shadow .12s,transform .06s,opacity .12s}",
    ".cm-btn:hover{background:var(--cmu-field);border-color:color-mix(in srgb,var(--fg) 28%,var(--rule))}",
    ".cm-btn:active{transform:translateY(1px)}",
    ".cm-btn:focus-visible{outline:none;box-shadow:0 0 0 3px var(--cmu-ring);border-color:var(--accent)}",
    ".cm-btn.primary{color:var(--bg);background:var(--accent);border-color:var(--accent);box-shadow:0 1px 2px rgb(0 0 0/.17),inset 0 1px 0 rgb(255 255 255/.18)}",
    ".cm-btn.primary:hover{background:color-mix(in srgb,var(--accent) 88%,var(--fg));border-color:color-mix(in srgb,var(--accent) 88%,var(--fg))}",
    ".cm-btn.primary:disabled{opacity:.45;cursor:default;transform:none}",
    ".cm-btn.ghost{border-color:transparent;background:none;color:var(--muted);font-weight:500}",
    ".cm-btn.ghost:hover{background:var(--cmu-field);color:var(--fg);border-color:transparent}",
    ".cm-btn svg{width:14px;height:14px;flex:none}",
    // The selection's pill: two halves, Comment and Suggest.
    "#cm-pill{position:absolute;z-index:30;display:inline-flex;height:30px;background:var(--bg);border:1px solid var(--rule);border-radius:999px;box-shadow:var(--cmu-shadow);overflow:hidden;animation:cm-pop .13s ease-out}",
    "#cm-pill .cm-btn{height:28px;border:0;border-radius:0;padding:0 11px 0 9px;background:none}",
    "#cm-pill .cm-btn+.cm-btn{border-left:1px solid var(--rule);padding-left:10px}",
    "#cm-pill .cm-btn:hover{background:var(--cmu-field)}",
    "#cm-pill .cm-btn[aria-disabled=true]{opacity:.45;cursor:default;background:none;transform:none}",
    "#cm-pill svg{color:var(--accent);width:15px;height:15px}",
    "#cm-blk{position:absolute;z-index:29;height:26px;padding:0 10px 0 8px;border-radius:999px;box-shadow:var(--cmu-shadow);animation:cm-pop .13s ease-out}",
    "#cm-blk svg{color:var(--accent)}",
    "#cm-blk:hover{border-color:var(--accent);background:var(--bg)}",
    ".math-display.cm-pending,.math-display.cm-pending.cm-on{background:var(--cm-hl-on,#f5d76eb8);border-radius:7px}",
    ".env-head.cm-pending,.fig-label.cm-pending{background:var(--cm-hl-on,#f5d76eb8);border-radius:2px}",
    "#cm-pop{position:absolute;z-index:31;width:min(21rem,calc(100vw - 24px));padding:10px;background:var(--bg);border:1px solid var(--rule);border-radius:10px;box-shadow:var(--cmu-shadow);font:13px/1.45 var(--font-ui);color:var(--fg);animation:cm-pop .13s ease-out}",
    "#cm-pop textarea{display:block;width:100%;min-height:3.6em;max-height:14em;field-sizing:content;font:13px/1.45 var(--font-ui);color:var(--fg);background:var(--cmu-field);border:1px solid var(--rule);border-radius:7px;padding:6px 8px;resize:none;margin:0 0 8px;transition:border-color .12s,box-shadow .12s,background .12s}",
    "#cm-pop textarea::placeholder{color:color-mix(in srgb,var(--muted) 75%,transparent)}",
    "#cm-pop textarea:focus{outline:none;background:var(--bg);border-color:var(--accent);box-shadow:0 0 0 3px var(--cmu-ring)}",
    "#cm-pop .row{display:flex;align-items:center;gap:6px}",
    "#cm-pop .hint{margin-right:auto;display:inline-flex;gap:3px;align-items:center;font-size:11px;color:var(--muted)}",
    "#cm-pop kbd{font:500 10.5px/1 var(--font-ui);color:var(--muted);background:var(--cmu-field);border:1px solid var(--rule);border-bottom-width:2px;border-radius:4px;padding:2px 4px}",
    "#cm-pop .err{margin:0 0 8px;color:var(--c-caution);font-size:12px}",
    // The Suggest composer: the replacement (source) and the reason.
    "#cm-pop.sg-pop{width:min(24rem,calc(100vw - 24px))}",
    ".sg-pop .sg-lab{display:flex;align-items:baseline;gap:8px;margin:0 0 4px;font-size:11px;font-weight:600;letter-spacing:.02em;color:var(--muted)}",
    ".sg-pop .sg-hint{margin-left:auto;font-weight:400;letter-spacing:0;color:color-mix(in srgb,var(--muted) 80%,transparent)}",
    "#cm-pop .sg-src{font:12.5px/1.5 var(--font-mono);min-height:2.2em}",
    "#cm-pop .sg-src::placeholder{font-family:var(--font-ui);font-style:italic;color:var(--c-caution);opacity:.7}",
    "#cm-pop .sg-why{min-height:2.2em}",
    // A thread's Reply and Resolve: a footer, always there. The card keeps room for it in its padding,
    // so its height is right before the footer is added (a new drawing of the page lays out the cards,
    // and slides a pinned one, before this script adds the footers again).
    ".cm-thread[data-t]{position:relative;padding-bottom:calc(0.45rem + 1.875rem + 1px)}",
    ".cm-acts{position:absolute;left:0.7rem;right:0.7rem;bottom:0.45rem;display:flex;padding-top:0.25rem;border-top:1px solid color-mix(in srgb,var(--rule) 70%,transparent)}",
    // (The first and last buttons' padding hangs into the card's, so the icons line up with the text.)
    ".cm-acts .cm-btn:first-child{margin-left:-0.25rem}",
    ".cm-acts .cm-btn:last-child{margin-right:-0.25rem}",
    // A comment's Edit and Delete: icons at the right of its name row (comments.css, .cm-tools), shown
    // while it is pointed at, and always where nothing can be. They keep their room, so nothing moves.
    ".cm-cacts{display:inline-flex;gap:1px;opacity:0;transition:opacity .12s}",
    ".cm-cacts+.cm-sw{margin-left:0.25rem}",
    ".cm-c:hover .cm-cacts,.cm-cacts:focus-within,.cm-c.cm-busy .cm-cacts,.cm-cacts:has(.sure){opacity:1}",
    "@media (hover:none){.cm-cacts{opacity:.75}}",
    ".sg-thread .cm-by{letter-spacing:0}",
    // The footer's: small labelled buttons, in rem like the card, so that a row which fits fits at any zoom.
    // (A row too narrow all the same, as with a wider font, cuts its labels short rather than spill.)
    ".cm-acts .cm-btn{height:1.25rem;padding:0 0.3125rem 0 0.25rem;gap:0.1875rem;border-radius:0.3125rem;font:500 0.6875rem/1 var(--font-ui);letter-spacing:0;color:var(--muted);flex:0 1 auto;min-width:0;overflow:hidden}",
    ".cm-cacts .cm-btn{width:1.125rem;height:1.125rem;padding:0;border-radius:0.3125rem;font:500 0.6875rem/1 var(--font-ui);letter-spacing:0;color:var(--muted);flex:none}",
    ".cm-cacts .cm-btn:hover{background:color-mix(in srgb,var(--fg) 9%,transparent)}",
    ".cm-cacts .cm-btn>span{display:none}",
    // (Asked to confirm, Delete says what it does, in the place of both.)
    ".cm-cacts .cm-btn.sure{width:auto;padding:0 0.3125rem}.cm-cacts .cm-btn.sure>span{display:inline}.cm-cacts .cm-btn.sure>svg,.cm-cacts:has(.sure)>[data-act=edit]{display:none}",
    // A long thread's Fold, at the end of the footer. On a suggestion's card in the margin, where the
    // labels of all four do not fit, Reply and Fold are icons. (It makes room for Resolve's question.)
    ".cm-acts .cm-foot-fold{display:none;margin-left:auto}.cm-long>.cm-acts:not(:has(.sure)) .cm-foot-fold{display:inline-flex}",
    ".sg-thread.cm-long:not(.cm-below>*)>.cm-acts :is(.cm-foot-fold,[data-act=reply]){padding:0 0.25rem}.sg-thread.cm-long:not(.cm-below>*)>.cm-acts :is(.cm-foot-fold,[data-act=reply])>span{display:none}",
    ".cm-thread>.cm-end{display:none!important}",
    ".cm-acts .cm-btn svg,.cm-cacts .cm-btn svg{width:0.75rem;height:0.75rem}",
    ".cm-acts .cm-btn[data-act=resolve]:hover,.cm-acts .cm-btn.sure{color:var(--cmu-ok);background:color-mix(in srgb,var(--cmu-ok) 12%,var(--bg))}",
    // A suggestion's footer: Accept (the one button in the text colour), Reject, Reply.
    ".cm-acts .cm-btn[data-act=accept]{color:var(--fg);font-weight:600}",
    ".cm-acts .cm-btn[data-act=accept]:hover{color:var(--cmu-ok);background:color-mix(in srgb,var(--cmu-ok) 12%,var(--bg))}",
    ".cm-acts .cm-btn[data-act=reject]:hover{color:var(--c-caution);background:color-mix(in srgb,var(--c-caution) 12%,var(--bg))}",
    ".cm-cacts .cm-btn[data-act=delete]:hover,.cm-cacts .cm-btn.sure{color:var(--c-caution);background:color-mix(in srgb,var(--c-caution) 12%,var(--bg))}",
    "#cm-toast{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:40;max-width:min(34rem,92vw);padding:8px 13px;border-radius:10px;background:var(--fg);color:var(--bg);font:12.5px/1.45 var(--font-ui);box-shadow:var(--cmu-shadow);animation:cm-pop .16s ease-out}",
    // A finger's targets. Text fields of 16px and more are not zoomed into by phones and tablets.
    "@media (pointer:coarse){#cm-pill{height:42px}#cm-pill .cm-btn{height:40px;padding:0 16px 0 13px;font-size:14px}#cm-blk{height:36px;padding:0 14px 0 11px;font-size:14px}#cm-pop textarea,#cm-pop .sg-src{font-size:16px}#cm-pop .row .cm-btn{height:36px;padding:0 14px;font-size:14px}#cm-pop .hint{visibility:hidden}}",
    "::highlight(mdplus-sel){background:var(--cm-hl-on,#f5d76eb8)}",
    "@keyframes cm-pop{from{opacity:0;translate:0 4px}}",
    "@media (prefers-reduced-motion:reduce){#cm-pill,#cm-blk,#cm-pop,#cm-toast{animation:none}.cm-btn,.cm-acts,.cm-cacts{transition:none}}",
    "@media print{#cm-pill,#cm-blk,#cm-pop,#cm-toast,.cm-acts,.cm-cacts{display:none!important}.cm-thread[data-t]{padding-bottom:0.55rem}}",
  ].join("\n");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var svg = function (d) { return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>"; };
  var I_MSG = svg('<path d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7.5L4.5 13.5V11a2 2 0 0 1-2-2z"/><path d="M8 5v3.5M6.25 6.75h3.5"/>');
  var I_REPLY = svg('<path d="M6.5 4 3 7.5 6.5 11"/><path d="M3 7.5h6a4 4 0 0 1 4 4v.5"/>');
  var I_CHECK = svg('<path d="m3.5 8.5 3 3 6-7"/>');
  var I_UP = svg('<path d="m4 10 4-4 4 4"/>');
  var I_X = svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>');
  var I_EDIT = svg('<path d="M10.5 3.5l2 2L6 12l-2.75.75L4 10z"/><path d="M9.25 4.75l2 2"/>');
  var I_SUG = svg('<path d="M10.5 3.5l2 2L6 12l-2.75.75L4 10z"/><path d="M9.25 4.75l2 2"/><path d="M9 13.5h4.5"/>');
  var I_TRASH = svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>');
  var el = function (tag, attrs, html) { var e = document.createElement(tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; };

  // E.send(body, done) replaces the request where the page has another way to reach its host
  // (the VS Code extension); done gets { ok, exact } or { error }.
  function post(body, done) {
    if (E.send) return E.send(body, done);
    body.page = location.pathname;
    fetch("/__mdplus/comment", { method: "POST", headers: { "content-type": "application/json", "x-mdplus-token": E.token }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { error: "The server answered " + r.status + "." }; }); })
      .then(done, function () { done({ error: "Cannot reach mdplus serve. Is it still running?" }); });
  }

  // The host's messages ("the text is unchanged") as sentences.
  var sentence = function (t) { t = String(t || ""); return t && t[0].toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : "."); };
  var toastT;
  function toast(text) {
    text = sentence(text);
    var t = document.getElementById("cm-toast") || document.body.appendChild(el("div", { id: "cm-toast", role: "status" }));
    t.textContent = text;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.remove(); }, 5000);
  }

  // The selection as the server needs it: the source lines of its block, and the selected
  // content in pieces (text as shown, math by its TeX, anything else as a gap).
  var BLOCK = "p,h1,h2,h3,h4,h5,h6,li,td,th,pre,figcaption,.math-display,.cm-below";
  var ATOM = ".katex,.katex-error,a.ref,a.cite,.footnote-ref,.env-head,.sec-num";
  function blockOf(node) {
    var e = node.nodeType === 1 ? node : node.parentElement, b = e && e.closest(BLOCK);
    return b && b.hasAttribute("data-l") && !e.closest(".cm-thread,.toc,.title-block,#cm-pop") ? b : null;
  }
  function describe(range) {
    var b = blockOf(range.startContainer);
    if (!b || !range.toString().trim()) return null;
    var out = { l: b.getAttribute("data-l").split(",").map(Number), pieces: null, frac: 0 };
    // Part of a formula cannot be wrapped without breaking its TeX: the comment is on the display.
    if (b.matches("div.math-display")) { out.block = "math"; return out; }
    if (blockOf(range.endContainer) !== b) {          // e.g. a triple click ends at the start of the next block
      var rest = range.cloneRange();
      rest.setStartAfter(b);
      if (rest.toString().trim()) return out;         // really spans blocks: a point comment on the first
    }
    var w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), n, pieces = [], total = 0, before = 0, started = false, last = null;
    while ((n = w.nextNode())) {
      var p = n.parentElement, len = n.data.length;
      if (p.closest(".cm-thread")) continue;
      if (p.className === "nb") p = p.parentElement;   // punctuation kept with its formula: text of the paragraph
      total += len;
      if (!range.intersectsNode(n)) { if (!started) before += len; continue; }
      var atom = p.closest(ATOM);
      if (atom && b.contains(atom)) {
        started = true;
        if (atom !== last) { var tex = atom.querySelector("annotation"); pieces.push(tex ? { m: tex.textContent } : { any: 1 }); last = atom; }
        continue;
      }
      var s = n === range.startContainer ? range.startOffset : 0, e = n === range.endContainer ? range.endOffset : len;
      if (!started) before += s;
      started = true;
      var t = n.data.slice(s, e);
      if (!t) continue;
      if (last === p && pieces.length && pieces[pieces.length - 1].t != null) pieces[pieces.length - 1].t += t;
      else pieces.push({ t: t });
      last = p;
    }
    while (pieces.length && pieces[0].t != null && !pieces[0].t.trim()) pieces.shift();
    while (pieces.length && pieces[pieces.length - 1].t != null && !pieces[pieces.length - 1].t.trim()) pieces.pop();
    if (pieces.length && pieces[0].t != null) pieces[0].t = pieces[0].t.replace(/^\s+/, "");
    if (pieces.length && pieces[pieces.length - 1].t != null) pieces[pieces.length - 1].t = pieces[pieces.length - 1].t.replace(/\s+$/, "");
    out.pieces = pieces.length ? pieces : null;
    out.frac = total ? before / total : 0;
    return out;
  }

  // One composer, floating under what it comments on, so a page update does not take it away.
  // rect() is where; o.busy, the thread and comment it is on, which stay open and lit for it.
  // o = { aria, placeholder, label, value, target }; send(text, done) posts the edit. With
  // o.suggest = { old, ins } it is the Suggest composer: the replacement (o.value, in source) and
  // a reason (o.why); send(text, why, done). It can be sent once the
  // replacement differs from the old text (a reason alone is no suggestion). The target
  // ({ find() }) finds what the composer is for again when the page is drawn anew while it is open
  // (the note changed: an agent replied, the editor was typed in), so the text can still be saved.
  var pop = null, popOf = null;
  // Ends the draft, if there is one, and marks what the next is on. comments-hover.js then folds a
  // thread that only the old draft kept open.
  function nextPop(busy) {
    if (pop) {
      pop.remove(); pop = popOf = null;
      if (window.CSS && CSS.highlights) CSS.highlights.delete("mdplus-sel");
      document.querySelectorAll(".cm-busy").forEach(function (t) { t.classList.remove("cm-busy"); });
      document.querySelectorAll(".cm-pending").forEach(function (t) { t.classList.remove("cm-pending"); });
    }
    busy.forEach(function (t) { t.classList.add("cm-busy"); });
    dispatchEvent(new Event("mdplus:draft"));
  }
  function closePop() { if (pop) nextPop([]); }
  function compose(rect, o, send) {
    nextPop(o.busy || []);
    var sg = o.suggest;
    pop = el("div", { id: "cm-pop", class: sg ? "sg-pop" : "", role: "dialog", "aria-label": o.aria },
      (sg ? '<div class="sg-lab">Replace with<span class="sg-hint"></span></div><textarea class="sg-src" rows="1" placeholder="(delete)" spellcheck="false"></textarea>' +
        '<textarea class="sg-why" rows="1" placeholder="Why? (optional)"></textarea>'
        : '<textarea rows="2"></textarea>') + '<p class="err" hidden></p>' +
      '<div class="row"><span class="hint" title="⌘↵ or Ctrl+↵ saves, Esc cancels"><kbd>⌘</kbd><kbd>↵</kbd></span>' +
      '<button class="cm-btn ghost" data-do="cancel">Cancel</button><button class="cm-btn primary" data-do="save" disabled></button></div>');
    document.body.appendChild(pop);
    var place = function () {   // now that the threads have folded, which on a narrow page moves the text
      var r = rect();
      if (!r.width && !r.height) return;   // the page was drawn anew since: it stays where it is
      pop.style.left = Math.max(12, Math.min(r.left, innerWidth - pop.offsetWidth - 12)) + scrollX + "px";
      pop.style.top = r.bottom + scrollY + 8 + "px";
    };
    place();
    var ta = pop.querySelector("textarea"), why = sg && pop.querySelector(".sg-why"), save = pop.querySelector("[data-do=save]"), err = pop.querySelector(".err");
    var init = (o.value || "").trim(), initWhy = (o.why || "").trim(), sending = false, moved = false, lost = false;
    if (!sg) ta.placeholder = o.placeholder;
    ta.value = o.value || ""; if (why) why.value = o.why || ""; save.textContent = o.label;
    var say = function (text) { err.textContent = sentence(text); err.hidden = !text; };
    var pristine = function () { return ta.value.trim() === init && (!why || why.value.trim() === initWhy); };
    var ready = function () {
      if (!sg) { save.disabled = sending || !ta.value.trim() || ta.value.trim() === init; return; }
      var v = ta.value.trim();
      save.disabled = sending || v === sg.old.trim() || pristine() || (sg.ins && !v);
      if (o.label === "Suggest") save.textContent = v ? "Suggest" : "Suggest deletion";
      pop.querySelector(".sg-hint").textContent = v ? "Markdown and $…$ math" : sg.ins ? "an insertion needs text" : "empty: delete the text";
    };
    function submit() {
      if (save.disabled) return;
      if (lost) return say(LOST);
      sending = true; moved = false; ready();
      var then = function (r) {
        sending = false;
        if (r.ok) { closePop(); if (r.exact === false) toast("The selection spans markup, so the comment was attached to the end of its block."); return; }
        say(r.error || (sg ? "The suggestion was not saved." : "The comment was not saved.")); ready();
        if (moved) refind();      // the page was drawn anew meanwhile
      };
      if (sg) send(ta.value, why.value, then); else send(ta.value, then);
    }
    function refind() { lost = !!o.target && !o.target.find(); say(lost ? LOST : ""); }
    popOf = { pristine: pristine, place: place, update: function () { if (sending) moved = true; else refind(); } };
    [ta, why].forEach(function (f) {
      if (!f) return;
      f.addEventListener("input", ready);
      f.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
        if (e.key === "Escape") closePop();
      });
    });
    ready();
    save.addEventListener("click", submit);
    pop.querySelector("[data-do=cancel]").addEventListener("click", closePop);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(ta.value.length, ta.value.length);
    pop.scrollIntoView({ block: "nearest" });
  }
  // The text moved (the window's size, the contents kept or folded): the composer goes with it.
  addEventListener("resize", function () { if (popOf) popOf.place(); });
  // The on-screen keyboard covers the page's lower part: the composer is brought above it.
  if (window.visualViewport) visualViewport.addEventListener("resize", function () {
    if (!pop || by === "mouse") return;
    var over = pop.getBoundingClientRect().bottom + 8 - (visualViewport.offsetTop + visualViewport.height);
    if (over > 0) scrollBy({ top: over, behavior: "instant" });
  });
  var LOST = "That passage changed in the note and cannot be found. Your text is still here to copy.";
  addEventListener("mdplus:update", function () {
    if (!popOf) return;
    if (window.CSS && CSS.highlights) CSS.highlights.delete("mdplus-sel");   // its range left with the old page
    popOf.update();
  });

  // Targets that survive a new drawing of the page. A thread is known by its comments (author and
  // source): the one whose comments begin with those, nearest its old number (replies may have
  // been added meanwhile). A block is known by its text without threads, nearest its old lines.
  // The author: the name row's leading text (a suggestion's row goes on with its verb; an unsigned
  // suggestion's row has only the verb).
  var nameOf = function (c) { var b = c.querySelector(":scope > .cm-by"), n = b && [].find.call(b.childNodes, function (x) { return x.nodeType === 3; }); return n ? n.textContent.trim() : ""; };
  var commentsOf = function (t) { return [].slice.call(t.querySelectorAll(":scope > .cm-c")); };
  // A suggestion without comments is known by its text.
  var keysOf = function (t) {
    var cs = commentsOf(t), m = !cs.length && document.querySelector('main mark.cm[data-t="' + t.getAttribute("data-t") + '"]');
    return m ? ["\n" + m.textContent] : cs.map(function (c) { return nameOf(c) + "\n" + c.getAttribute("data-src"); });
  };
  function threadTarget(t) {
    var keys = keysOf(t), me = { n: +t.getAttribute("data-t") };
    me.find = function () {
      var best = -1;
      document.querySelectorAll(".cm-thread[data-t]").forEach(function (x) {
        var k = keysOf(x), m = +x.getAttribute("data-t");
        if (keys.every(function (s, i) { return k[i] === s; }) && (best < 0 || Math.abs(m - me.n) < Math.abs(best - me.n))) best = m;
      });
      if (best < 0) return false;
      me.n = best; return true;
    };
    return me;
  }
  function plain(b) {
    var c = b.cloneNode(true);
    c.querySelectorAll(".cm-thread,.cm-below,.cm-anchor").forEach(function (x) { x.remove(); });
    return c.textContent.replace(/\s+/g, " ").trim();
  }
  function blockTarget(b) {
    var attr = b.hasAttribute("data-lb") ? "data-lb" : "data-l", text = plain(b), me = { l: b.getAttribute(attr).split(",").map(Number) };
    me.find = function () {
      var best = null;
      document.querySelectorAll("[" + attr + "]").forEach(function (x) {
        if (x.closest(".toc,.mdplus-tip,.title-block") || plain(x) !== text) return;
        var l = x.getAttribute(attr).split(",").map(Number);
        if (!best || Math.abs(l[0] - me.l[0]) < Math.abs(best[0] - me.l[0])) best = l;
      });
      if (!best) return false;
      me.l = best; return true;
    };
    return me;
  }

  // The pill at the end of a selection: Comment, and Suggest (an edit of the selected text, within
  // one paragraph and not in a display).
  var pill = null, picked = null;
  // The selection's last line box (not an empty one at a line start), in the viewport as it is now.
  function lastRect(range) {
    var rs = range.getClientRects();
    for (var i = rs.length - 1; i >= 0; i--) if (rs[i].width > 1) return rs[i];
    return null;
  }
  function hidePill() { if (pill) { pill.remove(); pill = null; } }
  function onSelect() {
    var s = getSelection(), touch = by !== "mouse";
    if (!s.rangeCount || s.isCollapsed || (pop && pop.contains(s.anchorNode))) { hidePill(); return; }
    var range = s.getRangeAt(0), d = describe(range);
    if (!d) { hidePill(); return; }
    var r = lastRect(range);
    if (!r) { hidePill(); return; }
    picked = { d: d, range: range.cloneRange() };
    if (!pill) {
      pill = el("div", { id: "cm-pill" }, '<button class="cm-btn" type="button" data-do="comment">' + I_MSG + 'Comment</button><button class="cm-btn" type="button" data-do="suggest">' + I_SUG + "Suggest</button>");
      pill.addEventListener("mousedown", function (e) { e.preventDefault(); });
      pill.addEventListener("click", function (e) {
        var b = e.target.closest("[data-do]");
        if (!b || b.getAttribute("aria-disabled") === "true") return;
        var p = picked;
        hidePill();
        if (p.d.block) { var blk = blockAt(p.range.startContainer.parentElement); if (blk) blk.mark.classList.add("cm-pending"); }
        else if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set("mdplus-sel", new Highlight(p.range));
        getSelection().removeAllRanges();
        var at = blockTarget(blockOf(p.range.startContainer));
        if (b.getAttribute("data-do") === "suggest") return suggestOn(p, at);
        compose(function () { return lastRect(p.range) || p.range.getBoundingClientRect(); }, NEW(at), function (text, done) { post({ op: "add", rev: E.rev, l: at.l, pieces: p.d.pieces, frac: p.d.frac, block: p.d.block, text: text }, done); });
      });
      document.body.appendChild(pill);
    }
    var no = d.block ? "A display takes comments, not suggestions" : !d.pieces ? "A suggestion stays within one paragraph" : "", sb = pill.querySelector("[data-do=suggest]");
    sb.setAttribute("aria-disabled", no ? "true" : "false");
    sb.title = no || "Suggest a change to the selected text";
    pill.style.left = Math.max(8, Math.min(r.right - pill.offsetWidth / 2, innerWidth - pill.offsetWidth - 8)) + scrollX + "px";
    // Selected by touch, it goes below, as the system's own menu is above; clear of the handle.
    pill.style.top = (touch ? Math.min(r.bottom + 22, innerHeight - pill.offsetHeight - 8) : Math.max(8, r.top - 38)) + scrollY + "px";
  }
  // What pointed last. A selection made or changed by touch or pen ends without a mouseup, so there
  // it is read once it has rested; not while the pill is being pressed, which may clear it.
  var by = "mouse", pressed = 0, restT;
  document.addEventListener("pointerdown", function (e) {
    by = e.pointerType || "mouse";
    if (by === "mouse") clearTimeout(restT);
    if (e.target.closest && e.target.closest("#cm-pill")) pressed = Date.now();
  }, true);
  document.addEventListener("selectionchange", function () {
    if (by === "mouse") return;
    clearTimeout(restT);
    restT = setTimeout(function () { if (Date.now() - pressed > 700) onSelect(); }, 350);
  });
  document.addEventListener("mouseup", function (e) { if (!e.target.closest || !e.target.closest("#cm-pill,#cm-pop")) setTimeout(onSelect, 0); });
  document.addEventListener("keyup", function (e) { if (e.shiftKey || e.key === "Shift") onSelect(); });
  document.addEventListener("mousedown", function (e) { if (pop && (e.target.closest("[data-fold]") || !e.target.closest("#cm-pop,.cm-acts,.cm-cacts")) && popOf.pristine()) closePop(); });
  var NEW = function (target) { return { aria: "New comment", placeholder: "Add a comment…", label: "Comment", target: target }; };
  // Suggest: the selection's source first (one request, nothing written), then the composer.
  function suggestOn(p, at) {
    post({ op: "source", rev: E.rev, l: at.l, pieces: p.d.pieces, frac: p.d.frac }, function (r) {
      if (!r.ok) { if (window.CSS && CSS.highlights) CSS.highlights.delete("mdplus-sel"); toast(r.error || "The selection cannot be found in the note."); return; }
      compose(function () { return lastRect(p.range) || p.range.getBoundingClientRect(); }, { aria: "Suggest a change", label: "Suggest", value: r.text, suggest: { old: r.text }, target: at }, function (text, why, done) {
        post({ op: "suggest", rev: E.rev, l: at.l, pieces: p.d.pieces, frac: p.d.frac, old: r.text, text: text, why: why }, done);
      });
    });
  }

  // "Comment" button on a whole block: at the top right of a display or a figure, or of a ::: block
  // or a table while its head or caption is pointed at. It starts a new thread on the block, with no selection needed.
  function blockAt(e) {
    if (!e || e.closest(".cm-thread,.toc,.mdplus-tip,#cm-pop")) return null;
    var d = e.closest("div.math-display[data-l]");
    if (d) return { box: d, mark: d, l: d.getAttribute("data-l"), block: "math" };
    var h = e.closest(".env-head"), env = h && h.closest(".env[data-lb]");
    if (env && h.parentElement.parentElement === env) return { box: env, mark: h, l: env.getAttribute("data-lb"), block: "env" };
    // A figure anywhere on it (an image is nothing to select); a table on its caption (its cells are).
    var f = e.closest("figure.figure[data-lb]") || ((e.closest("figure.table[data-lb] > figcaption") || {}).parentElement);
    if (f) return { box: f, mark: f.querySelector(":scope > figcaption > .fig-label") || f, l: f.getAttribute("data-lb"), block: f.classList.contains("table") ? "tab" : "fig" };
    return null;
  }
  var bbtn = null, bfor = null, bhide;
  function hideBlockBtn() { if (bbtn) { bbtn.remove(); bbtn = null; bfor = null; } }
  function pointAt(target) {
    if (!target.closest) return;
    if (target.closest("#cm-blk")) { clearTimeout(bhide); return; }
    var b = pop || pill ? null : blockAt(target);
    if (!b) { clearTimeout(bhide); bhide = setTimeout(hideBlockBtn, 400); return; }
    clearTimeout(bhide);
    if (bfor && bfor.box === b.box) return;
    hideBlockBtn();
    bfor = b;
    bbtn = el("button", { id: "cm-blk", class: "cm-btn", type: "button", title: "Comment on this " + ({ math: "equation", fig: "figure", tab: "table" }[b.block] || "block") }, I_MSG + "Comment");
    bbtn.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    bbtn.addEventListener("click", function () {
      var t = bfor, at = blockTarget(t.box);
      hideBlockBtn();
      t.mark.classList.add("cm-pending");
      compose(function () {
        var r = t.box.getBoundingClientRect();
        return { width: r.width, left: Math.max(r.left, r.right - 336), bottom: (t.block === "math" ? r : t.mark.getBoundingClientRect()).bottom };
      }, NEW(at), function (text, done) {
        post({ op: "add", rev: E.rev, l: at.l, pieces: null, block: t.block, text: text }, done);
      });
    });
    document.body.appendChild(bbtn);
    var r = b.box.getBoundingClientRect();
    bbtn.style.left = Math.max(8, r.right - bbtn.offsetWidth + 6) + scrollX + "px";
    bbtn.style.top = Math.max(8, r.top - 15) + scrollY + "px";
  }
  document.addEventListener("mouseover", function (e) { if (by === "mouse") pointAt(e.target); });
  // Touch points at nothing: a tap on the block shows the button, and one elsewhere hides it. A
  // scroll ends in pointercancel. The wait lets the tap's own click pass before the button is there.
  var tap = null;
  document.addEventListener("pointerdown", function (e) { tap = e.pointerType !== "mouse" && e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; }, true);
  document.addEventListener("pointercancel", function () { tap = null; }, true);
  document.addEventListener("pointerup", function (e) {
    var t = tap, on = e.target;
    tap = null;
    if (!t || Date.now() - t.t > 500 || Math.abs(e.clientX - t.x) + Math.abs(e.clientY - t.y) > 12) return;
    if (on.closest && on.closest("a,button,#cm-pop")) return;
    setTimeout(function () { if (getSelection().isCollapsed) pointAt(on); }, 80);
  }, true);
  addEventListener("mdplus:update", hideBlockBtn);

  // Reply and Resolve in each card's footer (Accept, Reject and Reply on a suggestion's), Edit and
  // Delete on each comment (shown while it is pointed at), added to every card now and after each new
  // drawing of the page. Edit is offered on your own comments and unsigned ones. On a suggestion's
  // first comment, Delete clears its text and keeps the name (who suggested it), so it is offered
  // only while there is text.
  var me = String(E.author || "").replace(/[^\w.-]/g, "") || "me";
  function buttons() {
    [].forEach.call(document.querySelectorAll("main .cm-thread[data-t]"), function (t) {
      if (t.querySelector(":scope > .cm-acts")) return;
      var sg = t.classList.contains("sg-thread"), cs = commentsOf(t);
      cs.forEach(function (c) {
        var by = nameOf(c), mine = !by || by === me;
        var html = (mine ? '<button class="cm-btn ghost" type="button" data-act="edit" title="Edit this ' + (sg && c === cs[0] ? "suggestion" : "comment") + '">' + I_EDIT + "<span>Edit</span></button>" : "") +
          (sg && c === cs[0] && !c.getAttribute("data-src") ? "" : '<button class="cm-btn ghost" type="button" data-act="delete" title="Delete this comment' + (sg && c === cs[0] ? " (the suggestion stays)" : "") + '">' + I_TRASH + '<span class="cm-sure">Delete</span></button>');
        if (!html) return;
        var acts = el("span", { class: "cm-cacts" }, html);
        var row = c.querySelector(":scope > .cm-by") || c, tools = row.querySelector(":scope > .cm-tools");   // (the first comment's has the fold switch)
        if (!tools) { tools = el("span", { class: "cm-tools" }); row.insertBefore(tools, row.firstChild); }
        tools.insertBefore(acts, tools.firstChild);
      });
      t.appendChild(el("span", { class: "cm-acts" }, (sg
        ? '<button class="cm-btn ghost" type="button" data-act="accept" title="Puts the suggested text in the note and removes the thread">' + I_CHECK + "Accept</button>" +
          '<button class="cm-btn ghost" type="button" data-act="reject" title="Keeps the text as written and removes the thread">' + I_X + "Reject</button>" +
          '<button class="cm-btn ghost" type="button" data-act="reply" title="Reply">' + I_REPLY + "<span>Reply</span></button>"
        : '<button class="cm-btn ghost" type="button" data-act="reply">' + I_REPLY + "Reply</button>" +
          '<button class="cm-btn ghost" type="button" data-act="resolve" title="Removes the thread from the note; the highlighted text stays">' + I_CHECK + '<span class="cm-sure">Resolve</span></button>') +
        '<button class="cm-btn ghost cm-foot-fold" type="button" data-fold title="Fold thread" aria-expanded="true">' + I_UP + "<span>Fold</span></button>"));
    });
  }
  buttons();
  addEventListener("mdplus:update", buttons);
  // A second click confirms what deletes from the note; the button says so for 3 seconds.
  function sure(b, text) {
    if (b.classList.contains("sure")) return true;
    var label = b.querySelector(".cm-sure") || b.appendChild(el("span", { class: "cm-sure" })), was = label.textContent;
    b.classList.add("sure"); label.textContent = text;
    setTimeout(function () { if (b.isConnected) { b.classList.remove("sure"); label.textContent = was; } }, 3000);
    return false;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".cm-acts [data-act], .cm-cacts [data-act]");
    if (!b) return;
    var t = b.closest(".cm-thread"), n = +t.getAttribute("data-t"), act = b.getAttribute("data-act");
    var c = b.closest(".cm-c"), k = c ? commentsOf(t).indexOf(c) : -1;
    var under = function () { return (act === "reply" ? t : c).getBoundingClientRect(); };
    if (act === "reply") {
      var at = threadTarget(t);
      compose(under, { aria: "Reply", placeholder: "Reply…", label: "Reply", target: at, busy: [t] }, function (text, done) {
        post({ op: "reply", rev: E.rev, thread: at.n, text: text }, done);
      });
    } else if (act === "edit" && k === 0 && t.hasAttribute("data-new")) {   // your suggestion: its new text and reason
      var it = threadTarget(t), old = t.getAttribute("data-old");
      compose(under, { aria: "Edit suggestion", busy: [t, c], label: "Save", value: t.getAttribute("data-new"), why: c.getAttribute("data-src") || "", suggest: { old: old, ins: !old }, target: it }, function (text, why, done) {
        post({ op: "revise", rev: E.rev, thread: it.n, text: text, why: why }, done);
      });
    } else if (act === "edit") {
      var on = threadTarget(t);
      compose(under, { aria: "Edit comment", busy: [t, c], placeholder: "Comment…", label: "Save", value: c.getAttribute("data-src") || "", target: on }, function (text, done) {
        post({ op: "edit", rev: E.rev, thread: on.n, comment: k, text: text }, done);
      });
    } else if (act === "accept" || act === "reject") {   // one click: the change shows in the text at once
      if (b.disabled) return;
      b.disabled = true;   // (a second click would find the note already changed)
      post({ op: act, rev: E.rev, thread: n }, function (r) { if (!r.ok) { b.disabled = false; toast(r.error || "The suggestion was not " + act + "ed."); } });
    } else if (act === "delete") {
      if (sure(b, commentsOf(t).length > 1 || t.classList.contains("sg-thread") ? "Delete?" : "Delete thread?"))
        post({ op: "delete", rev: E.rev, thread: n, comment: k }, function (r) { if (!r.ok) toast(r.error || "The comment was not deleted."); });
    } else if (sure(b, "Delete thread?")) {       // Resolve asks once more: it deletes from the note
      post({ op: "resolve", rev: E.rev, thread: n }, function (r) { if (!r.ok) toast(r.error || "The thread was not resolved."); });
    }
  });
})();
