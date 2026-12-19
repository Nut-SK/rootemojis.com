// Christmas: snowfall on a canvas behind the page. Starts and stops with the class "xmas" on <html>.
// Quiet on purpose: fine, slow flakes in two depths, paused in hidden tabs, off for "reduced motion".
(function () {
  "use strict";
  const root = document.documentElement;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let canvas = null, ctx = null, flakes = [], raf = 0, w = 0, h = 0, last = 0;

  function size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // Two layers of depth: a few larger, blurred flakes close to the glass and many fine ones far away. Slow, almost still.
  function make(top) {
    const near = Math.random() < 0.18;
    return near
      ? { x: Math.random() * w, y: top ? -20 : Math.random() * h, r: 2.6 + Math.random() * 2.2, v: 20 + Math.random() * 16, drift: (Math.random() - 0.5) * 8, ph: Math.random() * 6.28, a: 0.16 + Math.random() * 0.12, blur: true }
      : { x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 0.7 + Math.random() * 1.1, v: 9 + Math.random() * 17, drift: (Math.random() - 0.5) * 6, ph: Math.random() * 6.28, a: 0.3 + Math.random() * 0.4, blur: false };
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    ctx.clearRect(0, 0, w, h);
    const dark = root.dataset.theme === "dark";
    for (const f of flakes) {
      f.y += f.v * dt; f.x += (f.drift + Math.sin(t / 2200 + f.ph) * 7) * dt;
      if (f.y > h + 24) Object.assign(f, make(true));
      if (f.x < -24) f.x = w + 24; else if (f.x > w + 24) f.x = -24;
      const col = dark ? "255,248,230" : "150,168,190";
      if (f.blur) {
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 2);
        g.addColorStop(0, `rgba(${col},${f.a * (dark ? 1 : 1.4)})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 2, 0, 6.2832); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(${col},${f.a * (dark ? 1 : 1.3)})`; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill();
      }
    }
  }
  function start() {
    if (calm || canvas) return;
    canvas = document.createElement("canvas"); canvas.id = "snow"; canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas); ctx = canvas.getContext("2d"); size();
    const count = Math.round(Math.min(70, Math.max(26, (w * h) / 20000)));
    flakes = Array.from({ length: count }, () => make(false));
    last = performance.now(); raf = requestAnimationFrame(frame);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; if (canvas) canvas.remove(); canvas = ctx = null; flakes = []; }

  /* ---------- decorations: baubles on the header, sparkles in the home banner ---------- */
  const deco = [];
  const el = (cls, parent, text) => { const n = document.createElement("div"); n.className = cls; if (text) n.textContent = text; (parent || document.body).append(n); deco.push(n); return n; };

  function decorate() {
    // baubles: hang from the header line, swing slowly, hidden on small screens by CSS
    const bar = document.getElementById("site-header");
    if (bar) {
      [["8%", "gold", 22, 0], ["31%", "pine", 20, -1.6], ["57%", "wine", 20, -0.8], ["79%", "gold", 18, -2.4], ["93%", "pine", 20, -1.1]].forEach(([left, tone, size, delay]) => {
        const s = el("bauble bauble-" + tone, bar);
        s.style.left = left; s.style.setProperty("--len", 4 + (size % 4) * 2 + "px"); s.style.setProperty("--size", size + "px"); s.style.animationDelay = delay + "s";
        s.innerHTML = '<i class="bauble-cap"></i><i class="bauble-ball"></i>';
      });
    }
    // the home banner: a few sparkles
    const banner = document.querySelector(".banner");
    if (banner) {
      [["68%", "18%", 14, 0], ["88%", "34%", 10, -1.2], ["74%", "74%", 12, -2.2], ["92%", "82%", 9, -0.6], ["56%", "46%", 8, -1.8]].forEach(([x, y, s, delay]) => {
        const n = el("sparkle", banner); n.style.left = x; n.style.top = y; n.style.setProperty("--s", s + "px"); n.style.animationDelay = delay + "s";
      });
    }
  }
  function undecorate() { while (deco.length) deco.pop().remove(); }
  const sync = () => {
    if (root.classList.contains("xmas")) { start(); if (!deco.length) decorate(); } else { stop(); undecorate(); }
  };

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", () => { if (canvas) size(); });
  document.addEventListener("visibilitychange", () => { if (!canvas) return; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } });
  // The header is filled in by app.js a moment after the page loads, so decorate again once it is there.
  const later = () => { if (root.classList.contains("xmas") && document.getElementById("site-header") && !document.querySelector(".bauble")) { undecorate(); decorate(); } };
  if (document.body) sync(); else addEventListener("DOMContentLoaded", sync);
  addEventListener("load", () => { later(); setTimeout(later, 600); });
})();
