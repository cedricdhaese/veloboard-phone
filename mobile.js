"use strict";
// Veloboard phone layer. Loaded before app.js/pages.js (the same files the PC uses).
// * Answers the pages' /api/... requests from the encrypted snapshot your PC publishes to GitHub.
// * Read-only: changes are made on the PC and reach the phone with its next publish.
// * Phone layout: drawer menu, refresh button, "copy from ..." line, installable app (service worker).
(function () {
  const CATS = ["outdoor", "virtual", "indoor", "other"];
  const KEY_LS = "vb-key", MAN_LS = "vb-manifest";
  const realFetch = window.fetch.bind(window);
  const enc = new TextEncoder();
  const S = { cfg: null, key: null, manifest: null, files: new Map(), ready: null, readyResolve: null, checking: null };
  S.ready = new Promise((res) => (S.readyResolve = res));
  window.VB_MOBILE = true;
  if (!sessionStorage.getItem("cd-plan-view") && matchMedia("(max-width: 1000px)").matches) sessionStorage.setItem("cd-plan-view", "week");
  document.documentElement.classList.add("vb-mobile");

  // ------------------------------------------------------------ bytes and crypto
  const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const toB64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  async function keyCheck(raw) {
    const msg = new Uint8Array([...enc.encode("veloboard-key-check"), ...raw]);
    return hex(await crypto.subtle.digest("SHA-256", msg)).slice(0, 16);
  }
  async function deriveKey(pass, meta) {
    const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64u(meta.salt), iterations: meta.iterations }, base, 256);
    return new Uint8Array(bits);
  }
  async function unseal(name, buf) {
    const b = new Uint8Array(buf);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12), additionalData: enc.encode(name) }, S.key, b.slice(12));
    const stream = new Blob([pt]).stream().pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(stream).text());
  }

  // ------------------------------------------------------------ where the data lives
  async function config() {
    if (S.cfg) return S.cfg;
    const c = await (await realFetch("config.json", { cache: "no-cache" })).json();
    const gh = `https://api.github.com/repos/${c.owner}/${c.repo}/contents`;
    c.apiFile = c.api_base ? ((f) => `${c.api_base}/${f}`) : ((f) => `${gh}/${f}?ref=${c.branch}`);
    c.rawFile = c.raw_base ? ((f) => `${c.raw_base}/${f}`) : ((f) => `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${f}`);
    return (S.cfg = c);
  }
  /** Small, always-fresh files (manifest, meta): GitHub API first (no CDN delay), raw as fallback. */
  async function fetchFresh(f) {
    const c = await config();
    try {
      const r = await realFetch(c.apiFile(f), { cache: "no-store", headers: { Accept: "application/vnd.github.raw" } });
      if (r.ok) return r.arrayBuffer();
    } catch (e) { /* offline or rate limited: try raw */ }
    const r = await realFetch(c.rawFile(f) + `?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  }
  /** Data files never change once written (a change gets a new name): cached for good. */
  async function fetchData(f) {
    const c = await config();
    for (let i = 0; i < 3; i++) {
      try {
        const r = await realFetch(c.rawFile(f));
        if (r.ok) {
          if (!navigator.serviceWorker?.controller && "caches" in window) {   // first start: keep it for offline use
            const copy = r.clone(); caches.open("vb-data").then((cache) => cache.put(c.rawFile(f), copy)).catch(() => {});
          }
          return r.arrayBuffer();
        }
      } catch (e) { if (i === 2) throw e; }
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));   // just published: CDN not there yet
    }
    const r = await realFetch(c.apiFile(f), { headers: { Accept: "application/vnd.github.raw" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  }

  // ------------------------------------------------------------ snapshot
  async function loadManifest({ offlineOk = true } = {}) {
    let buf = null;
    try { buf = await fetchFresh("m.bin"); localStorage.setItem(MAN_LS, toB64u(buf)); }
    catch (e) {
      if (!offlineOk || !localStorage.getItem(MAN_LS)) throw e;
      buf = b64u(localStorage.getItem(MAN_LS)).buffer;
      S.offline = true;
    }
    return unseal("manifest", buf);
  }
  async function file(name) {
    const m = S.manifest, ent = m && m.files[name];
    if (!ent) return null;
    const k = `${name}@${ent.f}`;
    if (!S.files.has(k)) S.files.set(k, fetchData(ent.f).then((buf) => unseal(name, buf)).catch((e) => { S.files.delete(k); throw e; }));
    return S.files.get(k);
  }
  async function pruneCache() {
    if (!("caches" in window)) return;
    const keep = new Set(Object.values(S.manifest.files).map((x) => x.f));
    try {
      const c = await caches.open("vb-data");
      for (const req of await c.keys()) { const f = new URL(req.url).pathname.split("/").slice(-2).join("/"); if (!keep.has(f)) c.delete(req); }
    } catch (e) { /* not important */ }
  }
  /** Look for a newer copy. Returns true when one was loaded. */
  async function checkUpdate() {
    if (S.checking) return S.checking;
    S.checking = (async () => {
      try {
        const m = await loadManifest({ offlineOk: false });
        S.offline = false;
        const changed = !S.manifest || m.published_at !== S.manifest.published_at;
        if (changed) { S.manifest = m; pruneCache(); }
        paintStatus();
        return changed;
      } catch (e) { S.offline = true; paintStatus(); return false; }
      finally { setTimeout(() => (S.checking = null), 0); }
    })();
    return S.checking;
  }

  // ------------------------------------------------------------ the API, answered locally
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
  const fail = (status, msg) => new Response(msg, { status, headers: { "Content-Type": "text/plain" } });
  const catsKey = (q) => { const want = (q.get("categories") || CATS.join(",")).split(","); const c = CATS.filter((x) => want.includes(x)); return (c.length ? c : CATS).join(","); };
  const isoUTC = (d) => d.toISOString().slice(0, 10);
  const parseD = (s) => new Date(s + "T00:00:00Z");
  const addD = (d, n) => new Date(d.getTime() + n * 86400000);
  const mondayOf = (d) => addD(d, -((d.getUTCDay() + 6) % 7));

  function planSlice(all, start, end) {
    const days = new Map(all.days.map((d) => [d.date, d])), weeks = new Map(all.weeks.map((w) => [w.week_start, w]));
    const a = parseD(start), b = parseD(end), outDays = [], outWeeks = [];
    for (let d = a; d <= b; d = addD(d, 1)) { const k = isoUTC(d); outDays.push(days.get(k) || { date: k, workouts: [], unplanned: [] }); }
    for (let w = mondayOf(a); w <= b; w = addD(w, 7)) {
      const k = isoUTC(w);
      outWeeks.push(weeks.get(k) || { week_start: k, phase: null, focus: null, planned_h: 0, done_h: 0, ridden_h: 0, completion: null,
        sessions: 0, sessions_done: 0, tss_planned_est: 0, tss_actual: 0 });
    }
    return { start, end, today: all.today, days: outDays, weeks: outWeeks, zone_names: all.zone_names };
  }
  /** Same as the PC's insights.power_curve: best per duration over the rides in [a, b]. */
  function powerCurve(rows, durations, a, b) {
    const inR = rows.filter((r) => a <= r.date && r.date <= b);
    return durations.map((d) => {
      let best = null;
      for (const r of inR) { const v = r.best ? r.best[String(d)] : null; if (v != null && (!best || v > best[0])) best = [v, r]; }
      if (!best) return { duration_s: d, watts: null, wkg: null, date: null, ride: null, id: null };
      const [v, r] = best;
      return { duration_s: d, watts: v, wkg: r.weight_kg ? v / r.weight_kg : null, date: r.date, ride: r.name, id: r.id };
    });
  }

  const READ_ONLY_MSG = "This phone app is view-only. Make the change in Veloboard on your PC: it reaches your phone within about a minute.";

  async function answer(url, opts) {
    const method = ((opts && opts.method) || "GET").toUpperCase();
    const path = url.pathname.replace(/^.*?\/api\//, ""), q = url.searchParams;
    if (method === "POST" && path === "sync") {           // the "Refresh" button
      const changed = await checkUpdate();
      if (S.silent) S.silent = false; else toast(S.offline ? "Offline: showing the last copy on this phone." : changed ? "Updated with the newest copy from your PC." : "You have the newest copy from your PC.");
      return json({ started: true });
    }
    if (method !== "GET") return fail(403, READ_ONLY_MSG);
    await S.ready;
    const core = await file("core");
    if (path === "health") return json({ ok: true });
    if (path === "sync/status") return json({ ...core["sync/status"], running: false, message: null });
    if (["settings", "athlete", "records", "goals", "plan/templates", "plan/summary"].includes(path)) return json(core[path]);
    if (path === "progress") {
      const d = core[`progress?weeks=${q.get("weeks") || 8}`];
      return d ? json(d) : fail(404, "Progress reaches this phone with the next publish from your PC.");
    }
    if (path === "plan") return json(planSlice(core["plan/all"], q.get("start"), q.get("end")));
    let m;
    if ((m = path.match(/^plan\/workout\/(\d+)$/))) {
      const w = (await file("workouts"))[m[1]];
      return w ? json(w) : fail(404, "This session is not in the phone copy yet.");
    }
    if ((m = path.match(/^activities\/(\d+)\/analysis$/))) {
      const d = await file(`ride/${m[1]}`);
      return d ? json(d) : fail(404, "This ride is not in the phone copy yet (it arrives with the next publish from your PC).");
    }
    const scopeKey = { overview: () => `overview?range=${q.get("range")}&bucket=${q.get("bucket")}`, rides: () => `rides?range=${q.get("range")}`,
      explorer: () => `explorer?range=${q.get("range")}`, power: () => `power?range=${q.get("range")}`, load: () => `load?range=${q.get("range")}`,
      zones: () => `zones?kind=${q.get("kind")}&range=${q.get("range")}` }[path];
    if (scopeKey) {
      const cats = catsKey(q), scope = await file(`scope/${cats}`);
      const d = scope && scope[scopeKey()];
      if (!d) return fail(404, "Not in the phone copy.");
      if (path === "power" && q.get("compare_start") && q.get("compare_end")) {
        const rows = scope["rides?range=all"].rides, a = q.get("compare_start"), b = q.get("compare_end");
        return json({ ...d, curve_compare: powerCurve(rows, d.curve.map((p) => p.duration_s), a, b), compare: { start: a, end: b } });
      }
      return json(d);
    }
    if (/\.csv$/.test(path)) return fail(403, "CSV downloads are only on the PC.");
    return fail(404, "Not available in the phone app.");
  }

  window.fetch = function (input, opts) {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.origin === location.origin && /\/api\//.test(url.pathname)) {
      return answer(url, opts).catch((e) => fail(503, `Could not read the phone copy (${e.message}). Check your internet connection and tap Refresh.`));
    }
    return realFetch(input, opts);
  };

  // ------------------------------------------------------------ unlock
  async function start() {
    const h = location.hash.match(/[#&]k=([A-Za-z0-9_-]{43})/);
    if (h) {                                               // scanned the QR code on the PC
      localStorage.setItem(KEY_LS, h[1]);
      history.replaceState(null, "", location.pathname + location.search + "#progress");
    }
    const stored = localStorage.getItem(KEY_LS);
    if (stored) {
      try { await useKey(b64u(stored)); return; }
      catch (e) {
        if (e.name !== "OperationError") { showLock(`Could not load your data: ${e.message}. Check the internet connection.`, true); return; }
        localStorage.removeItem(KEY_LS);                   // passphrase changed on the PC
        showLock("Your passphrase was changed on the PC. Enter the new one.");
        return;
      }
    }
    showLock();
  }
  async function useKey(raw) {
    S.key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    S.manifest = await loadManifest();
    hideLock();
    S.readyResolve();
    paintStatus();
    pruneCache();
  }
  function showLock(msg, retryOnly = false) {
    let ov = document.getElementById("vb-lock");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "vb-lock";
      ov.innerHTML = `<form class="vb-lock-card"><img src="assets/veloboard-icon-256.png" alt="" width="64" height="64">
        <h1>Veloboard</h1><p class="muted">Your rides are stored encrypted. Enter the passphrase you chose in Veloboard on your PC
        (Settings › Phone app), or scan the QR code shown there.</p>
        <input type="password" id="vb-pass" autocomplete="current-password" placeholder="Passphrase" aria-label="Passphrase">
        <button type="submit" class="primary" id="vb-unlock">Unlock</button><p class="vb-lock-msg" role="alert"></p></form>`;
      document.body.append(ov);
      ov.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const msgEl = ov.querySelector(".vb-lock-msg"), btn = ov.querySelector("#vb-unlock");
        if (retryOnly) { location.reload(); return; }
        btn.disabled = true; msgEl.textContent = "Unlocking…";
        try {
          const meta = JSON.parse(new TextDecoder().decode(await fetchFresh("meta.json")));
          const raw = await deriveKey(ov.querySelector("#vb-pass").value, meta);
          if ((await keyCheck(raw)) !== meta.check) { msgEl.textContent = "Wrong passphrase."; return; }
          await useKey(raw);
          localStorage.setItem(KEY_LS, toB64u(raw));
        } catch (err) { msgEl.textContent = `Could not unlock: ${err.message}. Check the internet connection.`; }
        finally { btn.disabled = false; }
      });
    }
    ov.querySelector(".vb-lock-msg").textContent = msg || "";
    ov.querySelector("#vb-pass").hidden = retryOnly;
    ov.querySelector("#vb-unlock").textContent = retryOnly ? "Try again" : "Unlock";
    ov.hidden = false;
  }
  function hideLock() { const ov = document.getElementById("vb-lock"); if (ov) ov.hidden = true; }

  // ------------------------------------------------------------ phone chrome
  function toast(msg) {
    const t = document.getElementById("error");
    if (!t) return;
    t.textContent = msg; t.hidden = false; t.classList.add("vb-info");
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; t.classList.remove("vb-info"); }, 3500);
  }
  function paintStatus() {
    const el = document.getElementById("vb-copy");
    if (!el || !S.manifest) return;
    const when = new Date(S.manifest.published_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    el.textContent = `Copy from ${when}${S.offline ? " · offline" : ""}`;
  }

  const EDIT_BUTTONS = new Set(["Add FTP", "Add weight", "Save", "Delete", "Add goal", "Add session", "Import Excel plan",
    "Remove all sessions", "Save notes", "Edit workout", "Move", "Copy", "Save week", "+ Add", "+", "Cancel"]);
  /** Hide or lock every control that would change data (the PC is where changes are made). */
  function lockEdits(root) {
    root.querySelectorAll("button").forEach((b) => {
      if (b.dataset.vbChecked) return;
      b.dataset.vbChecked = "1";
      if (EDIT_BUTTONS.has(b.textContent.trim()) || b.classList.contains("cal-add")) b.classList.add("vb-hide");
    });
    root.querySelectorAll('a[href^="/api/"]').forEach((a) => a.classList.add("vb-hide"));
    ["#act-cat", "#act-ex", "#g-kind"].forEach((sel) => { const x = root.querySelector(sel); const c = x && x.closest(".card"); if (c) c.classList.add("vb-hide"); });
    const page = (location.hash || "#progress").slice(1).split("/")[0];
    const scopes = [...root.querySelectorAll("dialog")];
    if (page === "settings") scopes.push(document.getElementById("page-dynamic"));
    scopes.forEach((s) => s && s.querySelectorAll("input, select, textarea").forEach((x) => {
      if (x.type === "search") return;
      x.disabled = true;
      if (x.type === "date" || x.closest(".form-row")?.querySelector(".vb-hide")) x.closest(".form-row")?.classList.add("vb-hide");
    }));
    root.querySelectorAll('.weekview .toolbar input[placeholder^="Phase"], .weekview .toolbar input[placeholder^="Focus"]').forEach((x) => x.classList.add("vb-hide"));
  }

  function chrome() {
    const top = document.querySelector(".topbar"), sync = document.getElementById("sync-btn");
    if (sync) { sync.textContent = "Refresh"; sync.title = "Look for a newer copy from your PC"; }
    const copy = document.createElement("span");
    copy.id = "vb-copy"; copy.className = "muted vb-copy";
    document.querySelector(".topbar .titles")?.append(copy);
    const burger = document.createElement("button");
    burger.id = "vb-burger"; burger.type = "button"; burger.className = "ghost"; burger.setAttribute("aria-label", "Menu");
    burger.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    top && top.prepend(burger);
    const scrim = document.createElement("div"); scrim.id = "vb-scrim";
    document.body.append(scrim);
    const close = () => document.body.classList.remove("vb-nav-open");
    burger.addEventListener("click", () => document.body.classList.toggle("vb-nav-open"));
    scrim.addEventListener("click", close);
    document.querySelector(".sidebar")?.addEventListener("click", (e) => { if (e.target.closest("a")) close(); });
    window.addEventListener("hashchange", () => { close(); window.scrollTo(0, 0); });
    let queued = false;
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; lockEdits(document.body); }); } })
      .observe(document.body, { childList: true, subtree: true });
    lockEdits(document.body);
    paintStatus();
    document.addEventListener("visibilitychange", async () => {   // back to the app: newer copy?
      if (document.visibilityState === "visible" && S.manifest && (await checkUpdate())) {
        toast("Updated with the newest copy from your PC.");
        reloadPage();
      }
    });
  }
  function reloadPage() {
    // the same path the Sync button takes on the PC: reloads the current page's data
    const b = document.getElementById("sync-btn");
    if (b) { S.silent = true; b.click(); }
  }

  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  document.addEventListener("DOMContentLoaded", () => { chrome(); start(); });
  window.VB = { checkUpdate, state: S };
})();
