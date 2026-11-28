// Tooltips: hovering, focusing or tapping a link with data-tip (citation or cross-reference)
// shows a copy of its target (reference entry, theorem, equation, figure, table or heading).
// Loaded only on pages with such links; in VS Code, on every preview (it then does nothing).
(function () {
  if (window.__mdplusTips) return;
  window.__mdplusTips = true;
  var tip = null, cur = null, timer = 0, touch = false;

  function linkOf(e) {
    var a = e.target.closest && e.target.closest("a[data-tip]");
    return a && !a.closest(".mdplus-tip") ? a : null;
  }
  function target(a) {
    var id = a.getAttribute("href").slice(1), t;
    try { id = decodeURIComponent(id); } catch (e) {}
    t = document.getElementById(id);
    // VS Code replaces heading ids with its own slugs; mdplus then keeps an empty anchor inside the heading.
    if (t && !t.firstChild && t.parentElement && /^H[1-6]$/.test(t.parentElement.tagName)) t = t.parentElement;
    return t;
  }
  function content(t) {
    var c;
    if (t.tagName === "LI") {
      c = document.createElement("p");
      c.innerHTML = (t.dataset.n ? '<span class="tip-n">[' + t.dataset.n + "]</span> " : "") + t.innerHTML;
    } else c = t.cloneNode(true);
    // No duplicate ids, and nothing VS Code's scroll sync would match (data-line, code-line).
    [c].concat([].slice.call(c.querySelectorAll("[id], [data-line], .code-line"))).forEach(function (e) {
      e.removeAttribute("id"); e.removeAttribute("data-line"); e.classList.remove("code-line");
    });
    return c;
  }
  // Below the link, or above when there is no room below; inside the window horizontally.
  function place(a) {
    tip.style.left = tip.style.top = "0px";
    var o = tip.getBoundingClientRect(), rs = a.getClientRects(), f = rs[0], l = rs[rs.length - 1];
    var w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth, gap = 6;
    var below = l.bottom + gap + h <= innerHeight || f.top - gap - h < 0;
    var x = Math.max(8, Math.min((below ? l : f).left, vw - w - 8)), y = below ? l.bottom + gap : f.top - gap - h;
    tip.style.left = x - o.left + "px";
    tip.style.top = y - o.top + "px";
  }
  function show(a) {
    clearTimeout(timer);
    if (cur === a) return;
    hide();
    var t = target(a);
    if (!t) return;
    tip = document.createElement("div");
    tip.id = "mdplus-tip";
    tip.className = "mdplus-tip" + (a.classList.contains("cite") ? "" : " tip-ref");
    tip.setAttribute("role", "tooltip");
    tip.appendChild(content(t));
    tip.addEventListener("mouseenter", function () { clearTimeout(timer); });
    tip.addEventListener("mouseleave", later);
    document.body.appendChild(tip);
    place(a);
    cur = a;
    a.setAttribute("aria-describedby", "mdplus-tip");
  }
  function hide() {
    clearTimeout(timer);
    if (tip) tip.remove();
    if (cur) cur.removeAttribute("aria-describedby");
    tip = cur = null;
  }
  function later() { clearTimeout(timer); timer = setTimeout(hide, 200); }

  document.addEventListener("pointerdown", function (e) { touch = e.pointerType === "touch"; }, true);
  document.addEventListener("pointerover", function (e) {
    var a = e.pointerType !== "touch" && linkOf(e);
    if (a) { clearTimeout(timer); timer = setTimeout(function () { show(a); }, 120); }
  });
  document.addEventListener("pointerout", function (e) { if (e.pointerType !== "touch" && linkOf(e)) later(); });
  // Keyboard focus only: a mouse click also focuses the link, but hover already handles the mouse.
  document.addEventListener("focusin", function (e) {
    var a = !touch && linkOf(e), kb = true;
    try { kb = a && a.matches(":focus-visible"); } catch (err) {}
    if (a && kb) show(a);
  });
  document.addEventListener("focusout", function (e) { if (linkOf(e)) later(); });
  // Touch: the first tap shows the tip, a second tap on the same link follows it.
  document.addEventListener("click", function (e) {
    if (!touch) return;
    var a = linkOf(e);
    if (a && a !== cur) { e.preventDefault(); show(a); }
    else if (!(tip && tip.contains(e.target))) hide();
  });
  document.addEventListener("keydown", function (e) { touch = false; if (e.key === "Escape") hide(); }, true);
  // Phones fire resize when the address bar slides during a scroll: hide only when the width changes.
  var width = innerWidth;
  addEventListener("resize", function () { if (innerWidth !== width) { width = innerWidth; hide(); } });
  // mdplus serve swaps the page in place; VS Code updates its preview.
  ["beforeprint", "mdplus:update", "vscode.markdown.updateContent"].forEach(function (ev) { addEventListener(ev, hide); });
})();
