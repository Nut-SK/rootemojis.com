// Storage layer backed by Supabase (Postgres database, Auth and Storage), talked to over plain fetch.
// Same functions as store-local.js. Who may read or write what is decided by the database rules in supabase/setup.sql.
(function () {
  "use strict";

  const cfg = window.RE_CONFIG || {};
  const URL_ = String(cfg.SUPABASE_URL || "").replace(/\/+$/, "");
  const KEY = cfg.SUPABASE_ANON_KEY || "";
  const EMAIL_DOMAIN = cfg.EMAIL_DOMAIN || "rootemojis.com";
  const SESSION_KEY = "rootemojis.supabase.session";
  const MAX_BYTES = 512 * 1024;
  // Names that look official. The database refuses them too (supabase/security-hardening.sql).
  const RESERVED = ["admin", "administrator", "root", "rootemojis", "rootapp", "staff", "support", "moderator", "mod", "system", "official", "owner", "security", "team", "help"];

  /* ---------- helpers ---------- */
  const fail = (message, field) => Object.assign(new Error(message), { field });

  function normalizeName(input) {
    return String(input).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  }

  /** Keeps only tags from the allowed list, at most 8. Accepts an array or a comma separated string. */
  function normalizeTags(input, allowed) {
    const list = Array.isArray(input) ? input : String(input).split(",");
    const ok = new Set(allowed || allowedCache || window.RE_TAGS || []);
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
    if (bytes.length > 12 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v)) return { mime: "image/png", ext: "png" };
    if (bytes.length > 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return { mime: "image/gif", ext: "gif" };
    if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
    return null;
  }

  const uuid = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

  /* ---------- HTTP ---------- */
  async function call(path, { method = "GET", body, headers = {}, token, raw } = {}) {
    if (!URL_ || !KEY) throw new Error("The database is not set up yet. Fill in js/config.js.");
    const init = { method, headers: { apikey: KEY, Authorization: `Bearer ${token || KEY}`, ...headers } };
    if (raw !== undefined) init.body = raw;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["Content-Type"] = "application/json";
    }
    let res;
    try {
      res = await fetch(URL_ + path, init);
    } catch {
      throw new Error("Could not reach the database. Check your connection and try again.");
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const message = data?.msg || data?.message || data?.error_description || data?.error || res.statusText || "Something went wrong.";
      throw Object.assign(new Error(message), { status: res.status, code: data?.error_code || data?.code || "" });
    }
    return data;
  }

  /* ---------- session ---------- */
  const readSession = () => {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
  };
  const writeSession = (s) => {
    if (!s) return localStorage.removeItem(SESSION_KEY);
    const expiresAt = s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600);
    localStorage.setItem(SESSION_KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: expiresAt, user: { id: s.user.id } }));
  };

  async function session() {
    let s = readSession();
    if (!s) return null;
    if (s.expires_at * 1000 - Date.now() < 60_000) {
      try {
        const fresh = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh_token } });
        writeSession(fresh);
        s = readSession();
      } catch (err) {
        if (err.status && err.status < 500) writeSession(null); // refresh token no longer valid
        return null;
      }
    }
    return s;
  }

  const avatarUrl = (path) => (path ? `${URL_}/storage/v1/object/public/avatars/${path}` : null);

  async function currentUser() {
    const s = await session();
    if (!s) return null;
    const rows = await fetchWithFallback(
      (f) => `/rest/v1/profiles?id=eq.${s.user.id}&select=id,username,is_admin${f.avatar ? ",avatar_path" : ""}`,
      { token: s.access_token },
    );
    if (!rows.length) {
      writeSession(null);
      return null;
    }
    const r = rows[0];
    // People with the Staff badge may use the Staff area too. The column does not exist before staff-badge.sql, then nobody is staff.
    let isStaff = false;
    try { isStaff = !!(await call(`/rest/v1/profiles?id=eq.${s.user.id}&select=is_staff`, { token: s.access_token }))[0]?.is_staff; } catch (err) {}
    return { id: r.id, username: r.username, isAdmin: !!r.is_admin, isStaff, canStaff: !!r.is_admin || isStaff, avatarPath: r.avatar_path || null, avatar: avatarUrl(r.avatar_path), token: s.access_token };
  }

  /** The login email for a username. The login name is fixed when the account is made, the username can change (see username-change.sql). */
  async function loginEmail(username) {
    const name = String(username).trim();
    try {
      const found = await call("/rest/v1/rpc/login_name_for", { method: "POST", body: { p_username: name } });
      if (typeof found === "string" && found) return `${found}@${EMAIL_DOMAIN}`;
    } catch (err) { /* the database update may not be installed yet, the username itself is the login name then */ }
    return `${name.toLowerCase()}@${EMAIL_DOMAIN}`;
  }

  const publicUser = (u) => (u ? { id: u.id, username: u.username, isAdmin: u.isAdmin, isStaff: u.isStaff, canStaff: u.canStaff, avatar: u.avatar } : null);

  const requireUser = (u) => {
    if (!u) throw Object.assign(new Error("Please log in first."), { status: 401 });
    return u;
  };
  const requireStaff = (u) => {
    if (!requireUser(u).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
    return u;
  };
  const requireAdmin = (u) => {
    if (!requireUser(u).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
    return u;
  };

  /* ---------- emoji rows ---------- */
  // Columns added by later database updates (downloads, avatar_path). If the database does not have them yet, the site keeps working without them.
  const gone = { downloads: false, avatar: false, advent: false };

  async function fetchWithFallback(makePath, opts) {
    for (let attempt = 0; attempt < 4; attempt++) {
      // Remember what THIS request asked for. Requests can run at the same time, and another one may already have switched a column off.
      const asked = { downloads: !gone.downloads, avatar: !gone.avatar, advent: !gone.advent };
      try {
        return await call(makePath(asked), opts);
      } catch (err) {
        const message = err.message || "";
        let changed = false;
        if (asked.downloads && /downloads/.test(message)) { gone.downloads = true; changed = true; }
        if (asked.avatar && /avatar_path/.test(message)) { gone.avatar = true; changed = true; }
        if (asked.advent && /advent_day|release_at/.test(message)) { gone.advent = true; changed = true; }
        if (!changed) throw err;
      }
    }
    return call(makePath({ downloads: false, avatar: false, advent: false }), opts);
  }

  const emojiColumns = (f) =>
    "id,name,tags,image_path,status,reason,user_id,created_at," + (f.downloads ? "downloads," : "") + (f.advent ? "advent_day,release_at," : "") + "profiles(username,is_admin" + (f.avatar ? ",avatar_path" : "") + ")";

  const fetchEmojis = (makePath, opts) => fetchWithFallback((f) => makePath(emojiColumns(f)), opts);

  const toEmoji = (r) => ({
    id: String(r.id),
    name: r.name,
    src: `${URL_}/storage/v1/object/public/emojis/${r.image_path}`,
    status: r.status,
    reason: r.reason ?? null,
    // A special emoji counts as new from the moment it is released, not from the day it was uploaded.
    createdAt: Date.parse(r.release_at || r.created_at),
    adventDay: r.advent_day ?? null,
    releaseAt: r.release_at ? Date.parse(r.release_at) : null,
    uploader: r.profiles?.username ?? null,
    uploaderId: r.user_id,
    uploaderAvatar: avatarUrl(r.profiles?.avatar_path),
    uploaderAdmin: !!r.profiles?.is_admin,
    tags: [...(r.tags || [])].sort(),
    downloads: r.downloads || 0,
  });

  let approvedCache = null;
  // Holds the pending request too, so searching and counting tags at the same moment share one database call.
  function approved() {
    if (!approvedCache) {
      // The database hands out at most 1000 rows per request, so read page after page until there are no more. Every approved emoji is included.
      approvedCache = (async () => {
        const PAGE = 1000, rows = [];
        for (let from = 0; ; from += PAGE) {
          const part = await fetchEmojis((c) => `/rest/v1/emojis?status=eq.approved&select=${c}&order=created_at.desc,id.desc&limit=${PAGE}&offset=${from}`);
          rows.push(...part);
          if (part.length < PAGE || from > 50000) break;
        }
        // Emojis that wait for their door are never part of the library until their time has come, not even for administrators.
        return rows.map(toEmoji).filter((e) => !e.releaseAt || e.releaseAt <= Date.now());
      })().catch((err) => {
        approvedCache = null;
        throw err;
      });
    }
    return approvedCache;
  }

  let allowedCache = null;

  /* ---------- public API ---------- */
  const Store = {
    mode: "remote",
    normalizeName,
    normalizeTags,
    MAX_BYTES,

    async me() {
      const user = await currentUser().catch(() => null);
      let pending = 0;
      if (user?.canStaff) {
        pending = (await call("/rest/v1/emojis?status=eq.pending&select=id", { token: user.token }).catch(() => [])).length;
      }
      return { user: publicUser(user), pending };
    },

    /** The tags people can pick from, from the allowed_tags table. */
    async allowedTags() {
      if (!allowedCache) {
        try {
          const rows = await call("/rest/v1/allowed_tags?select=tag&order=tag.asc");
          allowedCache = rows.map((r) => r.tag);
        } catch {
          allowedCache = [...(window.RE_TAGS || [])]; // table not created yet: fall back to the built-in list
        }
      }
      return [...allowedCache];
    },

    async signup(username, password) {
      username = String(username).trim();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw fail("Use 3 to 24 letters, numbers or underscores.", "username");
      if (RESERVED.includes(username.toLowerCase())) throw fail("That username is reserved.", "username");
      if (String(password).length < 8) throw fail("Use at least 8 characters.", "password");
      let data;
      try {
        data = await call("/auth/v1/signup", {
          method: "POST",
          body: { email: `${username.toLowerCase()}@${EMAIL_DOMAIN}`, password, data: { username } },
        });
      } catch (err) {
        if (err.code === "user_already_registered" || /already registered|already been registered/i.test(err.message)) {
          throw fail("That username is taken.", "username");
        }
        if (err.code === "weak_password") throw fail(err.message, "password");
        if (err.code === "email_address_invalid") throw new Error("The database rejected the generated email address. Set EMAIL_DOMAIN in js/config.js to a domain you own.");
        throw err;
      }
      if (!data?.access_token) {
        throw new Error("Email confirmation is still switched on in Supabase. Turn it off under Authentication, Providers, Email.");
      }
      writeSession(data);
      approvedCache = null;
    },

    async login(username, password) {
      username = String(username).trim();
      try {
        const data = await call("/auth/v1/token?grant_type=password", {
          method: "POST",
          body: { email: await loginEmail(username), password: String(password) },
        });
        writeSession(data);
      } catch (err) {
        if (err.status === 400 || err.status === 422) throw new Error("Wrong username or password.");
        throw err;
      }
    },

    /** Confirms the password by signing in again. Returns the fresh access token. */
    async _confirmPassword(user, password, field) {
      try {
        const data = await call("/auth/v1/token?grant_type=password", {
          method: "POST",
          body: { email: await loginEmail(user.username), password: String(password) },
        });
        writeSession(data);
        return data.access_token;
      } catch (err) {
        if (err.status === 400 || err.status === 422) throw fail("That password is not correct.", field);
        throw err;
      }
    },

    /** When the username was last changed and when it can be changed again. Null if the database does not have the feature yet. */
    async usernameInfo() {
      const user = requireUser(await currentUser());
      try {
        const rows = await call(`/rest/v1/profiles?id=eq.${user.id}&select=username_changed_at`, { token: user.token });
        const at = rows[0] && rows[0].username_changed_at ? Date.parse(rows[0].username_changed_at) : null;
        return { available: true, changedAt: at, nextAt: at ? at + 7 * 86_400_000 : null };
      } catch (err) {
        return { available: false, changedAt: null, nextAt: null };
      }
    },

    /** Changes the username. Allowed once every 7 days. */
    async changeUsername(username) {
      const user = requireUser(await currentUser());
      const name = String(username).trim();
      if (!/^[A-Za-z0-9_]{3,24}$/.test(name)) throw fail("Use 3 to 24 letters, numbers or underscores.", "username");
      if (RESERVED.includes(name.toLowerCase()) && !user.isAdmin) throw fail("That username is reserved.", "username");
      try {
        await call("/rest/v1/rpc/change_username", { method: "POST", token: user.token, body: { p_username: name } });
      } catch (err) {
        const m = err.message || "";
        const cool = /USERNAME_COOLDOWN:(\S+)/.exec(m);
        if (cool) throw Object.assign(fail("You changed your username recently. You can change it again on " + new Date(cool[1]).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" }) + ".", "username"), { until: Date.parse(cool[1]) });
        if (/USERNAME_TAKEN/.test(m)) throw fail("That username is taken.", "username");
        if (/BAD_USERNAME/.test(m)) throw fail("Use 3 to 24 letters, numbers or underscores.", "username");
        if (err.status === 404 || /change_username/.test(m)) throw new Error("Changing the username is not set up in the database yet. Run supabase/username-change.sql in the Supabase SQL Editor.");
        throw err;
      }
      approvedCache = null;
    },

    async changePassword(current, next) {
      const user = requireUser(await currentUser());
      if (String(next).length < 8) throw fail("Use at least 8 characters.", "next");
      const token = await Store._confirmPassword(user, current, "current");
      try {
        await call("/auth/v1/user", { method: "PUT", token, body: { password: String(next) } });
      } catch (err) {
        if (err.code === "same_password" || err.code === "weak_password") throw fail(err.message, "next");
        throw err;
      }
    },

    async deleteAccount({ password, removeEmojis }) {
      const user = requireUser(await currentUser());
      const token = await Store._confirmPassword(user, password, "password");
      const own = await Store.mine();
      const doomed = own.filter((e) => removeEmojis || e.status !== "approved");
      const prefix = "/storage/v1/object/public/emojis/";
      const paths = doomed.map((e) => e.src.split(prefix)[1]).filter(Boolean);
      if (paths.length) await call("/storage/v1/object/emojis", { method: "DELETE", token, body: { prefixes: paths } });
      if (user.avatarPath) await call("/storage/v1/object/avatars", { method: "DELETE", token, body: { prefixes: [user.avatarPath] } }).catch(() => {});
      try {
        await call("/rest/v1/rpc/delete_my_account", { method: "POST", token, body: { remove_emojis: !!removeEmojis } });
      } catch (err) {
        if (/LAST_ADMIN/.test(err.message)) {
          throw new Error("You are the only administrator. Make someone else an administrator first (Supabase, Table Editor, profiles, is_admin), then try again.");
        }
        if (err.status === 404 || /delete_my_account/.test(err.message)) {
          throw new Error("Account deletion is not set up in the database yet. Run supabase/account-deletion.sql in the Supabase SQL Editor.");
        }
        throw err;
      }
      writeSession(null);
      approvedCache = null;
    },

    async logout() {
      const s = readSession();
      writeSession(null);
      if (s) await call("/auth/v1/logout", { method: "POST", token: s.access_token }).catch(() => {});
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

    /**
     * A public mini profile: who they are, their approved emojis, and their totals and rank.
     * Returns null when nobody has that username.
     */
    async profile(username) {
      username = String(username || "").trim();
      if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) return null;
      const rows = await fetchWithFallback((f) => `/rest/v1/profiles?username=eq.${username}&select=id,username,is_admin${f.avatar ? ",avatar_path" : ""}`);
      if (!rows.length) return null;
      const p = rows[0];
      const emojis = (await approved()).filter((e) => e.uploaderId === p.id).sort((a, b) => b.downloads - a.downloads || b.createdAt - a.createdAt);
      const board = await Store.leaderboard(100000);
      const place = board.findIndex((r) => r.userId === p.id);
      return {
        user: { id: p.id, username: p.username, isAdmin: !!p.is_admin, avatar: avatarUrl(p.avatar_path) },
        emojis,
        stats: { emojis: emojis.length, downloads: emojis.reduce((sum, e) => sum + e.downloads, 0), rank: place >= 0 ? place + 1 : null },
      };
    },

    async emoji(id) {
      if (!/^\d+$/.test(id || "")) return null;
      const user = await currentUser().catch(() => null);
      // The database rules already hide pending and declined emojis from everyone but the owner and administrators.
      const rows = await fetchEmojis((c) => `/rest/v1/emojis?id=eq.${id}&select=${c}`, { token: user?.token });
      return rows.length ? toEmoji(rows[0]) : null;
    },

    /** Sets the profile picture. The page has already cropped and shrunk it to a small square PNG or WebP. */
    async setAvatar(blob) {
      const user = requireUser(await currentUser());
      if (!blob || blob.size === 0) throw fail("Choose a picture.", "avatar");
      if (blob.size > 256 * 1024) throw fail("That picture is too large.", "avatar");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const kind = sniff(bytes);
      if (!kind || (kind.ext !== "png" && kind.ext !== "webp")) throw fail("Use a PNG, JPEG or WebP picture.", "avatar");
      const setup = () => new Error("Profile pictures are not set up in the database yet. Run supabase/profile-pictures.sql in the Supabase SQL Editor.");
      const path = `${user.id}/${uuid()}.${kind.ext}`;
      try {
        await call(`/storage/v1/object/avatars/${path}`, {
          method: "POST", token: user.token, raw: bytes, headers: { "Content-Type": kind.mime, "x-upsert": "false" },
        });
      } catch (err) {
        if (/bucket/i.test(err.message)) throw setup();
        throw err;
      }
      try {
        const rows = await call(`/rest/v1/profiles?id=eq.${user.id}`, {
          method: "PATCH", token: user.token, headers: { Prefer: "return=representation" }, body: { avatar_path: path },
        });
        if (!rows.length) throw setup();
      } catch (err) {
        await call(`/storage/v1/object/avatars/${path}`, { method: "DELETE", token: user.token }).catch(() => {});
        if (/avatar_path|permission denied/.test(err.message)) throw setup();
        throw err;
      }
      if (user.avatarPath) await call(`/storage/v1/object/avatars/${user.avatarPath}`, { method: "DELETE", token: user.token }).catch(() => {});
      approvedCache = null;
    },

    async removeAvatar() {
      const user = requireUser(await currentUser());
      if (!user.avatarPath) return;
      await call(`/rest/v1/profiles?id=eq.${user.id}`, { method: "PATCH", token: user.token, body: { avatar_path: null } });
      await call(`/storage/v1/object/avatars/${user.avatarPath}`, { method: "DELETE", token: user.token }).catch(() => {});
      approvedCache = null;
    },

    /** Owners can delete their own emojis, administrators any emoji. The database enforces this too. */
    /** Owners rename their own emojis, administrators any emoji. Needs supabase/rename-emoji.sql. */
    async renameEmoji(id, name) {
      const user = requireUser(await currentUser());
      if (!/^\d+$/.test(id || "")) throw new Error("Unknown emoji.");
      const clean = normalizeName(name || "");
      if (clean.length < 2) throw new Error("Use at least 2 letters or numbers.");
      try {
        await call("/rest/v1/rpc/rename_emoji", { method: "POST", token: user.token, body: { p_emoji_id: Number(id), p_name: clean } });
      } catch (err) {
        const m = err.message || "";
        if (/NOT_ALLOWED/.test(m)) throw new Error("You can only rename your own emojis.");
        if (/BAD_NAME/.test(m)) throw new Error("Use 2 to 32 letters, numbers or underscores.");
        if (err.status === 404) throw new Error("Renaming is not set up in the database yet. Run supabase/rename-emoji.sql in the Supabase SQL Editor.");
        throw err;
      }
      approvedCache = null;
      return clean;
    },

    async deleteEmoji(id) {
      const user = requireUser(await currentUser());
      if (!/^\d+$/.test(id || "")) throw new Error("Unknown emoji.");
      const emoji = await Store.emoji(id);
      if (!emoji) throw new Error("That emoji no longer exists.");
      if (!user.isAdmin && emoji.uploaderId !== user.id) throw Object.assign(new Error("You can only delete your own emojis."), { status: 403 });
      const rows = await call(`/rest/v1/emojis?id=eq.${id}`, { method: "DELETE", token: user.token, headers: { Prefer: "return=representation" } });
      if (!rows.length) throw new Error("Deleting is not allowed yet. Run supabase/delete-emojis.sql in the Supabase SQL Editor.");
      const path = emoji.src.split("/storage/v1/object/public/emojis/")[1];
      if (path) await call(`/storage/v1/object/emojis/${path}`, { method: "DELETE", token: user.token }).catch(() => {});
      approvedCache = null;
    },

    /**
     * Counts a download. The database counts each visitor once per emoji per day and ignores the creator.
     * Returns the real download count from the database, or null if it could not be counted.
     */
    async recordDownload(id) {
      if (!/^\d+$/.test(id || "")) return null;
      const user = await currentUser().catch(() => null);
      try {
        await call("/rest/v1/rpc/record_download", { method: "POST", token: user?.token, body: { p_emoji_id: Number(id) } });
      } catch (err) {
        return null;
      }
      approvedCache = null;
      const rows = await call(`/rest/v1/emojis?id=eq.${id}&select=downloads`, { token: user?.token }).catch(() => []);
      return rows.length ? rows[0].downloads || 0 : null;
    },

    async mine() {
      const user = requireUser(await currentUser());
      const rows = await fetchEmojis((c) => `/rest/v1/emojis?user_id=eq.${user.id}&select=${c}&order=created_at.desc`, { token: user.token });
      return rows.map(toEmoji);
    },

    /* ---------- packs: lists of emojis that belong to an account, visible to everyone ---------- */
    packs: {
      _row(r) {
        return {
          id: String(r.id),
          name: r.name,
          createdAt: Date.parse(r.created_at),
          updatedAt: Date.parse(r.updated_at),
          owner: { id: r.user_id, username: r.profiles?.username ?? null, isAdmin: !!r.profiles?.is_admin, avatar: avatarUrl(r.profiles?.avatar_path) },
          emojiIds: [...(r.pack_emojis || [])].sort((a, b) => Date.parse(a.added_at) - Date.parse(b.added_at)).map((x) => String(x.emoji_id)),
        };
      },
      async _fetch(filter, opts) {
        const user = await currentUser().catch(() => null);
        try {
          const rows = await fetchWithFallback(
            (f) => `/rest/v1/packs?select=id,name,created_at,updated_at,user_id,profiles(username,is_admin${f.avatar ? ",avatar_path" : ""}),pack_emojis(emoji_id,added_at)${filter}`,
            { token: user?.token },
          );
          return rows.map((r) => Store.packs._row(r));
        } catch (err) {
          if (err.status === 404 || /public\.packs|packs.*schema cache|relation .*packs/i.test(err.message || "")) {
            throw Object.assign(new Error("Packs are not set up in the database yet. Run supabase/packs.sql in the Supabase SQL Editor."), { setup: true });
          }
          throw err;
        }
      },
      /** Download numbers per pack: a Map of pack id to { total, recent } (recent = the last 24 hours). Null while the database part is not installed. */
      async stats() {
        try {
          const rows = await call("/rest/v1/rpc/pack_download_stats", { method: "POST", body: {} });
          return new Map((rows || []).map((r) => [String(r.pack_id), { total: Number(r.total) || 0, recent: Number(r.recent) || 0 }]));
        } catch (err) { return null; }
      },
      /** Counts one zip download of a pack. Never blocks anything. */
      async recordDownload(id) {
        try { await call("/rest/v1/rpc/record_pack_download", { method: "POST", body: { p_pack_id: Number(id) } }); } catch (err) {}
      },
      /** Every pack, newest change first. Pass a username to get only that person's packs. */
      async list({ username, limit = 60 } = {}) {
        let filter = "";
        if (username) {
          const rows = await call(`/rest/v1/profiles?username=eq.${encodeURIComponent(username)}&select=id`).catch(() => []);
          if (!rows.length) return [];
          filter = `&user_id=eq.${rows[0].id}`;
        }
        return Store.packs._fetch(`${filter}&order=updated_at.desc&limit=${Math.min(200, limit)}`);
      },
      async mine() {
        const user = requireUser(await currentUser());
        return Store.packs._fetch(`&user_id=eq.${user.id}&order=updated_at.desc`);
      },
      async get(id) {
        if (!/^\d+$/.test(String(id || ""))) return null;
        return (await Store.packs._fetch(`&id=eq.${id}`))[0] || null;
      },
      _error(err) {
        const m = err.message || "";
        if (/PACK_LIMIT/.test(m)) return new Error("You can have up to 30 packs.");
        if (/PACK_FULL/.test(m)) return new Error("A pack holds up to 60 emojis.");
        if (/BAD_NAME/.test(m)) return new Error("Give the pack a name.");
        if (err.status === 404) return Object.assign(new Error("Packs are not set up in the database yet. Run supabase/packs.sql in the Supabase SQL Editor."), { setup: true });
        return err;
      },
      async create(name, emojiIds = []) {
        const user = requireUser(await currentUser());
        let pack;
        try {
          const rows = await call("/rest/v1/packs", { method: "POST", token: user.token, headers: { Prefer: "return=representation" }, body: { name: String(name || "").trim().slice(0, 40) || "My pack", user_id: user.id } });
          pack = rows[0];
        } catch (err) { throw Store.packs._error(err); }
        const ids = [...new Set(emojiIds.map(String).filter((x) => /^\d+$/.test(x)))].slice(0, 60);
        if (ids.length) {
          await call("/rest/v1/pack_emojis?on_conflict=pack_id,emoji_id", {
            method: "POST", token: user.token, headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
            body: ids.map((e) => ({ pack_id: pack.id, emoji_id: Number(e) })),
          }).catch((err) => { throw Store.packs._error(err); });
        }
        return String(pack.id);
      },
      async rename(id, name) {
        const user = requireUser(await currentUser());
        await call(`/rest/v1/packs?id=eq.${id}`, { method: "PATCH", token: user.token, headers: { Prefer: "return=minimal" }, body: { name: String(name || "").trim().slice(0, 40) } }).catch((err) => { throw Store.packs._error(err); });
      },
      async remove(id) {
        const user = requireUser(await currentUser());
        await call(`/rest/v1/packs?id=eq.${id}`, { method: "DELETE", token: user.token }).catch((err) => { throw Store.packs._error(err); });
      },
      async add(id, emojiId) {
        const user = requireUser(await currentUser());
        await call("/rest/v1/pack_emojis?on_conflict=pack_id,emoji_id", {
          method: "POST", token: user.token, headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: { pack_id: Number(id), emoji_id: Number(emojiId) },
        }).catch((err) => { throw Store.packs._error(err); });
      },
      async removeEmoji(id, emojiId) {
        const user = requireUser(await currentUser());
        await call(`/rest/v1/pack_emojis?pack_id=eq.${id}&emoji_id=eq.${emojiId}`, { method: "DELETE", token: user.token }).catch((err) => { throw Store.packs._error(err); });
      },
    },

    async upload({ file, name, tags }) {
      const user = requireUser(await currentUser());
      const allowed = await Store.allowedTags();
      name = normalizeName(name);
      tags = normalizeTags(tags, allowed);
      if (name.length < 2) throw fail("Give it a name of at least 2 characters.", "name");
      if (tags.length === 0) throw fail("Pick at least one tag so people can find it.", "tags");
      if (!file) throw fail("Choose an image to upload.", "file");
      if (file.size > MAX_BYTES) throw fail("That file is over 512 KB.", "file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const kind = sniff(bytes);
      if (!kind) throw fail("Use a PNG, GIF or WebP image.", "file");

      const path = `${user.id}/${uuid()}.${kind.ext}`;
      await call(`/storage/v1/object/emojis/${path}`, {
        method: "POST", token: user.token, raw: bytes, headers: { "Content-Type": kind.mime, "x-upsert": "false" },
      });
      try {
        await call("/rest/v1/emojis", {
          method: "POST", token: user.token, headers: { Prefer: "return=minimal" },
          body: { name, tags, image_path: path, user_id: user.id },
        });
      } catch (err) {
        await call(`/storage/v1/object/emojis/${path}`, { method: "DELETE", token: user.token }).catch(() => {});
        if (/PENDING_LIMIT/.test(err.message)) throw new Error("You have 20 emojis waiting for review. Wait for those first.");
        if (/BAD_TAG/.test(err.message)) throw fail("One of the tags is not in the allowed list.", "tags");
        throw err;
      }
    },

    async queue() {
      const user = requireStaff(await currentUser());
      const rows = await fetchEmojis((c) => `/rest/v1/emojis?status=eq.pending&select=${c}&order=created_at.asc`, { token: user.token });
      return rows.map(toEmoji);
    },

    /**
     * The special emojis of the advent calendar, each with its door (1 to 24) and release time.
     * Everyone only gets the released ones from the database. Administrators also get the ones that are still waiting.
     * setup is true when the database update (supabase/advent.sql) has not been run yet.
     */
    /** Badges per lower-case username: { name: ["staff", "topcreator", "christmas"] }. Columns that do not exist yet are skipped. */
    async badges() {
      const out = {};
      for (const [kind, col] of [["staff", "is_staff"], ["topcreator", "is_top_creator"], ["christmas", "is_christmas"]]) {
        try { (await call(`/rest/v1/profiles?${col}=eq.true&select=username`)).forEach((r) => { const k = String(r.username).toLowerCase(); (out[k] = out[k] || []).push(kind); }); } catch (err) {}
      }
      return out;
    },

    async setBadge(username, kind, value) {
      const user = await currentUser();
      if (!requireUser(user).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
      try { await call("/rest/v1/rpc/set_badge", { method: "POST", token: user.token, body: { p_username: username, p_badge: kind, p_value: !!value } }); }
      catch (err) { throw new Error("Run supabase/top-creator-badge.sql in the Supabase SQL Editor first."); }
    },

    /** Tells the database that this browser visited today. At most one call a day per browser, never blocks anything. */
    async recordVisit() {
      try {
        const day = new Date().toISOString().slice(0, 10);
        if (localStorage.getItem("rootemojis.visit") === day) return;
        await call("/rest/v1/rpc/record_visit", { method: "POST", body: {} });
        localStorage.setItem("rootemojis.visit", day);
      } catch (err) {}
    },

    /** Numbers for the Staff page (administrators only). */
    async staffStats(range = "all") {
      const user = await currentUser();
      if (!requireUser(user).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
      try { return await call("/rest/v1/rpc/staff_stats", { method: "POST", token: user.token, body: { p_range: range } }); }
      catch (err) { throw new Error("Run supabase/stats-ranges.sql in the Supabase SQL Editor first."); }
    },

    /** All numbers of the Staff page for a range (all, 7d, today). */
    async staffOverview(range = "all") {
      const user = await currentUser();
      if (!requireUser(user).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
      try { return await call("/rest/v1/rpc/staff_overview", { method: "POST", token: user.token, body: { p_range: range } }); }
      catch (err) { throw new Error("Run supabase/stats-more.sql in the Supabase SQL Editor first."); }
    },

    /** Visitors and downloads per day for the last days. */
    async staffDaily(days = 30) {
      const user = await currentUser();
      if (!requireUser(user).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
      try { return await call("/rest/v1/rpc/staff_daily", { method: "POST", token: user.token, body: { p_days: days } }); }
      catch (err) { throw new Error("Run supabase/stats-more.sql in the Supabase SQL Editor first."); }
    },

    /** Who found how many gifts (staff only). */
    async staffGiftStats() {
      const user = await currentUser();
      if (!requireUser(user).canStaff) throw Object.assign(new Error("Only staff can do that."), { status: 403 });
      try { return await call("/rest/v1/rpc/staff_gift_stats", { method: "POST", token: user.token, body: {} }); }
      catch (err) { throw new Error("Run supabase/stats-ranges.sql in the Supabase SQL Editor first."); }
    },

    /** The most downloaded emojis of the last hours: [{ id, name, downloads }]. null when supabase/trending.sql has not been run. */
    async trending(limit = 5, hours = 24) {
      try {
        const list = await call("/rest/v1/rpc/trending_emojis", { method: "POST", body: { p_hours: hours, p_limit: limit } });
        return Array.isArray(list) ? list : null;
      } catch (err) { return null; }
    },

    /** Creators whose emojis were downloaded the most lately: [{ userId, downloads }]. Null when supabase/trending-creators.sql has not been run. */
    async trendingCreators(limit = 10, hours = 24) {
      try {
        const list = await call("/rest/v1/rpc/trending_creators", { method: "POST", body: { p_hours: hours, p_limit: limit } });
        return Array.isArray(list) ? list.map((r) => ({ userId: r.user_id, downloads: Number(r.downloads) || 0 })) : null;
      } catch (err) { return null; }
    },

    /** The best Higher or Lower players: [{ username, best, avatar_path }]. null when supabase/game.sql has not been run. */
    async gameTop(limit = 5) {
      try {
        const list = await call("/rest/v1/rpc/game_top", { method: "POST", body: { p_limit: limit } });
        return Array.isArray(list) ? list.map((r) => ({ username: r.username, best: r.best, avatar: avatarUrl(r.avatar_path) })) : null;
      } catch (err) { return null; }
    },
    /** Your own best score and place, or null (not logged in, or not set up). */
    async gameMe() {
      try {
        const user = await currentUser();
        if (!user) return null;
        return (await call("/rest/v1/rpc/game_me", { method: "POST", token: user.token, body: {} })) || null;
      } catch (err) { return null; }
    },
    /** Saves a finished game for the logged in person. Returns the best score, or null. */
    async gameSubmit(streak) {
      try {
        const user = await currentUser();
        if (!user) return null;
        return await call("/rest/v1/rpc/submit_game_score", { method: "POST", token: user.token, body: { p_streak: streak } });
      } catch (err) { return null; }
    },

    /** The gifts this account has found, so every device shows the same ones. null when that cannot be read. */
    async myGifts() {
      try {
        const user = await currentUser();
        if (!user) return null;
        const list = await call("/rest/v1/rpc/my_gifts", { method: "POST", token: user.token, body: {} });
        return Array.isArray(list) ? list : null;
      } catch (err) { return null; }
    },

    /** Tells the database that this person found a gift. Quiet when it does not work. */
    async recordGift(id) {
      try {
        const user = await currentUser();
        if (!user) return false;
        await call("/rest/v1/rpc/record_gift", { method: "POST", token: user.token, body: { p_gift: id } });
        return true;
      } catch (err) { return false; }
    },

    /** The reward for the gift hunt: the Christmas badge for the logged in person. */
    async claimChristmasBadge() {
      const user = requireUser(await currentUser());
      await call("/rest/v1/rpc/claim_christmas_badge", { method: "POST", token: user.token, body: {} });
    },

    async advent() {
      const user = await currentUser().catch(() => null);
      try {
        const rows = await fetchEmojis((c) => `/rest/v1/emojis?status=eq.approved&advent_day=not.is.null&select=${c}&order=advent_day.asc`, { token: user?.token });
        return { setup: false, emojis: rows.map(toEmoji).filter((e) => e.adventDay), admin: !!user?.isAdmin };
      } catch (err) {
        return { setup: true, emojis: [], admin: !!user?.isAdmin };
      }
    },

    async review(id, { decision, name, tags, reason, adventDay }) {
      const user = requireStaff(await currentUser());
      let patch;
      if (decision === "approve") {
        const n = normalizeName(name || "");
        const t = normalizeTags(tags || [], await Store.allowedTags());
        if (n.length < 2 || t.length === 0) throw new Error("An approved emoji needs a name and at least one tag.");
        patch = { status: "approved", name: n, tags: t, reason: null, reviewed_at: new Date().toISOString() };
        const day = Number(adventDay) || 0;
        if (day >= 1 && day <= 24) {
          // The door opens at midnight in Germany on that day of December.
          const now = new Date(), year = now.getMonth() === 0 && now.getDate() <= 6 ? now.getFullYear() - 1 : now.getFullYear();
          patch.advent_day = day;
          patch.release_at = `${year}-12-${String(day).padStart(2, "0")}T00:00:00+01:00`;
        } else if (adventDay === "") {
          patch.advent_day = null;
          patch.release_at = null;
        }
      } else if (decision === "decline") {
        patch = { status: "declined", reason: String(reason || "").trim().slice(0, 200) || null, reviewed_at: new Date().toISOString() };
      } else {
        throw new Error("Unknown decision.");
      }
      const rows = await call(`/rest/v1/emojis?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH", token: user.token, headers: { Prefer: "return=representation" }, body: patch,
      });
      if (!rows.length) throw new Error("Unknown emoji.");
      approvedCache = null;
    },
    /* ---------- setup contest (hidden page setupcontest.html, supabase/setup-contest.sql) ---------- */
    contest: {
      async load() {
        const user = await currentUser().catch(() => null);
        let entries, results, state;
        try {
          [entries, results, state] = await Promise.all([
            call("/rest/v1/contest_entries?select=id,title,author,image_path,created_at&order=created_at.asc"),
            user?.isAdmin ? call("/rest/v1/rpc/contest_results", { method: "POST", token: user.token, body: {} }) : Promise.resolve([]),
            call("/rest/v1/contest_state?select=open"),
          ]);
        } catch (err) {
          return { setup: true, entries: [], open: false, user: publicUser(user), jury: false };
        }
        let mine = {}, jury = false;
        if (user) {
          const votes = await call(`/rest/v1/contest_votes?user_id=eq.${user.id}&select=entry_id,score`, { token: user.token }).catch(() => []);
          votes.forEach((v) => { mine[v.entry_id] = v.score; });
          jury = (await call(`/rest/v1/contest_jury?user_id=eq.${user.id}&select=user_id`, { token: user.token }).catch(() => [])).length > 0;
        }
        const res = new Map(results.map((r) => [r.entry_id, r]));
        return {
          setup: false, open: state[0]?.open !== false, jury, user: publicUser(user),
          entries: entries.map((e) => {
            const r = res.get(e.id) || {};
            return { id: e.id, title: e.title, author: e.author || "", src: /^contest\//.test(e.image_path) ? e.image_path : `${URL_}/storage/v1/object/public/contest/${e.image_path}`, path: e.image_path,
              votes: r.votes || 0, juryVotes: r.jury_votes || 0, publicAvg: r.public_avg, juryAvg: r.jury_avg, score: r.score, mine: mine[e.id] || 0 };
          }),
        };
      },
      async vote(entryId, score) {
        const user = requireUser(await currentUser());
        try { await call("/rest/v1/rpc/contest_vote", { method: "POST", token: user.token, body: { p_entry: entryId, p_score: score } }); }
        catch (err) {
          if (/CLOSED/.test(err.message)) throw new Error("Voting is closed.");
          throw err;
        }
      },
      /** Removes the rating of one entry, or all own ratings when no id is given. */
      async unvote(entryId) {
        const user = requireUser(await currentUser());
        try { await call("/rest/v1/rpc/contest_unvote", { method: "POST", token: user.token, body: entryId ? { p_entry: entryId } : {} }); }
        catch (err) {
          if (/CLOSED/.test(err.message)) throw new Error("Voting is closed.");
          throw new Error("Run supabase/contest-unvote.sql in the Supabase SQL Editor first.");
        }
      },
      async add({ title, author, file }) {
        const user = await currentUser();
        if (!requireUser(user).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
        title = String(title || "").trim().slice(0, 60);
        if (!title) throw fail("Give the setup a title.", "title");
        if (!file) throw fail("Choose an image.", "file");
        if (file.size > 4 * 1024 * 1024) throw fail("That file is over 4 MB.", "file");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const kind = sniff(bytes) || (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? { mime: "image/jpeg", ext: "jpg" } : null);
        if (!kind) throw fail("Use a PNG, JPG, GIF or WebP image.", "file");
        const path = `${uuid()}.${kind.ext}`;
        await call(`/storage/v1/object/contest/${path}`, { method: "POST", token: user.token, raw: bytes, headers: { "Content-Type": kind.mime, "x-upsert": "false" } });
        try {
          await call("/rest/v1/contest_entries", { method: "POST", token: user.token, headers: { Prefer: "return=minimal" }, body: { title, author: String(author || "").trim().slice(0, 40) || null, image_path: path } });
        } catch (err) {
          await call(`/storage/v1/object/contest/${path}`, { method: "DELETE", token: user.token }).catch(() => {});
          throw err;
        }
      },
      async remove(id) {
        const user = await currentUser();
        if (!requireUser(user).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
        const rows = await call(`/rest/v1/contest_entries?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", token: user.token, headers: { Prefer: "return=representation" } });
        for (const r of rows || []) if (!/^contest\//.test(r.image_path)) await call(`/storage/v1/object/contest/${r.image_path}`, { method: "DELETE", token: user.token }).catch(() => {});
      },
      async setOpen(open) {
        const user = await currentUser();
        if (!requireUser(user).isAdmin) throw Object.assign(new Error("Only administrators can do that."), { status: 403 });
        await call("/rest/v1/contest_state?id=eq.true", { method: "PATCH", token: user.token, body: { open: !!open } });
      },
      async juryList() {
        const user = requireUser(await currentUser());
        return (await call("/rest/v1/rpc/contest_jury_list", { method: "POST", token: user.token, body: {} })).map((r) => r.username);
      },
      async setJury(username, value) {
        const user = requireUser(await currentUser());
        try { await call("/rest/v1/rpc/contest_set_jury", { method: "POST", token: user.token, body: { p_username: String(username).trim(), p_value: !!value } }); }
        catch (err) {
          if (/NO_USER/.test(err.message)) throw new Error("No user with that name.");
          throw err;
        }
      },
    },
  };

  window.StoreSupabase = Store;
})();
