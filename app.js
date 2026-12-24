"use strict";
// Cycling Dashboard frontend (Phase 3: navigation + Overview). Vanilla JS + Plotly.

const CATS = ["outdoor", "virtual", "indoor", "other"];
const CAT_LABEL = { outdoor: "Outdoor", virtual: "Virtual", indoor: "Indoor", other: "Other" };
const SOURCE_LABEL = { garmin: "Garmin", calculated: "Calculated", manual: "Manual", estimated: "Estimated" };
const RANGE_LABEL = { "7d": "7 days", "30d": "30 days", "90d": "90 days", "6m": "6 months", "1y": "year", ytd: "", all: "" };
const PAGES = {
  overview: "Overview",
};

const state = {
  range: localStorage.getItem("cd-range") || "90d",
  bucket: localStorage.getItem("cd-bucket") || "week",
  cats: new Set(JSON.parse(localStorage.getItem("cd-cats") || JSON.stringify(CATS))),
  views: { distance: "period", hours: "period", elevation: "period", distribution: "distance_km", calendar: "distance_km" },
  data: null,
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (v, d = 0) => v == null ? "N/A" : v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });

// ---------------------------------------------------------------- formatting
function fmtValue(k) {
  const v = k.value;
  if (v == null) return "N/A";
  if (k.key === "hours") { const h = Math.floor(v); return `${h}<small>h</small> ${String(Math.round((v - h) * 60)).padStart(2, "0")}<small>m</small>`; }
  const digits = { avg_distance_km: 1, avg_speed_kmh: 1, vo2max_est: 1 }[k.key] ?? 0;
  return `${fmt(v, digits)}<small>${esc(k.unit)}</small>`;
}
function fmtDate(iso) { return new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); }
function periodLabel(iso, bucket) {
  const d = new Date(iso + "T00:00:00");
  if (bucket === "year") return String(d.getFullYear());
  if (bucket === "month") return d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  if (bucket === "week") return "Week of " + d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

// ---------------------------------------------------------------- KPI cards
function renderKpis(d) {
  const wrap = $("#kpis");
  wrap.replaceChildren();
  const prevTxt = !d.range.previous ? "" : state.range === "ytd"
    ? `vs same period ${d.range.previous[0].slice(0, 4)}` : `vs previous ${RANGE_LABEL[state.range]}`;
  for (const k of d.kpis) {
    const el = document.createElement("div");
    el.className = "kpi";
    let delta = "";
    if (k.delta_pct != null && d.range.previous) {
      const pct = k.delta_pct * 100;
      const dir = Math.abs(pct) < 0.5 ? "flat" : pct > 0 ? "up" : "down";
      const cls = k.up_is_good == null || dir === "flat" ? "neutral" : (dir === "up") === k.up_is_good ? "up" : "down";
      const icon = dir === "flat" ? "■" : dir === "up" ? "▲" : "▼";
      delta = `<div class="delta ${cls}">${icon} ${pct > 0 ? "+" : ""}${fmt(pct, 0)}% <span class="muted">${prevTxt}</span></div>`;
    } else if (d.range.previous && k.value != null && k.key !== "vo2max_est") {
      delta = `<div class="delta neutral">No data ${prevTxt.replace(/^vs /, "in ")}</div>`;
    }
    el.dataset.key = k.key;
    el.innerHTML = `<div class="label"><span>${esc(k.label)}</span><span class="badge src-${esc(k.source)}">${SOURCE_LABEL[k.source]}</span></div>
      <div class="value">${fmtValue(k)}</div>${delta}${k.sub ? `<div class="sub">${esc(k.sub)}</div>` : ""}`;
    if (k.note) el.title = k.note;
    wrap.appendChild(el);
    if (window.VBCountUp) window.VBCountUp($(".value", el));
  }
}

// ---------------------------------------------------------------- Plotly helpers
function baseLayout(extra = {}) {
  const ink2 = css("--ink-2"), grid = css("--grid");
  return Object.assign({
    paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif', size: 12, color: ink2 },
    margin: { l: 48, r: 12, t: 8, b: 36 },
    xaxis: { gridcolor: grid, linecolor: css("--axis"), zeroline: false, showgrid: false, tickfont: { color: ink2 } },
    yaxis: { gridcolor: grid, gridwidth: 1, zeroline: false, linecolor: css("--axis"), rangemode: "tozero",
             tickfont: { color: ink2 }, separatethousands: true },
    legend: { orientation: "h", y: -0.18, x: 0, font: { color: css("--ink") } },
    hoverlabel: { bgcolor: css("--surface"), bordercolor: css("--border"), font: { color: css("--ink") } },
    modebar: { bgcolor: "rgba(0,0,0,0)", color: ink2, activecolor: css("--ink") },
    hovermode: "x unified", barmode: "stack", bargap: 0.35, barcornerradius: 4,
  }, extra);
}
const CONFIG = { displaylogo: false, responsive: true, modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
  toImageButtonOptions: { format: "png", scale: 2, filename: "cycling-dashboard" } };
const catColor = (c) => css(`--cat-${c}`);

function plot(card, traces, layout) {
  Plotly.react($(".plot", card), traces, layout, CONFIG);
}
function table(card, headers, rows) {
  const t = document.createElement("table");
  const tr = t.createTHead().insertRow();
  headers.forEach((h) => { const th = document.createElement("th"); th.textContent = h; tr.appendChild(th); });
  const tb = t.createTBody();
  rows.forEach((r) => { const row = tb.insertRow(); r.forEach((c) => { row.insertCell().textContent = c; }); });
  $(".table-wrap", card).replaceChildren(t);
}

// ---------------------------------------------------------------- charts
const UNITS = { distance_km: ["km", 0], hours: ["h", 1], elevation_m: ["m", 0], rides: ["", 0] };

const TICKFMT = { day: "%d %b", week: "%d %b", month: "%b %Y", year: "%Y" };
function dateAxis(bucket) { return { ...baseLayout().xaxis, type: "date", tickformat: TICKFMT[bucket], hoverformat: TICKFMT[bucket] }; }

function stackedPeriod(card, metric) {
  const s = state.data.series;
  const cats = state.data.categories.filter((c) => s.values[metric][c].some((v) => v > 0));
  const labels = s.periods.map((p) => periodLabel(p, s.bucket));
  const [u, dg] = UNITS[metric];
  const traces = cats.map((c) => ({
    type: "bar", name: CAT_LABEL[c], x: s.periods, y: s.values[metric][c], customdata: labels,
    marker: { color: catColor(c), line: { color: css("--surface"), width: 1 } },
    hovertemplate: `%{y:,.${dg}f} ${u}<extra>${CAT_LABEL[c]}</extra>`,
  }));
  plot(card, traces, baseLayout({ showlegend: cats.length > 1, legend: { ...baseLayout().legend, traceorder: "normal", y: -0.15 },
    xaxis: dateAxis(s.bucket) }));
  table(card, ["Period", ...cats.map((c) => CAT_LABEL[c]), "Total"], s.periods.map((p, i) => {
    const vals = cats.map((c) => s.values[metric][c][i]);
    return [labels[i], ...vals.map((v) => fmt(v, dg)), fmt(vals.reduce((a, b) => a + b, 0), dg)];
  }));
}

function cumulative(card, metric) {
  const s = state.data.series, cats = state.data.categories;
  const [u, dg] = UNITS[metric];
  let run = 0;
  const y = s.periods.map((_, i) => (run += cats.reduce((a, c) => a + s.values[metric][c][i], 0)));
  const x = s.periods;
  plot(card, [{ type: "scatter", mode: "lines", x, y, name: "Cumulative", line: { color: css("--accent"), width: 2, shape: "hv" },
    fill: "tozeroy", fillcolor: css("--accent") + "1a", hovertemplate: `%{y:,.${dg}f} ${u}<extra></extra>` }],
    baseLayout({ showlegend: false, xaxis: dateAxis(s.bucket) }));
  table(card, ["Period", `Cumulative (${u})`], x.map((p, i) => [periodLabel(p, s.bucket), fmt(y[i], dg)]));
}

function yoy(card) {
  const years = Object.keys(state.data.yoy);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const slots = ["--cat-outdoor", "--cat-virtual", "--cat-indoor", "--cat-other", "--s5", "--s6", "--s7", "--s8"];
  const shown = years.slice(-4); // at most 4 years: keeps every year distinguishable
  const traces = shown.map((y, i) => ({ type: "scatter", mode: "lines+markers", name: y, x: months,
    y: state.data.yoy[y].hours, line: { color: css(slots[i]), width: 2 }, marker: { size: 8, line: { color: css("--surface"), width: 2 } },
    hovertemplate: `%{y:.1f} h<extra>${y}</extra>` }));
  plot(card, traces, baseLayout({ showlegend: true, xaxis: { ...baseLayout().xaxis, type: "category" } }));
  table(card, ["Month", ...shown], months.map((m, i) => [m, ...shown.map((y) => fmt(state.data.yoy[y].hours[i], 1))]));
}

function donut(card) {
  const metric = state.views.distribution, dist = state.data.distribution, cats = state.data.categories.filter((c) => dist[c][metric] > 0);
  const [u, dg] = UNITS[metric];
  const vals = cats.map((c) => dist[c][metric]);
  const total = vals.reduce((a, b) => a + b, 0);
  plot(card, [{ type: "pie", hole: 0.62, labels: cats.map((c) => CAT_LABEL[c]), values: vals, sort: false,
    marker: { colors: cats.map(catColor), line: { color: css("--surface"), width: 2 } }, textinfo: "none",
    hovertemplate: `%{label}: %{value:,.${dg}f} ${u} (%{percent})<extra></extra>` }],
    baseLayout({ hovermode: "closest", showlegend: true, legend: { orientation: "v", x: 1, y: 0.5, font: { color: css("--ink") } },
      margin: { l: 10, r: 10, t: 10, b: 10 },
      annotations: [{ text: `<b>${fmt(total, dg)}</b><br>${u || "rides"}`, showarrow: false, font: { size: 16, color: css("--ink") } }] }));
  table(card, ["Type", `Amount (${u || "rides"})`, "Share"], cats.map((c, i) => [CAT_LABEL[c], fmt(vals[i], dg), fmt(vals[i] / total * 100, 0) + "%"]));
}

function calendar(card) {
  const metric = state.views.calendar, days = state.data.calendar;
  const [u, dg] = UNITS[metric];
  const weeks = [], z = [], text = [];
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  for (let i = 0; i < 7; i++) { z.push([]); text.push([]); }
  days.forEach((d, i) => {
    const w = Math.floor(i / 7), r = i % 7;
    if (r === 0) weeks.push(d.date);
    z[r][w] = d.rides ? d[metric] : null;
    text[r][w] = `${fmtDate(d.date)}<br>${d.rides ? `${fmt(d[metric], dg)} ${u} · ${d.names.map(esc).join(", ")}` : "No ride"}`;
  });
  const scale = [[0, css("--seq-1")], [0.25, css("--seq-2")], [0.5, css("--seq-3")], [0.75, css("--seq-4")], [1, css("--seq-5")]];
  plot(card, [{ type: "heatmap", x: weeks, y: wd, z, text, hoverinfo: "text", colorscale: scale, zmin: 0, xgap: 3, ygap: 3,
    hoverongaps: false, colorbar: { title: { text: u, side: "right" }, thickness: 10, outlinewidth: 0, tickfont: { color: css("--ink-2") } } }],
    baseLayout({ hovermode: "closest", margin: { l: 40, r: 10, t: 4, b: 30 },
      xaxis: { ...baseLayout().xaxis, type: "date", showgrid: false },
      yaxis: { autorange: "reversed", showgrid: false, tickfont: { color: css("--ink-2") }, fixedrange: true },
      plot_bgcolor: css("--seq-0") }));
  table(card, ["Date", "Rides", "Distance (km)", "Time (h)"], days.filter((d) => d.rides).reverse()
    .map((d) => [fmtDate(d.date), d.rides, fmt(d.distance_km, 1), fmt(d.hours, 2)]));
}

function renderChart(card) {
  const name = card.dataset.chart, v = state.views[name];
  if (name === "distance") v === "cumulative" ? cumulative(card, "distance_km") : stackedPeriod(card, "distance_km");
  if (name === "hours") v === "yoy" ? yoy(card) : stackedPeriod(card, "hours");
  if (name === "elevation") v === "cumulative" ? cumulative(card, "elevation_m") : stackedPeriod(card, "elevation_m");
  if (name === "rides") stackedPeriod(card, "rides");
  if (name === "distribution") donut(card);
  if (name === "calendar") calendar(card);
}
const renderCharts = () => $$(".card[data-chart]").forEach(renderChart);

// ---------------------------------------------------------------- data
async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
}
function showError(msg) { const t = $("#error"); t.textContent = msg; t.hidden = false; setTimeout(() => (t.hidden = true), 8000); }

async function loadOverview() {
  const cats = CATS.filter((c) => state.cats.has(c));
  $("#page-overview").classList.add("loading");
  try {
    const d = await api(`/api/overview?range=${state.range}&bucket=${state.bucket}&categories=${cats.join(",")}`);
    state.data = d;
    const prev = d.range.previous ? ` · compared with ${fmtDate(d.range.previous[0])} – ${fmtDate(d.range.previous[1])}` : "";
    $("#range-label").textContent = `${fmtDate(d.range.start)} – ${fmtDate(d.range.end)}${prev}`;
    if (state.page === "overview") $("#page-sub").textContent = $("#range-label").textContent;
    renderKpis(d);
    renderCharts();
  } catch (e) { showError("Could not load data. " + e.message); }
  finally { $("#page-overview").classList.remove("loading"); }
}

async function refreshSync() {
  try {
    const s = await api("/api/sync/status");
    const last = s.last_successful_sync ? new Date(s.last_successful_sync).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never";
    $("#sync-status").textContent = s.running ? (s.message || "Syncing…") : `Last sync: ${last}`;
    if (!s.running && s.last_run && s.last_run.status === "failed") $("#sync-status").textContent += " · last attempt failed";
    $("#sync-btn").disabled = s.running;
    return s;
  } catch (e) { $("#sync-status").textContent = "Sync status unavailable"; }
}
async function startSync() {
  try {
    await api("/api/sync?mode=incremental", { method: "POST" });
    $("#sync-btn").disabled = true;
    const poll = setInterval(async () => {
      const s = await refreshSync();
      if (s && !s.running) {
        clearInterval(poll);
        if (s.last_run && s.last_run.status === "failed") showError(s.last_run.error || "Sync failed");
        reload();
      }
    }, 2000);
  } catch (e) { showError(e.message); }
}

// ---------------------------------------------------------------- controls
function setSeg(id, v) { $$(`#${id} button`).forEach((b) => b.classList.toggle("on", b.dataset.v === v)); }
function syncControls() {
  setSeg("range", state.range); setSeg("bucket", state.bucket);
  $$("#cats button").forEach((b) => { b.classList.toggle("on", state.cats.has(b.dataset.v)); b.setAttribute("aria-pressed", state.cats.has(b.dataset.v)); });
  $$(".card[data-chart]").forEach((c) => $$("[data-view] button", c).forEach((b) => b.classList.toggle("on", b.dataset.v === state.views[c.dataset.chart])));
}
function bind() {
  $("#range").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (!v) return;
    state.range = v; localStorage.setItem("cd-range", v);
    if (v === "all" && state.bucket === "day") state.bucket = "month";
    if (v === "7d" && (state.bucket === "month" || state.bucket === "year")) state.bucket = "day";
    syncControls(); reload(); });
  $("#bucket").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (!v) return;
    state.bucket = v; localStorage.setItem("cd-bucket", v); syncControls(); reload(); });
  $("#cats").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (!v) return;
    if (state.cats.has(v) && state.cats.size === 1) return; // keep at least one
    state.cats.has(v) ? state.cats.delete(v) : state.cats.add(v);
    localStorage.setItem("cd-cats", JSON.stringify([...state.cats])); syncControls(); reload(); });
  $$(".card[data-chart]").forEach((card) => {
    $("[data-view]", card)?.addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (!v) return;
      state.views[card.dataset.chart] = v; syncControls(); renderChart(card); });
    $("[data-table]", card).addEventListener("click", (e) => {
      const tw = $(".table-wrap", card), pl = $(".plot", card);
      const showTable = tw.hidden; tw.hidden = !showTable; pl.hidden = showTable;
      e.target.textContent = showTable ? "Chart" : "Table";
      if (!showTable) Plotly.Plots.resize(pl);
    });
  });
  $("#sync-btn").addEventListener("click", startSync);
  $("#theme-toggle").addEventListener("click", () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t; localStorage.setItem("cd-theme", t); themeLabel();
    if (state.page !== "overview") route(); else if (state.data) { renderKpis(state.data); renderCharts(); }
  });
  window.addEventListener("hashchange", route);
}
function themeLabel() { $("#theme-toggle").textContent = document.documentElement.dataset.theme === "dark" ? "Light mode" : "Dark mode"; }

function route() {
  const parts = (location.hash || "#progress").slice(1).split("/");   // Progress is the start page
  const page = parts[0];
  state.param = parts.slice(1).join("/") || null;
  const impl = window.PAGE_IMPL || {};
  const known = PAGES[page] || impl[page] ? page : "overview";
  const navPage = (impl[known] && impl[known].nav) || known;
  $$(".sidebar a").forEach((a) => a.classList.toggle("active", a.dataset.page === navPage));
  const isOverview = known === "overview", dyn = !isOverview && impl[known];
  $("#page-overview").hidden = !isOverview;
  $("#page-dynamic").hidden = !dyn;
  $("#page-placeholder").hidden = isOverview || !!dyn;
  const usesFilters = isOverview || (dyn && impl[known].filters !== false);
  $(".filters").hidden = !usesFilters;
  $("#bucket").hidden = !(isOverview || (dyn && impl[known].bucket));
  $("#page-title").textContent = isOverview ? "Overview" : dyn ? impl[known].title : PAGES[known][0];
  $("#page-sub").textContent = isOverview ? $("#range-label").textContent : "";
  state.page = known;
  if (dyn) { impl[known].render($("#page-dynamic"), state); }
  else if (!isOverview) { $("#ph-title").textContent = PAGES[known][0]; $("#ph-text").textContent = PAGES[known][1]; }
  else if (state.data) renderCharts();
}
function reload() { if (state.page && state.page !== "overview" && window.PAGE_IMPL?.[state.page]) route(); else loadOverview(); }

// expose helpers for pages.js
Object.assign(window, { CD: { state, $, $$, css, esc, fmt, fmtDate, baseLayout, CONFIG, catColor, api, showError,
  CAT_LABEL, CATS, SOURCE_LABEL, periodLabel, route } });
document.addEventListener("DOMContentLoaded", () => { route(); });
bind(); syncControls(); themeLabel(); refreshSync(); loadOverview();
