// mdplus serve: swaps the page content in place on every save, keeping the scroll position.
(function () {
  var es, hidden = 0, retry;
  // Connecting again (the device slept, or serve was started again), the page says which version it
  // shows and gets what it missed.
  function connect(again) {
    clearTimeout(retry);
    if (es) es.close();
    es = new EventSource("/__mdplus/events?page=" + encodeURIComponent(location.pathname) + (again ? "&draw=" + window.__mdplusDraw : ""));
    es.addEventListener("update", update);
    es.addEventListener("token", function (ev) { credentials(JSON.parse(ev.data)); });
    es.onerror = function () { es.close(); clearTimeout(retry); retry = setTimeout(function () { connect(true); }, 1500); };
  }
  function credentials(msg) {
    if (!window.__mdplusEdit) return;
    if (msg.rev) window.__mdplusEdit.rev = msg.rev;
    if (msg.token) window.__mdplusEdit.token = msg.token;
  }
  function update(ev) {
    var msg = JSON.parse(ev.data);
    if (msg.styleKey !== window.__mdplusStyle) { location.reload(); return; }
    var y = scrollY;
    document.getElementById("mdplus-root").innerHTML = msg.root;
    document.title = msg.title;
    window.__mdplusDraw = msg.draw;
    credentials(msg);
    scrollTo(0, y);
    dispatchEvent(new Event("mdplus:update"));
    scrollTo({ top: y, behavior: "instant" });   // threads fold again, which on a narrow page moves the text
  }
  connect(false);
  // A connection cut while the page was in the background is not always reported.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) hidden = Date.now();
    else if (hidden && Date.now() - hidden > 5000) connect(true);
  });
  addEventListener("pageshow", function (e) { if (e.persisted) connect(true); });
})();
