// Add, reply to and resolve comments from the page (mdplus serve, and the VS Code extension).
// Each action is sent to the host, which edits the note; the page then updates like after any
// other change. The host sets window.__mdplusEdit = { token, rev, author, send? } and puts source
// lines on text blocks (data-l) and numbers on threads (data-t). Nothing here runs in a rendered
// file: the script and its styles are added by the host only.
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
    "#cm-pill{position:absolute;z-index:30;height:30px;padding:0 12px 0 9px;border-radius:999px;box-shadow:var(--cmu-shadow);animation:cm-pop .13s ease-out}",
    "#cm-pill svg{color:var(--accent);width:15px;height:15px}",
    "#cm-pill:hover{border-color:var(--accent);background:var(--bg)}",
    "#cm-blk{position:absolute;z-index:29;height:26px;padding:0 10px 0 8px;border-radius:999px;box-shadow:var(--cmu-shadow);animation:cm-pop .13s ease-out}",
    "#cm-blk svg{color:var(--accent)}",
    "#cm-blk:hover{border-color:var(--accent);background:var(--bg)}",
    ".math-display.cm-pending,.math-display.cm-pending.cm-on{background:var(--cm-hl-on,#f5d76eb8);border-radius:7px}",
    ".env-head.cm-pending{background:var(--cm-hl-on,#f5d76eb8);border-radius:2px}",
    "#cm-pop{position:absolute;z-index:31;width:min(21rem,calc(100vw - 24px));padding:10px;background:var(--bg);border:1px solid var(--rule);border-radius:10px;box-shadow:var(--cmu-shadow);font:13px/1.45 var(--font-ui);color:var(--fg);animation:cm-pop .13s ease-out}",
    "#cm-pop textarea{display:block;width:100%;min-height:3.6em;max-height:14em;field-sizing:content;font:13px/1.45 var(--font-ui);color:var(--fg);background:var(--cmu-field);border:1px solid var(--rule);border-radius:7px;padding:6px 8px;resize:none;margin:0 0 8px;transition:border-color .12s,box-shadow .12s,background .12s}",
    "#cm-pop textarea::placeholder{color:color-mix(in srgb,var(--muted) 75%,transparent)}",
    "#cm-pop textarea:focus{outline:none;background:var(--bg);border-color:var(--accent);box-shadow:0 0 0 3px var(--cmu-ring)}",
    "#cm-pop .row{display:flex;align-items:center;gap:6px}",
    "#cm-pop .hint{margin-right:auto;display:inline-flex;gap:3px;align-items:center;font-size:11px;color:var(--muted)}",
    "#cm-pop kbd{font:500 10.5px/1 var(--font-ui);color:var(--muted);background:var(--cmu-field);border:1px solid var(--rule);border-bottom-width:2px;border-radius:4px;padding:2px 4px}",
    "#cm-pop .err{margin:0 0 8px;color:var(--c-caution);font-size:12px}",
    ".cm-thread[data-t]{position:relative}",
    ".cm-acts{position:absolute;top:-13px;right:8px;display:flex;gap:1px;padding:2px;background:var(--bg);border:1px solid var(--rule);border-radius:8px;box-shadow:var(--cmu-shadow);opacity:0;transform:translateY(3px);pointer-events:none;transition:opacity .12s,transform .12s}",
    ".cm-thread:hover>.cm-acts,.cm-acts:focus-within,.cm-thread.cm-busy>.cm-acts{opacity:1;transform:none;pointer-events:auto}",
    ".cm-acts .cm-btn{height:22px;padding:0 7px 0 5px;font-size:11.5px}",
    ".cm-acts .cm-btn[data-act=resolve]:hover,.cm-acts .cm-btn.sure{color:var(--cmu-ok);background:color-mix(in srgb,var(--cmu-ok) 12%,var(--bg))}",
    "#cm-toast{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:40;max-width:min(34rem,92vw);padding:8px 13px;border-radius:10px;background:var(--fg);color:var(--bg);font:12.5px/1.45 var(--font-ui);box-shadow:var(--cmu-shadow);animation:cm-pop .16s ease-out}",
    "::highlight(mdplus-sel){background:var(--cm-hl-on,#f5d76eb8)}",
    "@keyframes cm-pop{from{opacity:0;translate:0 4px}}",
    "@media (prefers-reduced-motion:reduce){#cm-pill,#cm-blk,#cm-pop,#cm-toast{animation:none}.cm-btn,.cm-acts{transition:none}}",
    "@media print{#cm-pill,#cm-blk,#cm-pop,#cm-toast,.cm-acts{display:none!important}}",
  ].join("\n");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var svg = function (d) { return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>"; };
  var I_MSG = svg('<path d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7.5L4.5 13.5V11a2 2 0 0 1-2-2z"/><path d="M8 5v3.5M6.25 6.75h3.5"/>');
  var I_REPLY = svg('<path d="M6.5 4 3 7.5 6.5 11"/><path d="M3 7.5h6a4 4 0 0 1 4 4v.5"/>');
  var I_CHECK = svg('<path d="m3.5 8.5 3 3 6-7"/>');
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

  var toastT;
  function toast(text) {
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
  var pop = null;
  function closePop() {
    if (!pop) return;
    pop.remove(); pop = null;
    if (window.CSS && CSS.highlights) CSS.highlights.delete("mdplus-sel");
    document.querySelectorAll(".cm-busy").forEach(function (t) { t.classList.remove("cm-busy"); });
    document.querySelectorAll(".cm-pending").forEach(function (t) { t.classList.remove("cm-pending"); });
  }
  function compose(rect, reply, send) {
    closePop();
    pop = el("div", { id: "cm-pop", role: "dialog", "aria-label": reply ? "Reply" : "New comment" },
      '<textarea rows="2" placeholder="' + (reply ? "Reply…" : "Add a comment…") + '"></textarea><p class="err" hidden></p>' +
      '<div class="row"><span class="hint" title="⌘↵ or Ctrl+↵ saves, Esc cancels"><kbd>⌘</kbd><kbd>↵</kbd></span>' +
      '<button class="cm-btn ghost" data-do="cancel">Cancel</button><button class="cm-btn primary" data-do="save" disabled>' + (reply ? "Reply" : "Comment") + "</button></div>");
    document.body.appendChild(pop);
    var w = pop.offsetWidth, left = Math.max(12, Math.min(rect.left, innerWidth - w - 12));
    pop.style.left = left + scrollX + "px";
    pop.style.top = rect.bottom + scrollY + 8 + "px";
    var ta = pop.querySelector("textarea"), save = pop.querySelector("[data-do=save]"), err = pop.querySelector(".err"), rev = E.rev;
    function submit() {
      if (save.disabled) return;
      save.disabled = true;
      send(ta.value, rev, function (r) {
        if (r.ok) { closePop(); if (r.exact === false) toast("The selection spans markup, so the comment was attached to the end of its block."); return; }
        err.textContent = r.error || "The comment was not saved."; err.hidden = false; save.disabled = false;
      });
    }
    ta.addEventListener("input", function () { save.disabled = !ta.value.trim(); });
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
      if (e.key === "Escape") closePop();
    });
    save.addEventListener("click", submit);
    pop.querySelector("[data-do=cancel]").addEventListener("click", closePop);
    ta.focus({ preventScroll: true });
    pop.scrollIntoView({ block: "nearest" });
  }

  // "Comment" pill at the end of a selection.
  var pill = null, picked = null;
  function hidePill() { if (pill) { pill.remove(); pill = null; } }
  function onSelect() {
    var s = getSelection();
    if (!s.rangeCount || s.isCollapsed || (pop && pop.contains(s.anchorNode))) { hidePill(); return; }
    var range = s.getRangeAt(0), d = describe(range);
    if (!d) { hidePill(); return; }
    var rs = range.getClientRects(), r = null;
    for (var i = rs.length - 1; i >= 0 && !r; i--) if (rs[i].width > 1) r = rs[i];   // not an empty rectangle at a line start
    if (!r) { hidePill(); return; }
    picked = { d: d, range: range.cloneRange(), rect: r };
    if (!pill) {
      pill = el("button", { id: "cm-pill", class: "cm-btn", type: "button" }, I_MSG + "Comment");
      pill.addEventListener("mousedown", function (e) { e.preventDefault(); });
      pill.addEventListener("click", function () {
        var p = picked;
        hidePill();
        if (p.d.block) { var blk = blockAt(p.range.startContainer.parentElement); if (blk) blk.mark.classList.add("cm-pending"); }
        else if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set("mdplus-sel", new Highlight(p.range));
        getSelection().removeAllRanges();
        compose(p.rect, false, function (text, rev, done) { post({ op: "add", rev: rev, l: p.d.l, pieces: p.d.pieces, frac: p.d.frac, block: p.d.block, text: text }, done); });
      });
      document.body.appendChild(pill);
    }
    pill.style.left = Math.max(8, Math.min(r.right - 50, innerWidth - 120)) + scrollX + "px";
    pill.style.top = Math.max(8, r.top - 38) + scrollY + "px";
  }
  document.addEventListener("mouseup", function (e) { if (!e.target.closest || !e.target.closest("#cm-pill,#cm-pop")) setTimeout(onSelect, 0); });
  document.addEventListener("keyup", function (e) { if (e.shiftKey || e.key === "Shift") onSelect(); });
  document.addEventListener("mousedown", function (e) { if (pop && !e.target.closest("#cm-pop,.cm-acts") && !pop.querySelector("textarea").value.trim()) closePop(); });

  // "Comment" button on a whole block: at the top right of a display, or of a ::: block while its
  // head is pointed at. It starts a new thread on the block, with no selection needed.
  function blockAt(e) {
    if (!e || e.closest(".cm-thread,.toc,.mdplus-tip,#cm-pop")) return null;
    var d = e.closest("div.math-display[data-l]");
    if (d) return { box: d, mark: d, l: d.getAttribute("data-l"), block: "math" };
    var h = e.closest(".env-head"), env = h && h.closest(".env[data-lb]");
    if (env && h.parentElement.parentElement === env) return { box: env, mark: h, l: env.getAttribute("data-lb"), block: "env" };
    return null;
  }
  var bbtn = null, bfor = null, bhide;
  function hideBlockBtn() { if (bbtn) { bbtn.remove(); bbtn = null; bfor = null; } }
  document.addEventListener("mouseover", function (e) {
    if (!e.target.closest) return;
    if (e.target.closest("#cm-blk")) { clearTimeout(bhide); return; }
    var b = pop || pill ? null : blockAt(e.target);
    if (!b) { clearTimeout(bhide); bhide = setTimeout(hideBlockBtn, 400); return; }
    clearTimeout(bhide);
    if (bfor && bfor.box === b.box) return;
    hideBlockBtn();
    bfor = b;
    bbtn = el("button", { id: "cm-blk", class: "cm-btn", type: "button", title: b.block === "math" ? "Comment on this equation" : "Comment on this block" }, I_MSG + "Comment");
    bbtn.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    bbtn.addEventListener("click", function () {
      var t = bfor, r = t.box.getBoundingClientRect();
      hideBlockBtn();
      t.mark.classList.add("cm-pending");
      compose({ left: Math.max(r.left, r.right - 336), bottom: (t.block === "math" ? r : t.mark.getBoundingClientRect()).bottom }, false, function (text, rev, done) {
        post({ op: "add", rev: rev, l: t.l.split(",").map(Number), pieces: null, block: t.block, text: text }, done);
      });
    });
    document.body.appendChild(bbtn);
    var r = b.box.getBoundingClientRect();
    bbtn.style.left = Math.max(8, r.right - bbtn.offsetWidth + 6) + scrollX + "px";
    bbtn.style.top = Math.max(8, r.top - 15) + scrollY + "px";
  });
  addEventListener("mdplus:update", hideBlockBtn);

  // Reply and Resolve on a card; the buttons are added when the card is first pointed at.
  document.addEventListener("mouseover", function (e) {
    var t = e.target.closest && e.target.closest(".cm-thread[data-t]");
    if (!t || t.querySelector(":scope > .cm-acts")) return;
    t.appendChild(el("span", { class: "cm-acts" },
      '<button class="cm-btn ghost" type="button" data-act="reply">' + I_REPLY + "Reply</button>" +
      '<button class="cm-btn ghost" type="button" data-act="resolve" title="Removes the thread from the note; the highlighted text stays">' + I_CHECK + "Resolve</button>"));
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".cm-acts [data-act]");
    if (!b) return;
    var t = b.closest(".cm-thread"), n = +t.getAttribute("data-t");
    if (b.getAttribute("data-act") === "reply") {
      var r = t.getBoundingClientRect();
      compose({ left: r.left, bottom: r.bottom }, true, function (text, rev, done) { post({ op: "reply", rev: rev, thread: n, text: text }, done); });
      t.classList.add("cm-busy");
    } else if (!b.classList.contains("sure")) {       // Resolve asks once more: it deletes from the note
      b.classList.add("sure"); b.lastChild.textContent = "Delete thread?";
      setTimeout(function () { if (b.isConnected) { b.classList.remove("sure"); b.lastChild.textContent = "Resolve"; } }, 3000);
    } else {
      post({ op: "resolve", rev: E.rev, thread: n }, function (r) { if (!r.ok) toast(r.error || "The thread was not resolved."); });
    }
  });
})();
