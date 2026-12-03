// The mdplus preview panel in VS Code: what reload.js is to mdplus serve. The extension posts each
// new version of the page content, which is swapped in place; comments go to the extension as
// messages (comments.js sends through __mdplusEdit.send); the editor and the page follow each
// other's scroll position through the source lines on text blocks (data-l).
(function () {
  var vs = acquireVsCodeApi(), E = window.__mdplusEdit, waiting = {}, id = 0, mute = 0, sent = -1, tick = 0;
  var post = function (m) { vs.postMessage(m); };
  E.send = function (body, done) { waiting[++id] = done; post({ type: "edit", id: id, edit: body }); };

  // Light or dark as in VS Code, which keeps the theme kind on <body>.
  function theme() {
    var kind = document.body.dataset.vscodeThemeKind || document.body.className;
    document.documentElement.dataset.theme = /vscode-(dark|high-contrast(?!-light))/.test(kind) ? "dark" : "light";
  }
  theme();
  new MutationObserver(theme).observe(document.body, { attributes: true });

  // Source lines and page positions: each marked block gives (first line, top) and (end line,
  // bottom). Between two points the position is interpolated, which also covers the blocks
  // without a mark (code, tables, display math). Blocks out of source order (footnotes) are skipped.
  function points() {
    var out = [[0, 0]];
    document.querySelectorAll("main [data-l]").forEach(function (b) {
      var l = b.getAttribute("data-l").split(","), r = b.getBoundingClientRect();
      if (!r.height || +l[0] < out[out.length - 1][0]) return;   // hidden (a collapsed callout), or out of order
      out.push([+l[0], r.top + scrollY], [+l[1], r.bottom + scrollY]);
    });
    return out;
  }
  function convert(x, k) {          // k = 0: line to position; k = 1: position to line
    var p = points(), i = 1;
    while (i < p.length - 1 && p[i][k] <= x) i++;
    var a = p[i - 1], b = p[i] || a;
    return a[1 - k] + (b[1 - k] - a[1 - k]) * Math.max(0, Math.min(1, (x - a[k]) / (b[k] - a[k] || 1)));
  }
  function scrollToY(y) { mute = Date.now() + 200; scrollTo({ top: y, behavior: "instant" }); }

  addEventListener("message", function (ev) {
    var m = ev.data;
    if (m.type === "update") {
      var y = scrollY;
      document.getElementById("mdplus-root").innerHTML = m.root;
      E.rev = m.rev;
      scrollToY(y);
      dispatchEvent(new Event("mdplus:update"));
    } else if (m.type === "done") {
      var done = waiting[m.id];
      delete waiting[m.id];
      if (done) done(m.result);
    } else if (m.type === "scroll") {               // the editor scrolled: its first line goes to the top
      sent = m.line;
      scrollToY(convert(m.line, 0));
    } else if (m.type === "reveal") {               // the cursor moved: bring its line into view
      var at = convert(m.line, 0);
      if (at < scrollY || at > scrollY + innerHeight - 40) scrollToY(at - innerHeight / 3);
    }
  });

  // The page scrolled (not because of the editor or an update): the editor follows. The position
  // is kept as the panel's state, for when the whole page is loaded again (a new stylesheet).
  addEventListener("scroll", function () {
    if (tick) return;
    tick = setTimeout(function () {
      tick = 0;
      vs.setState({ y: scrollY });
      var line = Math.floor(convert(scrollY, 1));
      if (Date.now() < mute || line === sent) return;
      sent = line;
      post({ type: "scroll", line: line });
    }, 50);
  }, { passive: true });
  addEventListener("resize", function () { mute = Date.now() + 200; });

  // Double click: the editor shows that line (the focus stays here, so a word can still be
  // selected for a comment this way).
  addEventListener("dblclick", function (e) {
    if (e.target.closest("#cm-pop,#cm-pill,.cm-thread,.toc,a,button,summary")) return;
    var b = e.target.closest("main [data-l]"), line;
    if (b) {
      var l = b.getAttribute("data-l").split(","), r = b.getBoundingClientRect();
      line = +l[0] + Math.floor((l[1] - l[0]) * (e.clientY - r.top) / (r.height || 1));
    } else line = Math.floor(convert(e.clientY + scrollY, 1));
    post({ type: "reveal", line: line });
  });

  // VS Code handles links within the page and to the web; links to local files go to the extension.
  addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"), href = a && a.getAttribute("href");
    if (!href || /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
    e.preventDefault();
    post({ type: "open", href: href });
  });

  var state = vs.getState();
  if (state && state.y) scrollToY(state.y);
  else post({ type: "ready" });
})();
