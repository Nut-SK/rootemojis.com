// Demo-mode storage layer. Runs entirely in the browser: IndexedDB for accounts and emojis, localStorage for the session.
// Every function is async and throws Error(message) with an optional .field for form errors.
(function () {
  "use strict";

  const SESSION_KEY = "rootemojis.session";
  const MAX_BYTES = 512 * 1024;
  const ALLOWED = window.RE_TAGS || [];

  /* ---------- IndexedDB ---------- */
  let dbPromise;
  function open() {
    if (!window.indexedDB) return Promise.reject(new Error("This browser cannot store data. Try a current version of Chrome, Firefox or Safari."));
    return (dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("rootemojis", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("users", { keyPath: "id", autoIncrement: true });
        req.result.createObjectStore("emojis", { keyPath: "id", autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  const all = (store) => run(store, "readonly", (s) => s.getAll());
  const get = (store, id) => run(store, "readonly", (s) => s.get(id));
  const put = (store, rec) => run(store, "readwrite", (s) => s.put(rec));

  /* ---------- helpers ---------- */
  const fail = (message, field) => Object.assign(new Error(message), { field });

  function normalizeName(input) {
    return String(input).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  }

  /** Keeps only tags from the allowed list, at most 8. Accepts an array or a comma separated string. */
  function normalizeTags(input, allowed) {
    const list = Array.isArray(input) ? input : String(input).split(",");
    const ok = new Set(allowed || ALLOWED);
    const seen = new Set();
    for (const raw of list) {
      const tag = String(raw).trim().toLowerCase();
      if (ok.has(tag)) seen.add(tag);
      if (seen.size === 8) break;
    }
    return [...seen];
  }

  /** PNG, GIF and WebP by magic bytes. SVG is refused on purpose (script risk). */
  function sniff(bytes) {
    const ascii = (a, b) => String.fromCharCode(...bytes.slice(a, b));
    if (bytes.length > 12 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v)) return "image/png";
    if (bytes.length > 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return "image/gif";
    if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
    return null;
  }

  const toBase64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function toDataUrl(bytes, mime) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${mime};base64,${btoa(binary)}`;
  }

  async function hashPassword(password, salt) {
    if (!window.crypto?.subtle) throw new Error("This browser cannot hash passwords here. Open the site from https or a current browser.");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    return toBase64(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 150_000, hash: "SHA-256" }, key, 256));
  }

  const toEmoji = (rec, users) => ({
    id: `u${rec.id}`,
    name: rec.name,
    src: rec.data,
    status: rec.status,
    reason: rec.reason ?? null,
    createdAt: rec.releaseAt || rec.createdAt,
    adventDay: rec.adventDay ?? null,
    releaseAt: rec.releaseAt ?? null,
    uploader: users.get(rec.userId)?.username ?? null,
    uploaderAvatar: users.get(rec.userId)?.avatar ?? null,
    uploaderAdmin: !!users.get(rec.userId)?.isAdmin,
    uploaderId: rec.userId,
    tags: [...rec.tags].sort(),
    downloads: rec.downloads || 0,
  });

  async function localEmojis() {
    const [emojis, users] = await Promise.all([all("emojis"), all("users")]);
    const names = new Map(users.map((u) => [u.id, u]));
    return emojis.map((r) => toEmoji(r, names));
  }

  const approved = async () => (await localEmojis()).filter((e) => e.status === "approved" && (!e.releaseAt || e.releaseAt <= Date.now()));

  /* ---------- session ---------- */
  async function currentUser() {
    const id = Number(localStorage.getItem(SESSION_KEY));
    if (!id) return null;
    const u = await get("users", id);
    return u ? { id: u.id, username: u.username, isAdmin: !!u.isAdmin, isStaff: (u.badges || []).includes("staff"), canStaff: !!u.isAdmin || (u.badges || []).includes("staff"), avatar: u.avatar || null } : null;
  }

  const requireUser = (user) => {
    if (!user) throw Object.assign(new Error("Please log in first."), { status: 401 });
    return user;
  };
  const requireStaff = (user) => {
    if (!requireUser(user).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
    return user;
  };
  const requireAdmin = (user) => {
    if (!requireUser(user).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
    return user;
  };

  /* ---------- public API ---------- */
  const Store = {
    mode: "local",
    normalizeName,
    normalizeTags,
    MAX_BYTES,

    async me() {
      const user = await currentUser();
      const pending = user?.canStaff ? (await localEmojis()).filter((e) => e.status === "pending").length : 0;
      return { user, pending };
    },

    async allowedTags() {
      return [...ALLOWED];
    },

    async signup(username, password) {
      username = String(username).trim();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw fail("Use 3 to 24 letters, numbers or underscores.", "username");
      if (String(password).length < 8) throw fail("Use at least 8 characters.", "password");
      const users = await all("users");
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw fail("That username is taken.", "username");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const id = await put("users", {
        username,
        salt: toBase64(salt),
        hash: await hashPassword(password, salt),
        isAdmin: users.length === 0, // the first account is the administrator
        createdAt: Date.now(),
      });
      localStorage.setItem(SESSION_KEY, String(id));
    },

    async login(username, password) {
      username = String(username).trim();
      const user = (await all("users")).find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!user || (await hashPassword(String(password), fromBase64(user.salt))) !== user.hash) throw new Error("Wrong username or password.");
      localStorage.setItem(SESSION_KEY, String(user.id));
    },

    async usernameInfo() {
      const user = requireUser(await currentUser());
      const rec = await get("users", user.id);
      const at = rec && rec.usernameChangedAt ? rec.usernameChangedAt : null;
      return { available: true, changedAt: at, nextAt: at ? at + 7 * 86_400_000 : null };
    },

    async changeUsername(username) {
      const user = requireUser(await currentUser());
      const name = String(username).trim();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(name)) throw fail("Use 3 to 24 letters, numbers or underscores.", "username");
      const rec = await get("users", user.id);
      if (rec.username === name) return;
      if (rec.usernameChangedAt && Date.now() - rec.usernameChangedAt < 7 * 86_400_000) {
        const until = rec.usernameChangedAt + 7 * 86_400_000;
        throw Object.assign(fail("You changed your username recently. You can change it again on " + new Date(until).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" }) + ".", "username"), { until });
      }
      if ((await all("users")).some((u) => u.id !== user.id && u.username.toLowerCase() === name.toLowerCase())) throw fail("That username is taken.", "username");
      rec.username = name;
      rec.usernameChangedAt = Date.now();
      await put("users", rec);
    },

    async changePassword(current, next) {
      const user = requireUser(await currentUser());
      if (String(next).length < 8) throw fail("Use at least 8 characters.", "next");
      const rec = await get("users", user.id);
      if ((await hashPassword(String(current), fromBase64(rec.salt))) !== rec.hash) throw fail("That password is not correct.", "current");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      Object.assign(rec, { salt: toBase64(salt), hash: await hashPassword(String(next), salt) });
      await put("users", rec);
    },

    async deleteAccount({ password, removeEmojis }) {
      const user = requireUser(await currentUser());
      const rec = await get("users", user.id);
      if ((await hashPassword(String(password), fromBase64(rec.salt))) !== rec.hash) throw fail("That password is not correct.", "password");
      const users = await all("users");
      if (user.isAdmin && !users.some((u) => u.isAdmin && u.id !== user.id)) {
        throw new Error("You are the only administrator. Make someone else an administrator first, then try again.");
      }
      const doomed = (await all("emojis")).filter((e) => e.userId === user.id && (removeEmojis || e.status !== "approved"));
      await run("emojis", "readwrite", (s) => { doomed.forEach((e) => s.delete(e.id)); });
      await run("users", "readwrite", (s) => s.delete(user.id));
      localStorage.removeItem(SESSION_KEY);
    },

    async logout() {
      localStorage.removeItem(SESSION_KEY);
    },

    /**
     * Search approved emojis. tags is an array, an emoji must have all of them.
     * sort: "popular" (most downloads first, default), "least" (fewest downloads), "new" (newest first) or "old" (oldest first).
     * since: only emojis uploaded within this many milliseconds (0 or missing means any time).
     */
    async search({ q = "", tags = [], sort = "popular", limit = Infinity, since = 0 } = {}) {
      const want = Array.isArray(tags) ? tags : String(tags).split(",").filter(Boolean);
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
      const first = q.toLowerCase().trim();
      const cutoff = since > 0 ? Date.now() - since : 0;
      const order = {
        popular: (a, b) => b.downloads - a.downloads || b.createdAt - a.createdAt,
        least: (a, b) => a.downloads - b.downloads || b.createdAt - a.createdAt,
        new: (a, b) => b.createdAt - a.createdAt,
        old: (a, b) => a.createdAt - b.createdAt,
      }[sort] || ((a, b) => b.createdAt - a.createdAt);
      return (await approved())
        .filter((e) => e.createdAt >= cutoff && want.every((t) => e.tags.includes(t)) && terms.every((t) => e.name.includes(t) || e.tags.some((x) => x.includes(t))))
        .sort((a, b) =>
          // A better name match comes first only in the default order. If someone picks an order, that order wins.
          (sort === "popular" && first ? (b.name === first) - (a.name === first) || (b.name.startsWith(first)) - (a.name.startsWith(first)) : 0) ||
          order(a, b))
        .slice(0, limit);
    },

    /** Tags that are in use on approved emojis, with counts, most used first. */
    async tags(limit = 100) {
      const counts = new Map();
      for (const e of await approved()) for (const t of e.tags) counts.set(t, (counts.get(t) || 0) + 1);
      return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, limit);
    },

    /** Creators ranked by the downloads of all their approved emojis combined. */
    async leaderboard(limit = 50) {
      const board = new Map();
      for (const e of await approved()) {
        if (!e.uploaderId || !e.uploader) continue;
        const row = board.get(e.uploaderId) || { userId: e.uploaderId, username: e.uploader, avatar: e.uploaderAvatar, isAdmin: e.uploaderAdmin, emojis: 0, downloads: 0, since: 0, top: [] };
        row.emojis += 1;
        row.since = row.since ? Math.min(row.since, e.createdAt || row.since) : (e.createdAt || 0);
        row.downloads += e.downloads;
        row.top.push(e);
        board.set(e.uploaderId, row);
      }
      return [...board.values()]
        .map((r) => ({ ...r, top: r.top.sort((a, b) => b.downloads - a.downloads || b.createdAt - a.createdAt).slice(0, 4) }))
        .sort((a, b) => b.downloads - a.downloads || b.emojis - a.emojis || a.username.localeCompare(b.username))
        .slice(0, limit);
    },

    /** A public mini profile: who they are, their approved emojis, and their totals and rank. Null when nobody has that username. */
    async profile(username) {
      username = String(username || "").trim().toLowerCase();
      const user = (await all("users")).find((u) => u.username.toLowerCase() === username);
      if (!user) return null;
      const emojis = (await approved()).filter((e) => e.uploaderId === user.id).sort((a, b) => b.downloads - a.downloads || b.createdAt - a.createdAt);
      const board = await Store.leaderboard(100000);
      const place = board.findIndex((r) => r.userId === user.id);
      return {
        user: { id: user.id, username: user.username, isAdmin: !!user.isAdmin, avatar: user.avatar || null },
        emojis,
        stats: { emojis: emojis.length, downloads: emojis.reduce((sum, e) => sum + e.downloads, 0), rank: place >= 0 ? place + 1 : null },
      };
    },

    async emoji(id) {
      const m = /^u(\d+)$/.exec(id ?? "");
      if (!m) return null;
      const rec = await get("emojis", Number(m[1]));
      if (!rec) return null;
      const users = new Map((await all("users")).map((u) => [u.id, u]));
      const emoji = toEmoji(rec, users);
      if (emoji.status !== "approved") {
        const user = await currentUser();
        if (!user || (!user.isAdmin && user.id !== emoji.uploaderId)) return null;
      }
      return emoji;
    },

    /** Sets the profile picture. The page has already cropped and shrunk it to a small square PNG or WebP. */
    async setAvatar(blob) {
      const user = requireUser(await currentUser());
      if (!blob || blob.size === 0) throw fail("Choose a picture.", "avatar");
      if (blob.size > 256 * 1024) throw fail("That picture is too large.", "avatar");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = sniff(bytes);
      if (mime !== "image/png" && mime !== "image/webp") throw fail("Use a PNG, JPEG or WebP picture.", "avatar");
      const rec = await get("users", user.id);
      rec.avatar = toDataUrl(bytes, mime);
      await put("users", rec);
    },

    async removeAvatar() {
      const user = requireUser(await currentUser());
      const rec = await get("users", user.id);
      delete rec.avatar;
      await put("users", rec);
    },

    /** Owners can delete their own emojis, administrators any emoji. */
    async renameEmoji(id, name) {
      const user = requireUser(await currentUser());
      const m = /^u(\d+)$/.exec(id ?? "");
      const rec = m && (await get("emojis", Number(m[1])));
      if (!rec) throw new Error("That emoji no longer exists.");
      if (!user.isAdmin && rec.userId !== user.id) throw Object.assign(new Error("You can only rename your own emojis."), { status: 403 });
      const clean = String(name || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
      if (clean.length < 2) throw new Error("Use at least 2 letters or numbers.");
      rec.name = clean;
      await put("emojis", rec);
      return clean;
    },

    async deleteEmoji(id) {
      const user = requireUser(await currentUser());
      const m = /^u(\d+)$/.exec(id ?? "");
      const rec = m && (await get("emojis", Number(m[1])));
      if (!rec) throw new Error("That emoji no longer exists.");
      if (!user.isAdmin && rec.userId !== user.id) throw Object.assign(new Error("You can only delete your own emojis."), { status: 403 });
      await run("emojis", "readwrite", (s) => s.delete(rec.id));
    },

    /** Counts a download. Returns the real download count, or null if it could not be counted. */
    async recordDownload(id) {
      const m = /^u(\d+)$/.exec(id ?? "");
      const rec = m && (await get("emojis", Number(m[1])));
      if (!rec || rec.status !== "approved") return null;
      const user = await currentUser();
      if (user && user.id === rec.userId) return rec.downloads || 0; // the creator's own downloads do not count
      rec.downloads = (rec.downloads || 0) + 1;
      await put("emojis", rec);
      return rec.downloads;
    },

    async mine() {
      const user = requireUser(await currentUser());
      return (await localEmojis()).filter((e) => e.uploaderId === user.id).sort((a, b) => b.createdAt - a.createdAt);
    },

    /* ---------- packs (demo mode: kept in this browser, visible to everyone using it) ---------- */
    packs: {
      _all() { try { return JSON.parse(localStorage.getItem("re-demo-packs") || "[]"); } catch (err) { return []; } },
      _save(list) { localStorage.setItem("re-demo-packs", JSON.stringify(list)); },
      async stats() {
        let d = {}; try { d = JSON.parse(localStorage.getItem("re-demo-pack-dl") || "{}"); } catch (err) {}
        const now = Date.now();
        return new Map(Object.entries(d).map(([id, list]) => [id, { total: list.length, recent: list.filter((t) => now - t < 86400000).length }]));
      },
      async recordDownload(id) {
        let d = {}; try { d = JSON.parse(localStorage.getItem("re-demo-pack-dl") || "{}"); } catch (err) {}
        (d[String(id)] = d[String(id)] || []).push(Date.now());
        try { localStorage.setItem("re-demo-pack-dl", JSON.stringify(d)); } catch (err) {}
      },
      async list({ username, limit = 60 } = {}) {
        return Store.packs._all().filter((p) => !username || p.owner.username === username).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
      },
      async mine() {
        const user = await currentUser();
        if (!user) throw Object.assign(new Error("Please log in first."), { status: 401 });
        return Store.packs._all().filter((p) => p.owner.id === user.id).sort((a, b) => b.updatedAt - a.updatedAt);
      },
      async get(id) { return Store.packs._all().find((p) => p.id === String(id)) || null; },
      async create(name, emojiIds = []) {
        const user = await currentUser();
        if (!user) throw Object.assign(new Error("Please log in first."), { status: 401 });
        const list = Store.packs._all();
        if (list.filter((p) => p.owner.id === user.id).length >= 30) throw new Error("You can have up to 30 packs.");
        const id = String(Date.now()) + Math.floor(Math.random() * 1000);
        list.push({ id, name: String(name || "").trim().slice(0, 40) || "My pack", createdAt: Date.now(), updatedAt: Date.now(), owner: { id: user.id, username: user.username, isAdmin: user.isAdmin, avatar: user.avatar || null }, emojiIds: [...new Set(emojiIds.map(String))].slice(0, 60) });
        Store.packs._save(list);
        return id;
      },
      async _mutate(id, fn) {
        const user = await currentUser();
        const list = Store.packs._all();
        const pack = list.find((p) => p.id === String(id));
        if (!pack || !user || (pack.owner.id !== user.id && !user.isAdmin)) throw new Error("That is not your pack.");
        fn(pack, list);
        pack.updatedAt = Date.now();
        Store.packs._save(list);
      },
      async rename(id, name) { await Store.packs._mutate(id, (p) => { p.name = String(name || "").trim().slice(0, 40) || p.name; }); },
      async remove(id) { await Store.packs._mutate(id, (p, list) => { list.splice(list.indexOf(p), 1); }); },
      async add(id, emojiId) { await Store.packs._mutate(id, (p) => { if (p.emojiIds.length >= 60) throw new Error("A pack holds up to 60 emojis."); if (!p.emojiIds.includes(String(emojiId))) p.emojiIds.push(String(emojiId)); }); },
      async removeEmoji(id, emojiId) { await Store.packs._mutate(id, (p) => { p.emojiIds = p.emojiIds.filter((x) => x !== String(emojiId)); }); },
    },

    async upload({ file, name, tags }) {
      const user = requireUser(await currentUser());
      name = normalizeName(name);
      tags = normalizeTags(tags);
      if (name.length < 2) throw fail("Give it a name of at least 2 characters.", "name");
      if (tags.length === 0) throw fail("Pick at least one tag so people can find it.", "tags");
      if (!file) throw fail("Choose an image to upload.", "file");
      if (file.size > MAX_BYTES) throw fail("That file is over 512 KB.", "file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = sniff(bytes);
      if (!mime) throw fail("Use a PNG, GIF or WebP image.", "file");
      const pending = (await localEmojis()).filter((e) => e.uploaderId === user.id && e.status === "pending").length;
      if (pending >= 20) throw new Error("You have 20 emojis waiting for review. Wait for those first.");
      await put("emojis", { name, tags, data: toDataUrl(bytes, mime), status: "pending", reason: null, userId: user.id, createdAt: Date.now(), downloads: 0 });
    },

    async queue() {
      requireStaff(await currentUser());
      return (await localEmojis()).filter((e) => e.status === "pending").sort((a, b) => a.createdAt - b.createdAt);
    },

    async badges() {
      const out = {};
      (await all("users")).forEach((u) => { const k = u.badges || []; if (k.length) out[u.username.toLowerCase()] = k; });
      return out;
    },

    async setBadge(username, kind, value) {
      requireAdmin(await currentUser());
      const u = (await all("users")).find((x) => x.username.toLowerCase() === String(username).toLowerCase());
      if (!u) return;
      const set = new Set(u.badges || []);
      if (value) set.add(kind); else set.delete(kind);
      await put("users", { ...u, badges: [...set] });
    },

    async recordVisit() {},

    async claimChristmasBadge() {
      const user = requireUser(await currentUser());
      const u = await get("users", user.id);
      const set = new Set(u.badges || []); set.add("christmas");
      await put("users", { ...u, badges: [...set] });
    },

    async staffStats(range = "all") {
      requireStaff(await currentUser());
      const list = await localEmojis();
      const from = range === "today" ? new Date().setHours(0, 0, 0, 0) : range === "7d" ? Date.now() - 6 * 86400000 : 0;
      const downloads = list.reduce((t, e) => t + (e.downloads || 0), 0);
      return { visitors: 1, downloads: range === "all" ? downloads : 0, uploads: list.filter((e) => e.createdAt >= from).length };
    },

    async staffOverview(range = "all") {
      requireStaff(await currentUser());
      const list = await localEmojis();
      const users = await all("users");
      const day = 86400000, start = new Date().setHours(0, 0, 0, 0);
      const from = range === "today" ? start : range === "7d" ? start - 6 * day : 0;
      const block = (a, b) => ({
        visitors: 1, downloads: a === 0 ? list.reduce((t, e) => t + (e.downloads || 0), 0) : 0,
        uploads: list.filter((e) => e.createdAt >= a && e.createdAt < b).length, accounts: users.length,
        approved: list.filter((e) => e.status === "approved").length, declined: list.filter((e) => e.status === "declined").length, avg_wait_hours: null });
      const pending = list.filter((e) => e.status === "pending");
      const approved = list.filter((e) => e.status === "approved");
      return {
        current: block(from, Infinity), previous: range === "all" ? null : block(0, 0), pending: pending.length,
        oldest_pending: pending.length ? new Date(Math.min(...pending.map((e) => e.createdAt))).toISOString() : null,
        top_emojis: approved.filter((e) => (e.downloads || 0) > 0).sort((a, b) => b.downloads - a.downloads).slice(0, 5).map((e) => ({ id: e.id, name: e.name, downloads: e.downloads })),
        top_creators: [],
      };
    },

    async staffDaily(days = 30) {
      requireStaff(await currentUser());
      return Array.from({ length: days }, (_, i) => ({ day: new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10), visitors: i === days - 1 ? 1 : 0, downloads: 0 }));
    },

    async staffGiftStats() {
      requireStaff(await currentUser());
      const user = await currentUser();
      let ids = [];
      try { ids = JSON.parse(localStorage.getItem("rootemojis.gifts." + user.id) || "[]"); } catch (e) {}
      return ids.length ? [{ username: user.username, found: ids.length, last_found: new Date().toISOString(), gifts: ids }] : [];
    },

    async recordGift() { return true; },

    async myGifts() { return null; },

    async trending() { return []; },
    async trendingCreators() { return null; },

    // Higher or Lower in demo mode: the scores stay in this browser.
    async gameTop(limit = 5) {
      const users = await all("users");
      return users.map((u) => ({ username: u.username, best: Number(localStorage.getItem("local.game." + u.id)) || 0, avatar: u.avatar || null })).filter((r) => r.best > 0).sort((a, b) => b.best - a.best).slice(0, limit);
    },
    async gameMe() {
      const user = await currentUser();
      if (!user) return null;
      const best = Number(localStorage.getItem("local.game." + user.id)) || 0;
      const top = await Store.gameTop(1000);
      const at = top.findIndex((r) => r.username === user.username);
      return { best, rank: at >= 0 ? at + 1 : null };
    },
    async gameSubmit(streak) {
      const user = await currentUser();
      if (!user) return null;
      const best = Math.max(Number(localStorage.getItem("local.game." + user.id)) || 0, Math.min(500, streak));
      localStorage.setItem("local.game." + user.id, String(best));
      return best;
    },

    async advent() {
      const user = await currentUser();
      const list = (await localEmojis()).filter((e) => e.status === "approved" && e.adventDay && (user?.isAdmin || !e.releaseAt || e.releaseAt <= Date.now()));
      return { setup: false, emojis: list, admin: !!user?.isAdmin };
    },

    async review(id, { decision, name, tags, reason, adventDay }) {
      requireStaff(await currentUser());
      const m = /^u(\d+)$/.exec(id);
      const rec = m && (await get("emojis", Number(m[1])));
      if (!rec) throw new Error("Unknown emoji.");
      if (decision === "approve") {
        const n = normalizeName(name ?? "");
        const t = normalizeTags(tags ?? []);
        if (n.length < 2 || t.length === 0) throw new Error("An approved emoji needs a name and at least one tag.");
        Object.assign(rec, { name: n, tags: t, status: "approved", reason: null, reviewedAt: Date.now() });
        const day = Number(adventDay) || 0;
        if (day >= 1 && day <= 24) Object.assign(rec, { adventDay: day, releaseAt: new Date(new Date().getFullYear(), 11, day).getTime() });
        else if (adventDay === "") Object.assign(rec, { adventDay: null, releaseAt: null });
      } else if (decision === "decline") {
        Object.assign(rec, { status: "declined", reason: String(reason ?? "").trim().slice(0, 200) || null, reviewedAt: Date.now() });
      } else {
        throw new Error("Unknown decision.");
      }
      await put("emojis", rec);
    },
    /* ---------- setup contest, demo mode: kept in localStorage ---------- */
    contest: (() => {
      const KEY = "rootemojis.contest";
      const read = () => { try { return { entries: [], votes: {}, jury: [], open: true, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { entries: [], votes: {}, jury: [], open: true }; } };
      const write = (d) => localStorage.setItem(KEY, JSON.stringify(d));
      const toData = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
      return {
        async load() {
          const user = await currentUser();
          const d = read();
          const jury = !!user && d.jury.includes(String(user.id));
          return {
            setup: false, open: d.open, jury, user,
            entries: d.entries.map((e) => {
              const v = Object.entries(d.votes).map(([uid, m]) => ({ jury: d.jury.includes(uid), s: m[e.id] || 0, uid })).filter((x) => x.s);
              const avg = (list) => (list.length ? Math.round((list.reduce((a, x) => a + x.s, 0) / list.length) * 100) / 100 : null);
              const w = v.reduce((a, x) => a + (x.jury ? 2 : 1), 0);
              const st = user?.isAdmin ? { votes: v.length, juryVotes: v.filter((x) => x.jury).length, publicAvg: avg(v.filter((x) => !x.jury)), juryAvg: avg(v.filter((x) => x.jury)),
                score: w ? Math.round((v.reduce((a, x) => a + x.s * (x.jury ? 2 : 1), 0) / w) * 100) / 100 : null } : {};
              return { ...e, ...st, mine: user ? (d.votes[user.id] || {})[e.id] || 0 : 0 };
            }),
          };
        },
        async vote(id, score) {
          const user = requireUser(await currentUser());
          const d = read();
          if (!d.open) throw new Error("Voting is closed.");
          (d.votes[user.id] = d.votes[user.id] || {})[id] = score;
          write(d);
        },
        async unvote(id) {
          const user = requireUser(await currentUser());
          const d = read();
          if (!d.open) throw new Error("Voting is closed.");
          if (id) delete (d.votes[user.id] || {})[id]; else delete d.votes[user.id];
          write(d);
        },
        async add({ title, author, file }) {
          requireAdmin(await currentUser());
          title = String(title || "").trim().slice(0, 60);
          if (!title) throw Object.assign(new Error("Give the setup a title."), { field: "title" });
          if (!file) throw Object.assign(new Error("Choose an image."), { field: "file" });
          const d = read();
          d.entries.push({ id: String(Date.now()), title, author: String(author || "").trim().slice(0, 40), src: await toData(file) });
          write(d);
        },
        async remove(id) { requireAdmin(await currentUser()); const d = read(); d.entries = d.entries.filter((e) => e.id !== id); write(d); },
        async setOpen(open) { requireAdmin(await currentUser()); const d = read(); d.open = !!open; write(d); },
        async juryList() {
          requireAdmin(await currentUser());
          const users = await all("users");
          return read().jury.map((id) => users.find((u) => String(u.id) === id)?.username).filter(Boolean);
        },
        async setJury(username, value) {
          requireAdmin(await currentUser());
          const u = (await all("users")).find((x) => x.username.toLowerCase() === String(username).trim().toLowerCase());
          if (!u) throw new Error("No user with that name.");
          const d = read(); const id = String(u.id);
          d.jury = d.jury.filter((x) => x !== id); if (value) d.jury.push(id);
          write(d);
        },
      };
    })(),
  };

  window.StoreLocal = Store;
})();
