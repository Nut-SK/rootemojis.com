// Motion helpers. Everything here is decoration on top of a page that already works without it.
// pointer position -> CSS variables (spotlight and tilt), scroll reveal, number count-up, emoji burst.
(function () {
  "use strict";
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const root = document.documentElement;
  root.classList.add("fx");

  /* ---------- spotlight and tilt: one listener for every tile on the page ---------- */
  let active = null;
  function release() {
    if (!active) return;
    active.style.setProperty("--rx", "0deg");
    active.style.setProperty("--ry", "0deg");
    active = null;
  }
  if (fine && !calm) {
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest && e.target.closest(".tile-media, .spot");
      if (el !== active) release();
      if (!el) return;
      active = el;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--px", x * 100 + "%");
      el.style.setProperty("--py", y * 100 + "%");
      if (el.classList.contains("tile-media")) {
        el.style.setProperty("--ry", (x - 0.5) * 12 + "deg");
        el.style.setProperty("--rx", (0.5 - y) * 12 + "deg");
      }
    }, { passive: true });
    document.addEventListener("pointerleave", release);
  } else if (fine) {
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest && e.target.closest(".tile-media, .spot");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--px", ((e.clientX - r.left) / r.width) * 100 + "%");
      el.style.setProperty("--py", ((e.clientY - r.top) / r.height) * 100 + "%");
    }, { passive: true });
  }

  /* ---------- reveal on scroll ---------- */
  let seen = null;
  if ("IntersectionObserver" in window && !calm) {
    seen = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("in");
        seen.unobserve(entry.target);
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  }
  function reveal(el, order) {
    if (!el) return;
    if (order != null) el.style.setProperty("--rd", order);
    if (seen) seen.observe(el);
    else el.classList.add("in");
  }

  /* ---------- count up ---------- */
  function countUp(el, target, format) {
    const text = (n) => (format ? format(n) : String(Math.round(n)));
    if (calm || target < 2) { el.textContent = text(target); return; }
    const run = () => {
      const start = performance.now();
      const duration = 1400;
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration);
        el.textContent = text(target * (1 - Math.pow(1 - t, 4)));
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    el.textContent = text(0);
    if (!("IntersectionObserver" in window)) return run();
    const once = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting)) { once.disconnect(); run(); }
    }, { threshold: 0.4 });
    once.observe(el);
  }

  /* ---------- burst: a click on the empty part of the hero throws a handful of the emojis around it ---------- */
  function burst(x, y, sources) {
    if (calm || !sources.length) return;
    const count = Math.min(9, 5 + sources.length);
    for (let i = 0; i < count; i++) {
      const img = document.createElement("img");
      img.className = "burst";
      img.alt = "";
      img.src = sources[i % sources.length];
      img.style.left = x + "px";
      img.style.top = y + "px";
      document.body.append(img);
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const dist = 70 + Math.random() * 110;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 40;
      const spin = (Math.random() - 0.5) * 220;
      const anim = img.animate([
        { transform: "translate(0,0) scale(0.2) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(1) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.1}px, ${dy + 90}px) scale(0.8) rotate(${spin}deg)`, opacity: 0 },
      ], { duration: 900 + Math.random() * 300, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      anim.onfinish = () => img.remove();
    }
  }

  /* ---------- the clicked emoji glides into the detail page (browsers with cross-page view transitions) ---------- */
  document.addEventListener("click", (e) => {
    const link = e.target.closest && e.target.closest('a[href^="emoji.html?id="], a[href^="/emoji/"], .tile-cover');
    if (!link) return;
    const href = link.getAttribute("href") || (link.closest(".tile") && link.closest(".tile").querySelector('a[href^="emoji.html?id="], a[href^="/emoji/"]').getAttribute("href"));
    const id = href && (/id=([^&]+)/.exec(href) || /(\d+)\/?$/.exec(href));
    const img = (link.closest(".tile") || link).querySelector("img");
    if (id && img) img.style.viewTransitionName = "emoji-" + id[1];
  }, true);

  /* ---------- a small burst of the emoji itself when it is downloaded ---------- */
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[download]");
    if (!a) return;
    const img = (a.closest(".tile") && a.closest(".tile").querySelector(".tile-media img")) || document.querySelector(".detail-media img");
    if (img && img.src) burst(e.clientX, e.clientY, [img.src]);
  });

  window.FX = { reveal, countUp, burst };
})();
