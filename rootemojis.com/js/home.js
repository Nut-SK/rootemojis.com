// Home: Emoji Discovery. Search, a category, an order, then cards. Everything is filtered in the page, nothing is reloaded.
(async function () {
  "use strict";
  const { h, emojiTile, renderChrome, skeletonGrid } = RE;
  const chromeReady = renderChrome();

  // Root Awards 2026: a banner that asks for votes. Hidden for good once somebody closes it.
  (function () {
    const box = document.getElementById("award");
    if (!box) return;
    const KEY = "rootemojis.award2026";
    let gone = false;
    try { gone = localStorage.getItem(KEY) === "hidden"; } catch (err) {}
    const url = (window.RE_CONFIG && window.RE_CONFIG.VOTE_URL) || "";
    if (url) document.getElementById("award-vote").href = url;
    if (gone) return;
    box.hidden = false;
    document.getElementById("award-x").addEventListener("click", () => {
      try { localStorage.setItem(KEY, "hidden"); } catch (err) {}
      box.classList.add("is-leaving");
      setTimeout(() => { box.hidden = true; }, 260);
    });
  })();
  const $ = (id) => document.getElementById(id);
  const grid = $("d-grid"), more = $("d-more"), q = $("d-q");
  grid.replaceChildren(...skeletonGrid(12));

  try {
    await chromeReady;   // the badges next to the names are loaded there
    const [all, fresh, trend] = await Promise.all([
      Store.search({ sort: "popular" }),
      Store.search({ sort: "new" }),
      Store.trending ? Store.trending(5, 24).catch(() => null) : null,
    ]);
    if (!all.length) {
      grid.replaceWith(h("div", { class: "empty" }, h("strong", {}, "No emojis yet."), h("p", {}, "Uploads appear here after review. Send the first one."), h("div", { class: "row" }, h("a", { class: "btn btn-primary", href: "upload.html" }, "Upload"))));
      return;
    }

    // Trending: what was downloaded most in the last 24 hours comes first, the rest follow by downloads.
    const today = new Map((trend || []).map((t) => [String(t.id), t.downloads]));
    const trending = all.slice().sort((a, b) => (today.get(String(b.id)) || 0) - (today.get(String(a.id)) || 0));
    const orders = { trending, popular: all, new: fresh };

    const STEP = 24;
    const params = new URLSearchParams(location.search);
    let cat = (params.get("tag") || "").toLowerCase(), sort = "trending", shown = STEP;
    q.value = params.get("q") || "";
    const norm = (t) => String(t || "").toLowerCase();

    function view() {
      const needle = norm(q.value).trim();
      return orders[sort].filter((e) =>
        (!cat || (e.tags || []).includes(cat)) &&
        (!needle || norm(e.name).includes(needle) || (e.tags || []).some((t) => norm(t).includes(needle)) || norm(e.uploader).includes(needle)));
    }
    function paint(how) {
      const list = view();
      $("d-n").textContent = list.length.toLocaleString("en");
      grid.setAttribute("aria-busy", "false");
      // always fill whole rows: round up to the number of columns the grid has right now
      const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
      const show = Math.min(list.length, Math.ceil(shown / cols) * cols);
      if (list.length) RE.fillGrid(grid, [cat, sort, q.value].join("|"), list.slice(0, show), (e, i) => emojiTile(e, i), how || "fresh");
      else { delete grid.dataset.key; grid.replaceChildren(h("li", { class: "disc-empty" }, h("strong", {}, "No emoji matches that."), h("span", { class: "muted" }, "Try another word or pick All."))); }
      more.hidden = show >= list.length;
      $("d-title").textContent = cat ? "#" + cat : "All Root emojis";
      $("d-clear").hidden = !cat;
    }
    const reset = (how) => { shown = STEP; paint(how); };

    document.querySelectorAll(".d-sortbtn").forEach((b) => b.addEventListener("click", () => {
      sort = b.dataset.sort;
      document.querySelectorAll(".d-sortbtn").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      reset();
    }));
    $("d-clear").addEventListener("click", () => { cat = ""; try { history.replaceState(null, "", location.pathname); } catch (err) {} reset(); });
    q.addEventListener("input", () => reset("quiet"));
    $("d-form").addEventListener("submit", (e) => e.preventDefault());
    more.addEventListener("click", () => { shown += STEP; paint("more"); });
    document.addEventListener("keydown", (e) => {
      const t = e.target, typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable;
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); q.focus(); }
    });
    let lastCols = 0;
    window.addEventListener("resize", () => { const c = getComputedStyle(grid).gridTemplateColumns.split(" ").length; if (c !== lastCols) { lastCols = c; paint("quiet"); } });
    paint();
  } catch (err) {
    grid.replaceWith(h("div", { class: "empty" }, h("strong", {}, "Could not load emojis."), h("p", {}, err.message || "Refresh the page to try again.")));
  }
})();
