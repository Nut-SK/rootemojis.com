// Small touches of life: a soft light that follows the pointer over cards, and a little depth in the hero.
(function () {
  "use strict";
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || matchMedia("(hover: none)").matches) return;
  var SEL = ".tile, .cat, .widget, .guide-card, .spot, .pack-card, .creator-card, .lb-row, .promo";
  document.addEventListener("pointermove", function (e) {
    var el = e.target.closest && e.target.closest(SEL);
    if (!el) return;
    var r = el.getBoundingClientRect();
    el.style.setProperty("--mx", (e.clientX - r.left) + "px");
    el.style.setProperty("--my", (e.clientY - r.top) + "px");
  }, { passive: true });
  var hero = document.querySelector(".hero"), st = document.getElementById("hero-stickers");
  if (hero && st) {
    hero.addEventListener("pointermove", function (e) {
      var r = hero.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      st.style.setProperty("--rx", (x * 10).toFixed(2) + "deg");
      st.style.setProperty("--ry", (-y * 8).toFixed(2) + "deg");
      st.style.setProperty("--tx", (x * -14).toFixed(1) + "px");
    }, { passive: true });
    hero.addEventListener("pointerleave", function () { st.style.removeProperty("--rx"); st.style.removeProperty("--ry"); st.style.removeProperty("--tx"); });
  }
})();

// A little dust in the light behind the hero (index.html only). Still when the visitor prefers less motion.
(function () {
  "use strict";
  var cv = document.getElementById("hero-dust");
  if (!cv) return;
  var ctx = cv.getContext("2d"), dots = [], w = 0, h = 0, still = matchMedia("(prefers-reduced-motion: reduce)").matches, raf = 0;
  function size() {
    var r = cv.parentElement.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    w = r.width; h = r.height; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    var n = Math.round(w * h / 9000);
    dots = Array.from({ length: n }, function () { return { x: Math.random() * w, y: Math.random() * h, r: 0.5 + Math.random() * 1, a: 0.15 + Math.random() * 0.5, s: 0.03 + Math.random() * 0.08, p: Math.random() * 6.28 }; });
  }
  function draw(t) {
    ctx.clearRect(0, 0, w, h);
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      if (!still) { d.y -= d.s; if (d.y < -2) { d.y = h + 2; d.x = Math.random() * w; } }
      var tw = still ? 1 : 0.65 + 0.35 * Math.sin(t / 1400 + d.p);
      ctx.globalAlpha = d.a * tw; ctx.fillStyle = "#cfefff";
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill();
    }
    if (!still) raf = requestAnimationFrame(draw);
  }
  size(); draw(0);
  window.addEventListener("resize", function () { cancelAnimationFrame(raf); size(); draw(0); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) cancelAnimationFrame(raf); else if (!still) raf = requestAnimationFrame(draw); });
})();
