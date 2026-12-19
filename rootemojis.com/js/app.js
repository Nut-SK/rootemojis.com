// Shared helpers: DOM builder, header and footer, emoji tile, tag rail, tag picker. Exposed as window.RE.
(function () {
  "use strict";

  /** Tiny DOM builder. Text is always inserted as text nodes, never as HTML. */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value == null) continue;
      if (key === "class") el.className = value;
      else if (key === "dataset") Object.assign(el.dataset, value);
      else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (key === "style") for (const [p, v] of Object.entries(value)) el.style.setProperty(p, v);
      else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  const icon = (name) => h("i", { class: `ph ph-${name}`, "aria-hidden": "true" });

  function requireLogin(me) {
    if (me.user) return true;
    const page = location.pathname.split("/").pop() || "index.html";
    location.replace(`login.html?next=${encodeURIComponent(page)}`);
    return false;
  }

  /** Only relative page names are allowed as redirect targets. */
  const safeNext = (value) => (value && /^[a-z]+\.html(\?[a-z0-9=&_-]*)?$/.test(value) ? value : "index.html");

  function timeAgo(ms) {
    const diff = ms - Date.now();
    const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    for (const [unit, size] of [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]]) {
      if (Math.abs(diff) >= size) return rtf.format(Math.round(diff / size), unit);
    }
    return "just now";
  }

  /** 1234 becomes 1.2k. */
  function formatCount(n) {
    n = Number(n) || 0;
    if (n < 1000) return String(n);
    if (n < 1_000_000) return (n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "") + "k";
    return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "m";
  }

  /* ---------- addresses ---------- */
  // On rootemojis.com the addresses are short: /emoji/woah-12, /u/pana, /pack/3, /emojis/cat.
  // Anywhere else (a local server without the rewrite rules) the plain page addresses are used, so nothing breaks while testing.
  const PRETTY = /(^|\.)rootemojis\.com$/.test(location.hostname);
  const emojiPath = (id, name) => { const slug = String(name || "").toLowerCase().replace(/[^a-z0-9_]/g, ""); return "emoji/" + (slug ? slug + "-" : "") + encodeURIComponent(id); };
  const profilePath = (name) => "u/" + encodeURIComponent(name);
  const packPath = (id) => "pack/" + encodeURIComponent(id);
  const tagPath = (tag) => "emojis/" + encodeURIComponent(tag);
  const emojiUrl = (id, name) => (PRETTY ? "/" + emojiPath(id, name) : "emoji.html?id=" + encodeURIComponent(id));
  const profileUrl = (name) => (PRETTY ? "/" + profilePath(name) : "profile.html?u=" + encodeURIComponent(name));
  const packUrl = (id) => (PRETTY ? "/" + packPath(id) : "pack.html?id=" + encodeURIComponent(id));
  const tagUrl = (tag) => (PRETTY ? "/?tag=" + encodeURIComponent(tag) : "index.html?tag=" + encodeURIComponent(tag));
  // The page a short address belongs to.
  function pageName() {
    const p = location.pathname;
    if (p.startsWith("/emoji/")) return "emoji.html";
    if (p.startsWith("/u/")) return "profile.html";
    if (p.startsWith("/pack/")) return "pack.html";
    return p.split("/").pop() || "index.html";
  }
  // The value in a short address (the first group of the pattern), or null.
  const fromPath = (re) => { const m = re.exec(location.pathname); return m ? decodeURIComponent(m[1]) : null; };

  /** Red crown for administrators, then the badges an administrator gave: staff, top creator. */
  const badgeMap = new Map();
  const BADGES = {
    staff: { file: "badge-staff.svg", label: "Staff", tip: "Staff" },
    topcreator: { file: "badge-topcreator.svg", label: "Top Creator", tip: "Top Creator" },
  };
  function adminBadge(isAdmin, size, username) {
    const px = size || 16;
    const out = [];
    if (isAdmin) out.push(h("img", { class: "admin-badge", src: "badge-admin.svg?v=2", alt: "Administrator", title: "Administrator", width: px, height: px, draggable: "false" }));
    for (const kind of (username && badgeMap.get(String(username).toLowerCase())) || []) {
      const b = BADGES[kind];
      if (b) out.push(h("img", { class: "admin-badge special-badge", src: b.file + "?v=1", alt: b.label, title: b.tip, width: px, height: px, draggable: "false" }));
    }
    return out.length ? h("span", { class: "badges" }, out) : null;
  }

  /* ---------- profile pictures ---------- */
  /** Round picture, or the first letter of the name when there is none. */
  function avatar(name, url, size) {
    const letter = (String(name || "?").trim()[0] || "?").toUpperCase();
    return h("span", { class: "avatar", style: { "--size": (size || 40) + "px" }, "aria-hidden": "true" },
      url ? h("img", { src: url, alt: "", draggable: "false" }) : letter);
  }

  /** Crops the middle square out of any image and shrinks it. Returns a small WebP (or PNG) blob. */
  async function makeAvatar(file, size) {
    size = size || 256;
    if (!file || !/^image\//.test(file.type)) throw new Error("Choose an image file.");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      throw new Error("That image could not be read.");
    }
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    if (bitmap.close) bitmap.close();
    const webp = await new Promise((res) => canvas.toBlob(res, "image/webp", 0.88));
    if (webp && webp.type === "image/webp") return webp;
    return new Promise((res) => canvas.toBlob(res, "image/png"));
  }

  /* ---------- confirm dialog and deleting emojis ---------- */
  function confirmDialog({ title, body, confirmLabel }) {
    return new Promise((resolve) => {
      let settled = false;
      const cancel = h("button", { class: "btn btn-outline", type: "button" }, "Cancel");
      const ok = h("button", { class: "btn btn-danger", type: "button" }, confirmLabel || "Confirm");
      const dialog = h("dialog", { class: "dialog", "aria-labelledby": "dialog-title" },
        h("div", { class: "dialog-body" },
          h("h2", { id: "dialog-title" }, title),
          h("p", { class: "muted" }, body),
          h("div", { class: "actions" }, ok, cancel)));
      // Answer right away instead of waiting for the "close" event. Escape closes the dialog natively, that path is covered below.
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (dialog.open) dialog.close();
        dialog.remove();
        resolve(value);
      };
      cancel.addEventListener("click", () => finish(false));
      ok.addEventListener("click", () => finish(true));
      dialog.addEventListener("click", (e) => { if (e.target === dialog) finish(false); });
      dialog.addEventListener("cancel", () => finish(false));
      dialog.addEventListener("close", () => finish(false));
      document.body.append(dialog);
      dialog.showModal();
      cancel.focus();
    });
  }

  /** Asks first, then deletes. Returns true when the emoji is gone. */
  async function deleteEmojiFlow(e) {
    const ok = await confirmDialog({
      title: `Delete ${e.name}?`,
      body: "This removes the emoji, its image and its download count for good. It cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!ok) return false;
    try {
      await Store.deleteEmoji(e.id);
      toast("Emoji deleted");
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }

  function toast(message) {
    document.querySelector(".toast")?.remove();
    const el = h("div", { class: "toast", role: "status" }, message);
    document.body.append(el);
    setTimeout(() => el.remove(), 1800);
  }

  async function copyLink(url) {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
      return true;
    } catch {
      window.prompt("Copy this link", url);
      return false;
    }
  }

  const isLink = (src) => /^https?:/.test(src);
  const extOf = (src) => /^data:image\/(\w+)/.exec(src)?.[1] ?? src.split("?")[0].split(".").pop();

  /** Download link. Supabase serves the file as a download when ?download=name is added. */
  function downloadAttrs(e) {
    const file = `${e.name}.${extOf(e.src)}`;
    return isLink(e.src)
      ? { href: `${e.src}?download=${encodeURIComponent(file)}` }
      : { href: e.src, download: file };
  }

  let currentUserId = null;

  /**
   * Counts a download once per emoji per day in this browser (the database also de-duplicates) and then shows the REAL count
   * from the database. Nothing is added on screen unless the database counted it.
   */
  function trackDownload(anchor, e) {
    anchor.addEventListener("click", async () => {
      if (currentUserId && e.uploaderId === currentUserId) {
        toast("Your own downloads are not counted.");
        return;
      }
      let seen = {};
      const day = new Date().toISOString().slice(0, 10);
      try { seen = JSON.parse(localStorage.getItem("rootemojis.downloads") || "{}"); } catch (err) {}
      if (seen[e.id] === day) return;
      const count = await Store.recordDownload(e.id).catch(() => null);
      if (typeof count !== "number") return; // not counted, so try again next time
      seen[e.id] = day;
      try { localStorage.setItem("rootemojis.downloads", JSON.stringify(seen)); } catch (err) {}
      e.downloads = count;
      document.querySelectorAll(`[data-dl="${e.id}"]`).forEach((n) => (n.textContent = formatCount(count)));
    });
  }

  /* ---------- theme ---------- */
  function themeButton() {
    const btn = h("button", { class: "icon-btn", type: "button" });
    const paint = () => {
      const dark = document.documentElement.dataset.theme === "dark";
      btn.replaceChildren(icon(dark ? "sun" : "moon"));
      btn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    };
    btn.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("theme", next); } catch (e) {}
      paint();
    });
    paint();
    return btn;
  }

  /* ---------- header and footer ---------- */
  async function renderChrome() {
    let me;
    try {
      me = await Store.me();
    } catch (err) {
      me = { user: null, pending: 0, error: err.message };
    }
    currentUserId = me.user ? me.user.id : null;
    window.RE_ME = me;   // the gift hunt looks at this: gifts only show for logged in people
    try { if (Store.recordVisit) Store.recordVisit(); } catch (err) {}
    try { Object.entries(await Store.badges()).forEach(([n, k]) => badgeMap.set(n, k)); } catch (err) {}
    const link = (href, iconName, label) =>
      h("a", { class: "nav-link", href, "aria-label": label }, icon(iconName), h("span", { class: "label" }, label));

    let reviewLink = null;
    if (me.user?.isAdmin) {
      reviewLink = link("review.html", "shield-check", "Review");
      if (me.pending > 0) reviewLink.append(h("span", { class: "badge" }, me.pending));
    }

    // The navigation is a rail on the left (desktop) and a tab bar at the bottom (phone). No top menu.
    const page = pageName();
    const here = page === "" ? "index.html" : page;
    const sideLink = (href, iconName, label) =>
      h("a", Object.assign({ class: "side-link", href }, here === href ? { "aria-current": "page" } : {}), icon(iconName), h("span", {}, label));

    const nav = h("nav", { class: "side-nav", "aria-label": "Main" },
      sideLink("index.html", "house", "Home"),
      sideLink("packs.html", "stack", "Packs"),
      sideLink("creators.html", "users-three", "Creators"),
      // Only on phones (the bar at the bottom): one place to log in, or to open your profile.
      (() => {
        const mine = ["profile.html", "account.html", "studio.html", "login.html", "signup.html"].includes(here);
        return h("a", Object.assign({ class: "side-link side-account", href: me.user ? "profile.html" : "login.html" }, mine ? { "aria-current": "page" } : {}), icon("user-circle"), h("span", {}, "Account"));
      })());

    const foot = h("div", { class: "side-foot" });
    if (me.user) {
      const out = h("button", { class: "icon-btn", type: "button", "aria-label": "Log out", title: "Log out" }, icon("sign-out"));
      out.addEventListener("click", async () => { await Store.logout(); location.href = "index.html"; });
      foot.append(
        h("a", { class: "side-me", href: "profile.html", "aria-label": "Your profile" }, avatar(me.user.username, me.user.avatar, 34), h("span", { class: "side-me-name" }, me.user.username, adminBadge(me.user.isAdmin, 16, me.user.username))),
        h("div", { class: "side-tools" }, out));
    } else {
      foot.append(
        h("div", { class: "side-auth" },
          h("a", { class: "btn btn-outline btn-sm", href: "login.html" }, "Log in"),
          h("a", { class: "btn btn-outline btn-sm", href: "signup.html" }, "Sign up")),
        h("div", { class: "side-tools" }));
    }

    // Legal links sit next to the theme button in the rail (on phones they are in the footer).
    const legal = h("nav", { class: "side-legal", "aria-label": "Legal and links" },
      h("a", { href: "guides.html" }, "Guides"), h("a", { href: "privacy.html" }, "Privacy"), h("a", { href: "terms.html" }, "Terms"), h("a", { href: "imprint.html" }, "Imprint"),
      h("a", { href: "https://rootapp.gg/emojis", target: "_blank", rel: "noopener noreferrer" }, "Support"));
    foot.querySelector(".side-tools").append(legal);

    document.getElementById("site-header")?.replaceChildren(
      h("a", { class: "brand", href: "index.html" }, h("span", { class: "brand-name" }, "rootemojis")),
      h("a", { class: "btn btn-primary side-upload", href: "upload.html" }, icon("plus"), h("span", {}, "Upload")),
      nav,
      foot);

    try { sessionStorage.setItem("re.rail", document.getElementById("site-header")?.innerHTML || ""); } catch (err) {}
    const flink = (href, label) => h("a", { href }, label);
    const col = (title, links) => h("nav", { class: "foot-col", "aria-label": title }, h("h2", {}, title), ...links);
    document.getElementById("site-footer")?.replaceChildren(
      h("div", { class: "foot-wrap" },
        h("div", { class: "foot-grid" },
          h("div", { class: "foot-brand" },
            h("a", { class: "brand", href: "index.html" }, "rootemojis"),
            h("p", {}, "The free library of Root emojis: custom emojis for Root communities. An unofficial fan project, not affiliated with Root.")),
          col("Guides", [flink("guide-make-an-emoji.html", "Make an emoji"), flink("guide-add-emoji-to-root.html", "Add emojis to Root"), flink("guide-emoji-size-and-format.html", "Size and format"), flink("guide-using-rootemojis.html", "Using RootEmojis")]),
          col("Legal", [flink("terms.html", "Terms"), flink("privacy.html", "Privacy"), flink("imprint.html", "Imprint"),
            h("a", { href: "https://rootapp.gg/emojis", target: "_blank", rel: "noopener noreferrer", class: "footer-ext" }, "Support", icon("arrow-up-right"))])),
        h("p", { class: "foot-copy" }, "© " + new Date().getFullYear() + " rootemojis"),
        Store.mode === "local" ? h("p", { class: "muted" }, "Demo mode: accounts and uploads stay in this browser.") : null));
    return me;
  }

  /**
   * Fills a card grid. mode "more" only adds the new cards at the end (they glide in one after the other, the old ones stay put),
   * "fresh" replaces everything and the cards glide in, "quiet" replaces without any animation (typing in a search box).
   * key says what the list is (filter, order, search). A new key always means a fresh list.
   */
  function fillGrid(grid, key, items, build, mode) {
    const same = mode === "more" && grid.dataset.key === key && grid.children.length > 0 && grid.children.length < items.length;
    const from = same ? grid.children.length : 0;
    const animate = mode !== "quiet" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nodes = items.slice(from).map((item, i) => {
      const n = build(item, from + i);
      if (animate) { n.classList.add("enter"); n.style.setProperty("--i", String(i)); }
      return n;
    });
    if (same) grid.append(...nodes); else grid.replaceChildren(...nodes);
    grid.dataset.key = key;
  }

  /* ---------- emoji tile ---------- */
  function emojiTile(e, index, opts) {
    const actions = h("div", { class: "tile-actions" });
    const download = h("a", Object.assign({ class: "tile-action", "aria-label": `Download ${e.name}` }, downloadAttrs(e)), icon("download-simple"));
    trackDownload(download, e);
    const pack = h("button", { class: "tile-action", type: "button", "aria-label": `Add ${e.name} to a pack`, title: "Add to a pack" }, icon("bookmark-simple"));
    pack.addEventListener("click", () => openPackMenu(e));
    // Confirmation: the arrow turns into a tick with a short pulse (the two icons crossfade with a blur).
    download.replaceChildren(h("span", { class: "swap" }, h("span", { class: "swap-a" }, icon("download-simple")), h("span", { class: "swap-b" }, icon("check"))));
    download.addEventListener("click", () => { download.classList.add("is-done"); setTimeout(() => download.classList.remove("is-done"), 1400); });
    actions.append(download);
    const back = `url("${String(e.src).replace(/"/g, "%22")}")`;
    return h("li", { class: "tile", style: { "--i": (index || 0) % 12 } },
      h("div", { class: "tile-media", style: { "--bg": back } },
        h("img", { src: e.src, alt: `${e.name} custom emoji for Root`, loading: "lazy", draggable: "false" }),
        e.tags && e.tags[0] ? h("span", { class: "tile-chip" }, e.tags[0]) : null,
        h("a", { class: "tile-cover", href: emojiUrl(e.id, e.name), tabindex: "-1", "aria-hidden": "true" }),
        actions),
      h("div", { class: "tile-info" },
        h("a", { class: "tile-name", href: emojiUrl(e.id, e.name) }, ":" + e.name + ":"),
        h("p", { class: "tile-meta" },
          e.uploader
            ? h("a", { class: "creator", href: profileUrl(e.uploader) }, avatar(e.uploader, e.uploaderAvatar, 20), h("span", { class: "creator-name" }, e.uploader), adminBadge(e.uploaderAdmin, 14, e.uploader))
            : h("span", { class: "creator" }, avatar("?", null, 20), h("span", { class: "creator-name" }, "Former member"))),
        h("p", { class: "tile-foot" }, h("span", { class: "dl", title: "Downloads" }, icon("download-simple"), h("span", { "data-dl": e.id }, formatCount(e.downloads)), h("span", { class: "dl-word" }, e.downloads === 1 ? " download" : " downloads")))));
  }

  const skeletonGrid = (count) =>
    Array.from({ length: count || 12 }, () =>
      h("li", { class: "skel-tile", "aria-hidden": "true" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" })));

  /* ---------- instant search: live results with previews under the search bar on Browse ---------- */
  let searchData = null;
  function instantSearch(input, form) {
    const list = h("ul", { class: "sp-list", role: "listbox", id: "sp-list" });
    const drop = h("div", { class: "sp-drop", hidden: true }, list);
    form.append(drop);
    input.setAttribute("aria-controls", "sp-list");

    let rows = [], at = -1;
    const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    function dist(a, b) {   // small edit distance, for "did you mean"
      if (Math.abs(a.length - b.length) > 2) return 9;
      let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
      return prev[b.length];
    }
    function find(q) {
      const n = norm(q);
      if (!n || !searchData) return { hits: [], close: [], total: 0 };
      const scored = [];
      searchData.forEach((e) => {
        const name = norm(e.name), tags = (e.tags || []).map(norm), by = norm(e.uploader);
        let sc = 0;
        if (name === n) sc = 100; else if (name.startsWith(n)) sc = 80; else if (name.includes(n)) sc = 60;
        else if (tags.some((t) => t === n)) sc = 50; else if (tags.some((t) => t.includes(n))) sc = 35; else if (by && by.includes(n)) sc = 20;
        if (sc) scored.push([sc + Math.min(9, Math.log10((e.downloads || 0) + 1) * 2), e]);
      });
      scored.sort((x, y) => y[0] - x[0]);
      const hits = scored.slice(0, 6).map((x) => x[1]);
      let close = [];
      if (!hits.length && n.length >= 3) close = searchData.map((e) => [dist(n, norm(e.name)), e]).filter((x) => x[0] <= 2).sort((x, y) => x[0] - y[0]).slice(0, 4).map((x) => x[1]);
      return { hits, close, total: scored.length };
    }
    function paint() {
      const q = input.value.trim();
      list.replaceChildren(); rows = []; at = -1;
      if (!q) { drop.hidden = true; return; }
      drop.hidden = false;
      if (!searchData) { list.append(h("li", { class: "sp-empty muted" }, "Loading emojis...")); return; }
      const { hits, close } = find(q);
      const row = (e) => {
        const li = h("li", { class: "sp-item", role: "option" },
          h("a", { href: RE.emojiUrl(e.id, e.name), tabindex: "-1" },
            h("span", { class: "sp-pic" }, h("img", { src: e.src, alt: "", loading: "lazy", draggable: "false" })),
            h("span", { class: "sp-text" }, h("strong", { class: "mono" }, e.name), h("span", { class: "muted small" }, (e.uploader ? "by " + e.uploader + "  ·  " : "") + formatCount(e.downloads || 0) + " downloads"))));
        rows.push({ li, url: RE.emojiUrl(e.id, e.name) });
        return li;
      };
      if (hits.length) list.append(...hits.map(row));
      else {
        list.append(h("li", { class: "sp-empty" }, h("strong", {}, "No emoji found for \"" + q + "\"."), h("span", { class: "muted small" }, close.length ? "Did you mean:" : "Try another word, or a tag like cat or happy.")));
        if (close.length) list.append(...close.map(row));
      }
    }
    function mark(i) {
      if (!rows.length) return;
      at = (i + rows.length) % rows.length;
      rows.forEach((r, k) => { r.li.classList.toggle("is-on", k === at); r.li.setAttribute("aria-selected", String(k === at)); });
      rows[at].li.scrollIntoView({ block: "nearest" });
    }
    const close = () => { drop.hidden = true; };
    async function load() {
      if (searchData) return;
      try { searchData = await Store.search({ sort: "popular", limit: 2000 }); } catch (err) { searchData = []; }
      paint();
    }
    input.addEventListener("focus", () => { load(); paint(); });
    input.addEventListener("input", () => { load(); paint(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && !drop.hidden) { e.preventDefault(); mark(at + 1); }
      else if (e.key === "ArrowUp" && !drop.hidden) { e.preventDefault(); mark(at < 0 ? -1 : at - 1); }
      else if (e.key === "Enter" && rows[at]) { e.preventDefault(); location.href = rows[at].url; }   // otherwise the bar filters the list as before
      else if (e.key === "Escape" && !drop.hidden) { e.stopPropagation(); close(); }
    });
    list.addEventListener("mousemove", (e) => { const k = rows.findIndex((r) => r.li === e.target.closest(".sp-item")); if (k >= 0 && k !== at) mark(k); });
    document.addEventListener("click", (e) => { if (!form.contains(e.target)) close(); });
    form.addEventListener("submit", close);
  }

  /* ---------- tag rail (home page, a few links) ---------- */
  function tagRail(tags) {
    const items = tags.map(({ tag, count }) =>
      h("li", {}, h("a", { class: "pill", href: tagUrl(tag) }, tag, h("span", { class: "count" }, count))));
    return h("nav", { class: "rail-bleed", "aria-label": "Popular tags" }, h("ul", { class: "rail" }, items));
  }

  /* ---------- tag picker: search and choose from a fixed, grouped list ---------- */
  function groupTags(allowed) {
    const groups = window.RE_TAG_GROUPS || {};
    const used = new Set();
    const out = [];
    for (const [name, tags] of Object.entries(groups)) {
      const list = tags.filter((t) => allowed.includes(t));
      list.forEach((t) => used.add(t));
      if (list.length) out.push([name, list]);
    }
    const rest = allowed.filter((t) => !used.has(t));
    if (rest.length) out.push([out.length ? "Other" : "Tags", rest]);
    return out;
  }

  function tagPicker({ id, allowed, selected, max, describedBy, open, onChange, suggest }) {
    max = max || 8;
    const chosen = new Set((selected || []).filter((t) => allowed.includes(t)));
    const groups = groupTags(allowed);

    const field = h("div", { class: "tp-field" });
    const toggle = h("button", { class: "tp-add", type: "button", "aria-expanded": "false", "aria-controls": id + "-panel" });
    const search = h("input", { class: "input tp-search", type: "search", placeholder: "Search tags", "aria-label": "Search tags", autocomplete: "off" });
    const list = h("div", { class: "tp-list" });
    const count = h("p", { class: "hint", "aria-live": "polite" });
    const done = h("button", { class: "btn btn-outline btn-sm", type: "button" }, "Done");
    const panel = h("div", { class: "tp-panel", id: id + "-panel", hidden: true }, search, list, h("div", { class: "tp-foot" }, count, done));
    const quick = h("div", { class: "tp-quick", "aria-label": "Quick add" });
    const root = h("div", { class: "tp", role: "group", id, "aria-describedby": describedBy }, field, quick, panel);

    function setOpen(on) {
      panel.hidden = !on;
      toggle.setAttribute("aria-expanded", String(on));
      paintToggle();
      if (on) search.focus();
    }
    function paintToggle() {
      const isOpen = !panel.hidden;
      toggle.replaceChildren(icon(isOpen ? "caret-up" : "plus"), chosen.size ? "Edit" : "Add tags");
    }
    toggle.addEventListener("click", () => setOpen(panel.hidden));
    // The whole box opens the list, not only the small button.
    field.addEventListener("click", (e) => { if (!e.target.closest("button") && panel.hidden) setOpen(true); });
    // A click anywhere else closes the list again.
    document.addEventListener("pointerdown", (e) => { if (!panel.hidden && root.isConnected && !root.contains(e.target)) setOpen(false); });
    done.addEventListener("click", () => { setOpen(false); toggle.focus(); });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !panel.hidden) { e.stopPropagation(); setOpen(false); toggle.focus(); }
    });

    function choose(tag, keepFocus) {
      if (chosen.has(tag)) chosen.delete(tag);
      else if (chosen.size < max) chosen.add(tag);
      paint();
      if (onChange) onChange([...chosen]);
      // The list is redrawn on every change, so put the keyboard focus back where it was.
      if (keepFocus) [...list.querySelectorAll(".choice")].find((b) => b.dataset.tag === tag)?.focus();
    }

    let matches = [];
    function paintList() {
      const needle = search.value.trim().toLowerCase();
      const keepTop = list.scrollTop;
      const sections = groups
        .map(([name, tags]) => [name, tags.filter((t) => t.includes(needle))])
        .filter(([, tags]) => tags.length);
      list.replaceChildren(
        ...(sections.length
          ? sections.map(([name, tags]) =>
              h("div", { class: "tp-group" },
                h("p", { class: "tp-title" }, name),
                h("div", { class: "tp-options" }, tags.map((tag) => {
                  const on = chosen.has(tag);
                  const b = h("button", { class: "choice" + (on ? " on" : ""), type: "button", "aria-pressed": String(on), disabled: !on && chosen.size >= max, dataset: { tag } }, tag);
                  b.addEventListener("click", () => choose(tag, true));
                  return b;
                }))))
          : [h("p", { class: "muted" }, "No tag matches that search.")]));
      list.scrollTop = keepTop;
      matches = sections.flatMap(([, tags]) => tags);
    }

    function paint() {
      field.replaceChildren(
        ...(chosen.size
          ? [...chosen].map((tag) => {
              const remove = h("button", { type: "button", "aria-label": "Remove " + tag }, icon("x"));
              remove.addEventListener("click", () => choose(tag));
              return h("span", { class: "chip-tag" }, tag, remove);
            })
          : [h("span", { class: "tp-empty" }, "No tags picked yet")]),
        toggle);
      paintToggle();
      count.textContent = chosen.size + " of " + max + " picked";
      const ideas = (typeof suggest === "function" ? suggest() : suggest || []).filter((t, i, all) => allowed.includes(t) && !chosen.has(t) && all.indexOf(t) === i).slice(0, 8);
      quick.hidden = !ideas.length || chosen.size >= max;
      quick.replaceChildren(...(ideas.length ? [h("span", { class: "tp-quick-label" }, "Quick add"), ...ideas.map((t) => { const b = h("button", { type: "button", class: "tp-q" }, "+ " + t); b.addEventListener("click", () => choose(t)); return b; })] : []));
      paintList();
    }
    search.addEventListener("input", paintList);
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      // Enter adds the best match: an exact one first, otherwise the first in the list.
      const needle = search.value.trim().toLowerCase();
      const pick = (matches.includes(needle) && !chosen.has(needle) ? needle : null) || matches.find((t) => !chosen.has(t));
      if (!pick) return;
      choose(pick);
      search.value = "";
      paintList();
      search.focus();
    });

    paint();
    if (open) setOpen(true);
    return {
      el: root,
      value: () => [...chosen],
      /** Replaces the picked tags, for example to give a whole batch the same ones. */
      set(tags) {
        chosen.clear();
        (tags || []).filter((t) => allowed.includes(t)).slice(0, max).forEach((t) => chosen.add(t));
        paint();
        if (onChange) onChange([...chosen]);
      },
    };
  }

  /* ---------- form helpers ---------- */
  function showFieldError(form, field, message) {
    form.querySelectorAll(".error").forEach((n) => n.remove());
    form.querySelector(".form-error")?.remove();
    if (!message) return;
    const target = field && form.querySelector(`[data-field="${field}"]`);
    if (target) {
      target.append(h("p", { class: "error", id: `${field}-error`, role: "alert" }, message));
      target.querySelector("input")?.focus();
    } else {
      form.prepend(h("p", { class: "form-error", role: "alert" }, message));
    }
  }

  /** Sets the title, description, canonical address and share preview for pages whose content comes from the database. */
  function seo({ title, description, path, image, type, data }) {
    const site = "https://rootemojis.com";
    const url = site + "/" + path;
    const meta = (attr, key, value) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) { el = document.createElement("meta"); el.setAttribute(attr, key); document.head.append(el); }
      el.setAttribute("content", value);
    };
    document.title = title;
    meta("name", "description", description);
    meta("property", "og:title", title);
    meta("property", "og:description", description);
    meta("property", "og:url", url);
    meta("property", "og:type", type || "website");
    meta("name", "twitter:title", title);
    meta("name", "twitter:description", description);
    if (image) {
      meta("property", "og:image", image);
      meta("name", "twitter:image", image);
      meta("name", "twitter:card", "summary");
      document.head.querySelectorAll('meta[property="og:image:width"], meta[property="og:image:height"]').forEach((el) => el.remove());
    }
    // A short address is the real one: show it in the address bar too, also when the page was opened by an old link.
    if (PRETTY && /^(emoji|u|pack|emojis)\//.test(path) && location.pathname !== "/" + path) { try { history.replaceState(null, "", "/" + path + location.hash); } catch (e) {} }
    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) { link = document.createElement("link"); link.rel = "canonical"; document.head.append(link); }
    link.href = url;
    document.head.querySelectorAll('script[data-seo]').forEach((el) => el.remove());
    if (data) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.dataset.seo = "";
      script.textContent = JSON.stringify(data);
      document.head.append(script);
    }
  }

  /* ---------- packs: lists of emojis that belong to an account and can be seen by everyone ---------- */
  const packLink = (pack) => new URL(packUrl(pack.id), location.href).href;
  const packsCount = (n) => n + (n === 1 ? " emoji" : " emojis");

  /** A card for one pack: a mosaic of its emojis, the name, the count and who made it. byId maps emoji ids to emojis. */
  /** Counts one zip download of a pack: once per pack and day in this browser, never for your own pack. Returns true when it counted. */
  function countPackDownload(pack, isOwner) {
    try {
      const day = new Date().toISOString().slice(0, 10), key = "rootemojis.pack-downloads";
      const seen = JSON.parse(localStorage.getItem(key) || "{}");
      if (isOwner || seen[pack.id] === day) return false;
      seen[pack.id] = day; localStorage.setItem(key, JSON.stringify(seen));
      Store.packs.recordDownload(pack.id);
      return true;
    } catch (err) { return false; }
  }

  function packCard(pack, byId, opts) {
    opts = opts || {};
    const items = pack.emojiIds.map((id) => byId.get(id)).filter(Boolean);
    const href = packUrl(pack.id);
    const cover = h("a", { class: "pack-cover", href, "aria-label": "Open " + pack.name, tabindex: "-1" },
      ...[0, 1, 2, 3].map((i) => (items[i] ? h("span", {}, h("img", { src: items[i].src, alt: "", loading: "lazy", draggable: "false" })) : h("span", { class: "empty-cell" }))));
    const actions = h("div", { class: "pack-card-actions" });
    const share = h("button", { class: "icon-btn", type: "button", "aria-label": "Copy link to " + pack.name, title: "Copy link" }, icon("link-simple"));
    share.addEventListener("click", async () => toast((await copyLink(packLink(pack))) ? "Link copied." : "Could not copy the link."));
    const quick = h("button", { class: "icon-btn pack-quick", type: "button", "aria-label": "Download " + pack.name + " as a zip", title: "Download zip", disabled: items.length === 0 }, icon("download-simple"));
    let countEl = null, wordEl = null;
    quick.addEventListener("click", async () => {
      quick.disabled = true;
      try {
        const n = await downloadPackZip(pack.name, items);
        toast("Saved " + n + (n === 1 ? " emoji." : " emojis."));
        if (n > 0 && countPackDownload(pack, currentUserId && pack.owner.id === currentUserId) && countEl) { total += 1; countEl.textContent = formatCount(total); wordEl.textContent = total === 1 ? " download" : " downloads"; }
      } catch (err) { toast(err.message || "The zip could not be made."); }
      quick.disabled = items.length === 0;
    });
    actions.append(quick, share);
    if (opts.canDelete) {
      const del = h("button", { class: "icon-btn", type: "button", "aria-label": "Delete " + pack.name, title: "Delete" }, icon("trash"));
      del.addEventListener("click", async () => {
        if (!(await confirmDialog({ title: "Delete " + pack.name + "?", body: "The pack is deleted. The emojis stay on Rootemojis.", confirmLabel: "Delete" }))) return;
        try { await Store.packs.remove(pack.id); opts.onDeleted && opts.onDeleted(pack); } catch (err) { toast(err.message || "Could not delete the pack."); }
      });
      actions.append(del);
    }
    let total = opts.stats && opts.stats.get(String(pack.id)) ? opts.stats.get(String(pack.id)).total : 0;
    return h("li", { class: "pack-card" },
      cover,
      h("div", { class: "pack-card-body" },
        h("a", { class: "pack-card-name", href }, pack.name),
        opts.showOwner && pack.owner.username
          ? h("a", { class: "pack-card-owner", href: profileUrl(pack.owner.username) }, avatar(pack.owner.username, pack.owner.avatar, 20), h("span", {}, pack.owner.username), adminBadge(pack.owner.isAdmin, 14, pack.owner.username))
          : null),
      h("p", { class: "pack-foot" },
        h("span", { class: "pf-item pf-dl" }, icon("download-simple"), (countEl = h("strong", {}, formatCount(total))), (wordEl = h("span", {}, total === 1 ? " download" : " downloads")))),
      actions);
  }

  /** The dialog to make a pack: your own emojis to tick, and a name. Needs the logged in person and a Map of all emojis by id. */
  function openCreatePack(me, byId) {
    const MAX = 60;
    const mineEmojis = [...byId.values()].filter((e) => e.uploaderId === me.user.id).sort((x, y) => (y.downloads || 0) - (x.downloads || 0));
    const dialog = h("dialog", { class: "dialog pack-dialog create-dialog", "aria-labelledby": "create-title" });
    const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
    dialog.addEventListener("click", (ev) => { if (ev.target === dialog) close(); });
    dialog.addEventListener("close", () => dialog.remove());
    const x = h("button", { class: "icon-btn pack-x", type: "button", "aria-label": "Close" }, icon("x"));
    x.addEventListener("click", close);

    const name = h("input", { class: "input", id: "create-name", maxlength: "40", placeholder: "Pack name", autocomplete: "off", required: true });
    const counter = h("span", { class: "muted small" }, "0 selected");
    const err = h("p", { class: "field-error", role: "alert" });
    const picked = new Set();
    const go = h("button", { class: "btn btn-primary", type: "submit", disabled: true }, "Create pack");
    const sync = () => {
      counter.textContent = picked.size + " selected" + (picked.size >= MAX ? " (the most a pack can hold)" : "");
      go.disabled = picked.size === 0 || !name.value.trim();
    };
    name.addEventListener("input", sync);

    let body;
    if (!mineEmojis.length) {
      body = h("div", { class: "empty create-empty" }, h("strong", {}, "You have no emojis yet."), h("p", {}, "Packs hold the emojis you uploaded. Upload one first, it appears here once it is approved."), h("div", { class: "row" }, h("a", { class: "btn btn-primary", href: "upload.html" }, "Upload an emoji")));
    } else {
      const cells = mineEmojis.map((e) => {
        const b = h("button", { type: "button", class: "pick-cell", "aria-pressed": "false", "aria-label": e.name, title: ":" + e.name + ":" }, h("img", { src: e.src, alt: "", loading: "lazy", draggable: "false" }), h("i", { class: "ph ph-check pick-tick", "aria-hidden": "true" }));
        b.addEventListener("click", () => {
          if (picked.has(e.id)) { picked.delete(e.id); b.setAttribute("aria-pressed", "false"); }
          else if (picked.size < MAX) { picked.add(e.id); b.setAttribute("aria-pressed", "true"); }
          sync();
        });
        return b;
      });
      body = h("div", { class: "pick-wrap" }, h("div", { class: "pick-head" }, h("span", { class: "pick-title" }, "Your emojis"), counter), h("div", { class: "pick-grid" }, cells));
    }

    const form = h("form", { class: "create-form" },
      h("div", { class: "pack-dialog-head" }, h("div", { class: "pack-dialog-title" }, h("h2", { id: "create-title" }, "Create a pack"), h("p", { class: "muted small" }, "Pick your emojis and give the pack a name.")), x),
      h("label", { class: "field", for: "create-name" }, h("span", {}, "Pack name"), name),
      body, err,
      h("div", { class: "create-actions" }, h("button", { class: "btn btn-outline", type: "button" }, "Cancel"), go));
    form.querySelector(".create-actions .btn-outline").addEventListener("click", close);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (go.disabled) return;
      go.disabled = true; err.textContent = "";
      try {
        const id = await Store.packs.create(name.value, [...picked]);
        location.href = packUrl(id);
      } catch (e2) { err.textContent = e2.message || "The pack could not be created."; sync(); }
    });
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    name.focus();
  }

  /** A dialog: tick the packs this emoji should be in, or start a new pack. Needs an account. */
  async function openPackMenu(e) {
    if (!currentUserId || e.uploaderId !== currentUserId) { toast("Packs can only hold emojis you uploaded yourself."); return; }
    const dialog = h("dialog", { class: "dialog pack-dialog", "aria-labelledby": "pack-dialog-title" });
    const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
    dialog.addEventListener("click", (ev) => { if (ev.target === dialog) close(); });
    dialog.addEventListener("close", () => dialog.remove());
    const x = h("button", { class: "icon-btn pack-x", type: "button", "aria-label": "Close" }, icon("x"));
    x.addEventListener("click", close);
    const head = h("div", { class: "pack-dialog-head" },
      h("span", { class: "pack-dialog-thumb" }, h("img", { src: e.src, alt: "" })),
      h("div", { class: "pack-dialog-title" }, h("h2", { id: "pack-dialog-title" }, "Add to a pack"), h("p", { class: "mono small muted" }, e.name)));
    const body = h("div", { class: "dialog-body" });
    dialog.append(x, body);
    document.body.append(dialog);
    dialog.showModal();

    let me = { user: null };
    try { me = await Store.me(); } catch (err) {}

    if (!me.user) {
      const page = location.pathname.split("/").pop() + location.search;
      const next = encodeURIComponent(/^[a-z]+\.html(\?[a-z0-9=&_-]*)?$/.test(page) ? page : "index.html");
      body.replaceChildren(
        head,
        h("div", { class: "pack-login" },
          h("span", { class: "pack-login-icon" }, icon("bookmark-simple")),
          h("p", {}, "Packs belong to your account, and everyone can see them. Log in or sign up to make one.")),
        h("div", { class: "pack-dialog-foot" },
          h("a", { class: "btn btn-outline", href: "signup.html?next=" + next }, "Sign up"),
          h("a", { class: "btn btn-primary", href: "login.html?next=" + next }, "Log in")));
      return;
    }

    // The pictures for the little covers come from the emojis the site already has.
    const byId = new Map();
    Store.search({ sort: "popular", limit: 2000 }).then((all) => { all.forEach((x) => byId.set(x.id, x)); paint(); }).catch(() => {});

    const list = h("ul", { class: "pack-rows" });
    const msgText = h("span", {});
    const msg = h("p", { class: "pack-msg", role: "status", "aria-live": "polite", hidden: true }, icon("check-circle"), msgText);
    const say = (text) => { msgText.textContent = text; msg.hidden = !text; };
    const nameInput = h("input", { class: "input", maxlength: "40", placeholder: "Name a new pack", "aria-label": "Name of a new pack", autocomplete: "off" });
    const create = h("button", { class: "btn btn-primary", type: "submit" }, icon("plus"), "Create");
    const form = h("form", { class: "pack-new" }, nameInput, create);
    let mine = [];

    const paint = () => {
      list.replaceChildren(...(mine.length
        ? mine.map((p) => {
            const on = p.emojiIds.includes(e.id);
            const covers = p.emojiIds.slice(0, 3).map((id) => byId.get(id)).filter(Boolean);
            const row = h("button", { class: "pack-row" + (on ? " on" : ""), type: "button", "aria-pressed": String(on) },
              h("span", { class: "pack-row-cover", "aria-hidden": "true" },
                ...[0, 1, 2].map((i) => (covers[i] ? h("img", { src: covers[i].src, alt: "" }) : h("span", { class: "pack-row-blank" })))),
              h("span", { class: "pack-row-text" }, h("span", { class: "pack-row-name" }, p.name), h("span", { class: "muted small" }, p.emojiIds.length + (p.emojiIds.length === 1 ? " emoji" : " emojis"))),
              h("span", { class: "pack-row-check", "aria-hidden": "true" }, icon("check")));
            row.addEventListener("click", async () => {
              row.disabled = true;
              try {
                if (on) { await Store.packs.removeEmoji(p.id, e.id); p.emojiIds = p.emojiIds.filter((v) => v !== e.id); say("Removed from " + p.name); }
                else { await Store.packs.add(p.id, e.id); p.emojiIds.push(e.id); say("Added to " + p.name); }
              } catch (err) { say(err.message || "That did not work."); }
              paint();
            });
            return h("li", {}, row);
          })
        : [h("li", { class: "pack-none" }, "No packs yet. Name your first one below.")]));
    };

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = nameInput.value.trim() || "My pack";
      create.disabled = true;
      try {
        await Store.packs.create(name, [e.id]);
        say("Created " + name + " with this emoji");
        nameInput.value = "";
        mine = await Store.packs.mine();
      } catch (err) { say(err.message || "That did not work."); }
      create.disabled = false;
      paint();
    });

    const done = h("button", { class: "btn btn-primary", type: "button" }, "Done");
    done.addEventListener("click", close);
    body.replaceChildren(
      head,
      list,
      h("div", { class: "pack-new-wrap" }, h("p", { class: "pack-label" }, "New pack"), form),
      msg,
      h("div", { class: "pack-dialog-foot" },
        h("a", { class: "text-link", href: "packs.html" }, "All packs", icon("arrow-right")),
        done));
    try { mine = await Store.packs.mine(); } catch (err) { say(err.message || "Packs could not be loaded."); }
    paint();
  }

  /* ---------- a zip file without any library: files are stored, not compressed ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (bytes) => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  /** files: [{ name, data: Uint8Array }]. Returns a Blob of type application/zip. */
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true);
      local.setUint32(18, f.data.length, true); local.setUint32(22, f.data.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(local.buffer, name, f.data);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true); entry.setUint16(10, 0, true);
      entry.setUint16(12, time, true); entry.setUint16(14, date, true); entry.setUint32(16, crc, true);
      entry.setUint32(20, f.data.length, true); entry.setUint32(24, f.data.length, true); entry.setUint16(28, name.length, true);
      entry.setUint32(42, offset, true);
      central.push(entry.buffer, name);
      offset += 30 + name.length + f.data.length;
    }
    const size = central.reduce((n, p) => n + (p.byteLength ?? p.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
  }

  const extFor = (type, src) => (/gif/.test(type) ? "gif" : /webp/.test(type) ? "webp" : /png/.test(type) ? "png" : (/\.(gif|webp|png)(\?|$)/i.exec(src) || [])[1] || "png");

  /** Fetches the pictures and saves them as one zip. onProgress(done, total) is called along the way. */
  async function downloadPackZip(name, emojis, onProgress) {
    const files = [];
    const used = new Map();
    let done = 0;
    for (const e of emojis) {
      onProgress && onProgress(done, emojis.length);
      try {
        const res = await fetch(e.src);
        if (!res.ok) throw new Error("fetch");
        const ext = extFor(res.headers.get("content-type") || "", e.src);
        const n = (used.get(e.name) || 0) + 1;
        used.set(e.name, n);
        files.push({ name: e.name + (n > 1 ? "_" + n : "") + "." + ext, data: new Uint8Array(await res.arrayBuffer()) });
      } catch (err) { /* one missing picture does not stop the rest */ }
      done++;
    }
    onProgress && onProgress(done, emojis.length);
    if (files.length === 0) throw new Error("None of the pictures could be loaded.");
    const blob = makeZip(files);
    const a = h("a", { href: URL.createObjectURL(blob), download: (name || "pack").toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") + ".zip" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    // Count the downloads like single downloads: once per emoji and day, and not your own.
    const day = new Date().toISOString().slice(0, 10);
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem("rootemojis.downloads") || "{}"); } catch (err) {}
    for (const e of emojis) {
      if ((currentUserId && e.uploaderId === currentUserId) || seen[e.id] === day) continue;
      const count = await Store.recordDownload(e.id).catch(() => null);
      if (typeof count === "number") seen[e.id] = day;
    }
    try { localStorage.setItem("rootemojis.downloads", JSON.stringify(seen)); } catch (err) {}
    return files.length;
  }

  window.RE = {
    packLink, packCard, openPackMenu, openCreatePack, emojiUrl, emojiPath, profileUrl, profilePath, packUrl, packPath, tagUrl, tagPath, pageName, fromPath, downloadPackZip, countPackDownload, seo, h, icon, requireLogin, safeNext, timeAgo, formatCount, toast, copyLink, downloadAttrs, trackDownload,
    avatar, adminBadge, badgeMap, BADGES, makeAvatar, confirmDialog, deleteEmojiFlow,
    renderChrome, instantSearch, fillGrid, emojiTile, skeletonGrid, tagRail, tagPicker, showFieldError,
  };

  /* ---------- smooth page changes ---------- */
  // Paint the rail from the last page at once, so it does not blink while the page asks who is logged in.
  (function () {
    const hd = document.getElementById("site-header");
    let cached = "";
    try { cached = sessionStorage.getItem("re.rail") || ""; } catch (err) {}
    if (hd && cached && !hd.children.length) {
      // The saved bar is our own markup, but it is cleaned anyway: no scripts, no inline handlers, no script links.
      const tpl = document.createElement("template");
      tpl.innerHTML = cached;
      tpl.content.querySelectorAll("script, iframe, object, embed").forEach((n) => n.remove());
      tpl.content.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((at) => { if (/^on/i.test(at.name) || /^\s*javascript:/i.test(at.value)) n.removeAttribute(at.name); }));
      hd.append(tpl.content);
      const here = pageName();
      hd.querySelectorAll("a[href]").forEach((a) => {
        const on = a.getAttribute("href") === here || (a.classList.contains("side-staff") && (here === "staff.html" || here === "review.html"));
        if (a.classList.contains("side-link") || a.classList.contains("side-staff")) { if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
      });
    }
  })();

  // Fade the content out when a link to another page of this site is clicked, then go there.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !/\.html$|\/$/.test(url.pathname)) return;
    if (url.pathname === location.pathname && url.search === location.search) return;
    e.preventDefault();
    document.documentElement.classList.add("is-leaving");
    setTimeout(() => { location.href = url.href; }, 140);
    setTimeout(() => document.documentElement.classList.remove("is-leaving"), 2500);   // in case the page did not change
  });
  window.addEventListener("pageshow", (e) => { if (e.persisted) document.documentElement.classList.remove("is-leaving"); });
})();
