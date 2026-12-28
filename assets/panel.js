// The mdplus preview panel in VS Code: what reload.js is to mdplus serve. The extension posts each
// new version of the page content, which is swapped in place; comments go to the extension as
// messages (comments.js sends through __mdplusEdit.send); the editor and the page follow each
// other's scroll position through the source lines on text blocks (data-l).
(function () {
  var vs = acquireVsCodeApi(), E = window.__mdplusEdit || {}, P = window.__mdplusPage, asked, waiting = {}, id = 0, mute = 0, sent = -1, tick = 0;
  var post = function (m) { m.page = P.id; m.y = scrollY; vs.postMessage(m); };
  // The "go to note" box (nav.js) gets its list from the extension.
  window.__mdplusNotes = function (done) { asked = done; post({ type: "notes" }); };
  E.send = function (body, done) { waiting[++id] = done; post({ type: "edit", id: id, edit: body }); };

  // Light or dark. The extension sets where the page starts (on <html>, and __mdplusTheme): with
  // "vscode" the page follows VS Code's theme, whose kind VS Code keeps on <body>, until the toggle
  // is clicked. The toggle (page.js) works as on the serve page; its choice goes to the extension,
  // which keeps it for when the whole page loads again.
  var follow = window.__mdplusTheme === "vscode";
  function theme() {
    if (!follow) return;
    var kind = document.body.dataset.vscodeThemeKind || document.body.className;
    document.documentElement.dataset.theme = /vscode-(dark|high-contrast(?!-light))/.test(kind) ? "dark" : "light";
  }
  theme();
  new MutationObserver(theme).observe(document.body, { attributes: true });
  document.addEventListener("click", function (e) {   // after page.js's, which sets the theme
    if (!e.target.closest(".theme-toggle")) return;
    follow = false;
    post({ type: "theme", theme: document.documentElement.dataset.theme });
  });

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

  // Zoom (VS Code zooms only the whole window): the root font size, which the sizes in rem and em
  // follow, and the page's breakpoints (@media widths), scaled by the same factor so that the layout
  // changes where it would at that browser zoom. The extension sets the root size on a full load
  // (data-zoom) and keeps the factor in a setting; the source line at the top, or under the
  // pointer for a pinch, stays where it is.
  var root = document.documentElement, zoom = +root.dataset.zoom || 1, medias = [], saving = 0;
  function collect(rules) {            // each @media rule with a length, and its text as written
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.media && r.cssRules && /\d(px|r?em)\b/.test(r.media.mediaText)) medias.push([r, r.media.mediaText]);
      if (r.cssRules) collect(r.cssRules);
    }
  }
  [].forEach.call(document.styleSheets, function (s) { try { collect(s.cssRules); } catch (e) { /* not readable */ } });
  function breakpoints() {
    medias.forEach(function (m) {
      m[0].media.mediaText = m[1].replace(/(\d*\.?\d+)(px|r?em)\b/g, function (_, n, u) { return +(n * zoom).toFixed(3) + u; });
    });
  }
  function setZoom(z, at) {            // at: the height in the pane whose line stays put (default: the top)
    z = Math.min(2, Math.max(0.5, z));
    if (Math.abs(z - zoom) < 0.0001) return;
    at = at || 0;
    var line = convert(scrollY + at, 1);
    zoom = z;
    root.style.fontSize = z === 1 ? "" : 16 * z + "px";
    breakpoints();
    scrollToY(convert(line, 0) - at);
  }
  if (zoom !== 1) breakpoints();
  // Ctrl+wheel, and a pinch on a trackpad (which arrives as one): the page zooms at once, and the
  // setting follows once the gesture stops.
  addEventListener("wheel", function (e) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-Math.max(-25, Math.min(25, e.deltaY)) / 100), e.clientY);
    clearTimeout(saving);
    saving = setTimeout(function () { setZoom(Math.round(zoom * 100) / 100, e.clientY); post({ type: "zoom", zoom: zoom }); }, 400);
  }, { passive: false });

  addEventListener("message", function (ev) {
    var m = ev.data;
    if (m.type === "update") {
      var y = scrollY;
      document.getElementById("mdplus-root").innerHTML = m.root;
      E.rev = m.rev;
      scrollToY(y);
      dispatchEvent(new Event("mdplus:update"));
      scrollToY(y);   // threads fold again, which on a narrow page moves the text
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
    } else if (m.type === "jump") {                 // a link to a label on this page
      jump(m.hash);
    } else if (m.type === "beside") {               // a folder's list: the note in the preview beside it
      beside = m.href; mark();
    } else if (m.type === "notes") {
      if (asked) asked(m.list);
      asked = null;
    } else if (m.type === "zoom") {                 // a command, or the setting (from any preview)
      setZoom(m.zoom);
    } else if (m.type === "theme") {                // a new setting: the page starts over from it
      follow = m.theme === "vscode";
      if (follow) theme(); else document.documentElement.dataset.theme = m.theme;
    }
  });

  // On a folder's page, the note that the preview beside it shows is marked in the list.
  var beside = "";
  function mark() {
    document.querySelectorAll(".note > a").forEach(function (a) {
      if (beside && a.getAttribute("href") === beside) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
  }
  addEventListener("mdplus:update", mark);
  if (document.querySelector(".n-list")) post({ type: "list" });   // the answer is a "beside" message

  // The page scrolled (not because of the editor or an update): the editor follows. The position
  // is kept as the panel's state, for when the whole page is loaded again (a new stylesheet).
  addEventListener("scroll", function () {
    if (tick) return;
    tick = setTimeout(function () {
      tick = 0;
      vs.setState({ page: P.id, y: scrollY });
      post({ type: "at" });          // for Back
      var line = Math.floor(convert(scrollY, 1));
      if (Date.now() < mute || line === sent) return;
      sent = line;
      post({ type: "scroll", line: line });
    }, 50);
  }, { passive: true });
  addEventListener("resize", function () { mute = Date.now() + 200; });

  // Double click: the editor shows that line (the focus stays here, so a word can still be
  // selected for a comment this way). With Cmd or Ctrl, also when no editor is in view: one opens.
  addEventListener("dblclick", function (e) {
    if (e.target.closest("#cm-pop,#cm-pill,.cm-thread,.toc,dialog,a,button,summary")) return;
    var b = e.target.closest("main [data-l]"), line;
    if (b) {
      var l = b.getAttribute("data-l").split(","), r = b.getBoundingClientRect();
      line = +l[0] + Math.floor((l[1] - l[0]) * (e.clientY - r.top) / (r.height || 1));
    } else line = Math.floor(convert(e.clientY + scrollY, 1));
    post({ type: "reveal", line: line, open: e.metaKey || e.ctrlKey });
  });

  // VS Code handles links within the page and to the web; links to local files go to the extension,
  // which opens a note in this panel (from a folder's list, beside it), or in a new one with Cmd or Ctrl.
  addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"), href = a && a.getAttribute("href");
    if (!href || /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
    e.preventDefault();
    post({ type: "open", href: href, side: e.metaKey || e.ctrlKey });
  });

  // Where the page starts: this same page loaded anew (a new stylesheet) where it was; a page gone
  // back to where it was left; one opened by a link at its label, or else as the editor stands.
  // Again once it has loaded, since fonts and images move the text. __mdplusCame is for nav.js.
  function jump(id) { var b = id && document.getElementById(id); if (b) { mute = Date.now() + 200; b.scrollIntoView({ behavior: "instant" }); } }
  var state = vs.getState(), again = state && state.page === P.id;
  var y = again ? state.y : P.y;
  window.__mdplusCame = again ? "reload" : P.y === undefined ? "link" : "back";
  function place() { if (y) scrollToY(y); else if (!again) jump(P.hash); }
  place();
  addEventListener("load", place);
  if (!again) vs.setState({ page: P.id, y: scrollY });
  if (!y && !P.hash && P.y === undefined) post({ type: "ready" });
})();
