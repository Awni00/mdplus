// mdplus serve: swaps the page content in place on every save, keeping the scroll position.
(function () {
  var es = new EventSource("/__mdplus/events?page=" + encodeURIComponent(location.pathname));
  es.addEventListener("update", function (ev) {
    var msg = JSON.parse(ev.data);
    if (msg.styleKey !== window.__mdplusStyle) { location.reload(); return; }
    var y = scrollY;
    document.getElementById("mdplus-root").innerHTML = msg.root;
    document.title = msg.title;
    if (window.__mdplusEdit) window.__mdplusEdit.rev = msg.rev;
    scrollTo(0, y);
    dispatchEvent(new Event("mdplus:update"));
    scrollTo({ top: y, behavior: "instant" });   // threads fold again, which on a narrow page moves the text
  });
})();
