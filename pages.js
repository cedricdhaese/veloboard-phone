"use strict";
// Phase 4 pages: Performance, Power, Training load, Heart rate, Endurance, Records, Settings.
(function () {
  const { state, $, $$, css, esc, fmt, fmtDate, baseLayout, CONFIG, catColor, api, showError, CAT_LABEL, route } = window.CD;
  const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  // ------------------------------------------------------------ helpers
  const catsParam = () => ["outdoor", "virtual", "indoor", "other"].filter((c) => state.cats.has(c)).join(",");
  const q = (extra = "") => `range=${state.range}&categories=${catsParam()}${extra}`;
  const DUR_LABEL = (s) => s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`;
  const SLOT = ["--cat-outdoor", "--cat-virtual", "--cat-indoor", "--cat-other", "--s5", "--s6", "--s7", "--s8"];
  const seq = ["--seq-1", "--seq-2", "--seq-3", "--seq-4", "--seq-5"];

  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  }
  function note(html) { const n = el("p", { class: "note" }); n.innerHTML = html; return n; }

  /** A chart card: title, optional segmented view control, table toggle. */
  function card(root, title, { wide = false, views = null, view = null, onView = null, height = null } = {}) {
    const plot = el("div", { class: "plot" });
    if (height) plot.style.height = height + "px";
    const tableWrap = el("div", { class: "table-wrap" }); tableWrap.hidden = true;
    const header = el("header", {}, el("h2", { text: title }));
    let current = view;
    if (views) {
      const seg = el("div", { class: "seg small" });
      for (const [v, label] of views) {
        const b = el("button", { text: label, "data-v": v, onclick: () => {
          current = v; $$("button", seg).forEach((x) => x.classList.toggle("on", x.dataset.v === v)); onView(v);
        } });
        b.classList.toggle("on", v === view);
        seg.append(b);
      }
      header.append(seg);
    }
    const tbtn = el("button", { class: "ghost small", text: "Table", onclick: () => {
      const show = tableWrap.hidden; tableWrap.hidden = !show; plot.hidden = show; tbtn.textContent = show ? "Chart" : "Table";
      if (!show) Plotly.Plots.resize(plot);
    } });
    header.append(tbtn);
    const c = el("article", { class: "card" + (wide ? " wide" : "") }, header, plot, tableWrap);
    root.append(c);
    return { card: c, plot, table: (h, rows) => setTable(tableWrap, h, rows), get view() { return current; } };
  }
  function setTable(wrap, headers, rows) {
    const t = el("table");
    const tr = t.createTHead().insertRow();
    headers.forEach((h) => tr.append(el("th", { text: h })));
    const tb = t.createTBody();
    rows.forEach((r) => { const row = tb.insertRow(); r.forEach((v) => { row.insertCell().textContent = v; }); });
    wrap.replaceChildren(t);
  }
  /** Zone colours, the MyWhoosh/Garmin code for power and heart rate alike: 7 zones grey, blue, green, yellow,
   *  orange, red, purple; 5 zones grey, blue, green, orange, red; other counts are spread over the same scale. */
  function zoneColors(n) {
    const pz = ["--pz-1", "--pz-2", "--pz-3", "--pz-4", "--pz-5", "--pz-6", "--pz-7"];
    if (n === 5) return ["--pz-1", "--pz-2", "--pz-3", "--pz-5", "--pz-6"].map(css);
    return Array.from({ length: n }, (_, i) => css(pz[Math.round(i * (pz.length - 1) / Math.max(1, n - 1))]));
  }
  const draw = (plot, traces, layout) => Plotly.react(plot, traces, layout, CONFIG);
  const lay = (extra = {}) => baseLayout(Object.assign({ hovermode: "closest" }, extra));
  const dateX = () => ({ ...baseLayout().xaxis, type: "date" });
  const yTitle = (t, extra = {}) => ({ ...baseLayout().yaxis, title: { text: t, font: { size: 11 } }, ...extra });

  /** Scatter of rides by category. getY returns value or null (null = not plotted). */
  function rideScatter(plot, rides, getX, getY, { xTitle = null, yT = "", fmtY = ".0f", unit = "", xDate = true, fmtX = ".0f", xUnit = "" } = {}) {
    const cats = ["outdoor", "virtual", "indoor", "other"].filter((c) => rides.some((r) => r.category === c && getY(r) != null && getX(r) != null));
    if (!cats.length) { emptyMsg(plot, "N/A: no rides in this selection have this value."); return 0; }
    const traces = cats.map((c) => {
      const rs = rides.filter((r) => r.category === c && getY(r) != null && getX(r) != null);
      return { type: "scatter", mode: "markers", name: CAT_LABEL[c], x: rs.map(getX), y: rs.map(getY),
        customdata: rs.map((r) => [esc(r.name || "Ride"), fmtDate(r.date)]),
        marker: { color: catColor(c), size: 8, line: { color: css("--surface"), width: 1.5 } },
        hovertemplate: `<b>%{y:${fmtY}} ${unit}</b>` + (xDate ? "" : ` · %{x:${fmtX}} ${xUnit}`) + `<br>%{customdata[0]}<br>%{customdata[1]}<extra>${CAT_LABEL[c]}</extra>` };
    });
    draw(plot, traces, lay({ showlegend: cats.length > 1, xaxis: xDate ? dateX() : { ...baseLayout().xaxis, title: { text: xTitle, font: { size: 11 } }, rangemode: "tozero" },
      yaxis: yTitle(yT, { rangemode: "normal" }) }));
    return cats.length;
  }
  function emptyMsg(plot, msg) {
    Plotly.purge(plot);
    plot.replaceChildren(el("p", { class: "muted", style: "padding:40px 10px;text-align:center", text: msg }));
  }
  async function loadRides() { return (await api(`/api/rides?${q()}`)).rides; }
  function hm(h) { if (h == null) return "N/A"; const m = Math.round(h * 60); return `${Math.floor(m / 60)}<small>h</small> ${String(m % 60).padStart(2, "0")}<small>min</small>`; }
  function grid(root) { const g = el("section", { class: "grid" }); root.append(g); return g; }

  // ------------------------------------------------------------ Performance
  async function renderPerformance(root) {
    const rides = await loadRides();
    root.replaceChildren(note("<b>Speed is not a fitness measure across ride types.</b> Outdoor speed depends on wind, terrain, traffic and road surface; virtual speed on the platform's physics model. Compare outdoor with outdoor and virtual with virtual (use the type filter above). Power is comparable across types."));
    const g = grid(root);
    const sp = card(g, "Average speed per ride");
    rideScatter(sp.plot, rides, (r) => r.date, (r) => r.avg_speed_kmh, { yT: "km/h", fmtY: ".1f", unit: "km/h" });
    sp.table(["Date", "Ride", "Type", "Avg speed (km/h)"], rides.filter((r) => r.avg_speed_kmh).map((r) => [r.date, r.name, CAT_LABEL[r.category], fmt(r.avg_speed_kmh, 1)]));
    const mx = card(g, "Maximum speed per ride");
    rideScatter(mx.plot, rides, (r) => r.date, (r) => r.max_speed_kmh, { yT: "km/h", fmtY: ".1f", unit: "km/h" });
    mx.table(["Date", "Ride", "Type", "Max speed (km/h)"], rides.filter((r) => r.max_speed_kmh).map((r) => [r.date, r.name, CAT_LABEL[r.category], fmt(r.max_speed_kmh, 1)]));
    const sd = card(g, "Average speed vs distance");
    rideScatter(sd.plot, rides, (r) => r.distance_km, (r) => r.avg_speed_kmh, { xDate: false, xTitle: "Distance (km)", yT: "km/h", fmtY: ".1f", unit: "km/h", xUnit: "km" });
    sd.table(["Ride", "Distance (km)", "Avg speed (km/h)"], rides.map((r) => [r.name, fmt(r.distance_km, 1), fmt(r.avg_speed_kmh, 1)]));
    const se = card(g, "Average speed vs elevation gain");
    rideScatter(se.plot, rides, (r) => (r.elevation_m != null && r.distance_km ? r.elevation_m / r.distance_km : null), (r) => r.avg_speed_kmh,
      { xDate: false, xTitle: "Climbing (m per km)", yT: "km/h", fmtY: ".1f", unit: "km/h", fmtX: ".1f", xUnit: "m/km" });
    se.table(["Ride", "m/km", "Avg speed (km/h)"], rides.filter((r) => r.elevation_m != null).map((r) => [r.name, fmt(r.elevation_m / r.distance_km, 1), fmt(r.avg_speed_kmh, 1)]));
    const metrics = { avg_power_w: "Average power (calculated)", np_w: "Normalized Power (calculated)", max_power_w: "Maximum power (Garmin)" };
    const pw = card(g, "Power per ride", { wide: true, views: Object.entries(metrics).map(([k, v]) => [k, v.split(" (")[0]]), view: "np_w",
      onView: (v) => drawPw(v) });
    function drawPw(k) {
      const n = rideScatter(pw.plot, rides, (r) => r.date, (r) => r[k], { yT: "W", unit: "W" });
      if (!n) emptyMsg(pw.plot, "No rides with complete power data in this selection.");
      pw.table(["Date", "Ride", "Type", metrics[k] + " W"], rides.filter((r) => r[k] != null).map((r) => [r.date, r.name, CAT_LABEL[r.category], fmt(r[k], 0)]));
    }
    drawPw("np_w");
    root.append(note("Average power and Normalized Power are calculated from your recorded power (pauses excluded, rides with &lt; 95% power coverage left out). They are different measures: NP weights hard efforts more. Maximum power is Garmin's value."));
  }

  // ------------------------------------------------------------ Power
  async function renderPower(root) {
    const cmp = JSON.parse(sessionStorage.getItem("cd-compare") || "null");
    const d = await api(`/api/power?${q(cmp ? `&compare_start=${cmp[0]}&compare_end=${cmp[1]}` : "")}`);
    root.replaceChildren();
    let unit = localStorage.getItem("cd-power-unit") || "W";
    const g = grid(root);
    const pc = card(g, "Power-duration curve", { wide: true, views: [["W", "Watts"], ["wkg", "W/kg"]], view: unit,
      onView: (v) => { unit = v; localStorage.setItem("cd-power-unit", v); drawCurve(); drawFtp(); }, height: 360 });
    const cmpRow = el("div", { class: "form-row" },
      el("label", { text: "Compare with period" }),
      el("input", { type: "date", id: "cmp-a", value: cmp ? cmp[0] : "" }), el("span", { class: "muted", text: "to" }),
      el("input", { type: "date", id: "cmp-b", value: cmp ? cmp[1] : "" }),
      el("button", { class: "small", text: "Compare", onclick: () => {
        const a = $("#cmp-a").value, b = $("#cmp-b").value;
        if (!a || !b || a > b) return showError("Pick a valid start and end date to compare.");
        sessionStorage.setItem("cd-compare", JSON.stringify([a, b])); renderPower(root);
      } }),
      cmp ? el("button", { class: "ghost small", text: "Clear", onclick: () => { sessionStorage.removeItem("cd-compare"); renderPower(root); } }) : null);
    pc.card.insertBefore(cmpRow, pc.plot);
    function curveTrace(points, name, color, dash) {
      const pts = points.filter((p) => (unit === "W" ? p.watts : p.wkg) != null);
      return { type: "scatter", mode: "lines+markers", name, x: pts.map((p) => p.duration_s), y: pts.map((p) => unit === "W" ? p.watts : p.wkg),
        customdata: pts.map((p) => [DUR_LABEL(p.duration_s), fmtDate(p.date), esc(p.ride || "")]),
        line: { color, width: 2, dash }, marker: { size: 7, color, line: { color: css("--surface"), width: 1.5 } },
        hovertemplate: `<b>%{y:${unit === "W" ? ".0f" : ".2f"}} ${unit === "W" ? "W" : "W/kg"}</b> · %{customdata[0]}<br>%{customdata[2]}, %{customdata[1]}<extra>${name}</extra>` };
    }
    function drawCurve() {
      const traces = [curveTrace(d.curve, `Selected period (${fmtDate(d.range.start)} – ${fmtDate(d.range.end)})`, css("--cat-outdoor"))];
      if (state.range !== "all") traces.push(curveTrace(d.curve_all_time, "All time", css("--ink-2"), "dot"));
      if (d.curve_compare) traces.push(curveTrace(d.curve_compare, `Compare (${fmtDate(d.compare.start)} – ${fmtDate(d.compare.end)})`, css("--cat-virtual")));
      const ticks = [1, 5, 15, 60, 300, 1200, 3600, 7200];
      draw(pc.plot, traces, lay({ showlegend: true, hovermode: "x unified",
        xaxis: { ...baseLayout().xaxis, type: "log", tickvals: ticks, ticktext: ticks.map(DUR_LABEL), title: { text: "Duration", font: { size: 11 } } },
        yaxis: yTitle(unit === "W" ? "W" : "W/kg") }));
      pc.table(["Duration", "Selected (W)", "W/kg", "Date", "Ride", "All time (W)"], d.curve.map((p, i) => [DUR_LABEL(p.duration_s),
        fmt(p.watts), p.wkg == null ? "N/A" : fmt(p.wkg, 2), p.date ? fmtDate(p.date) : "N/A", p.ride || "", fmt(d.curve_all_time[i].watts)]));
    }
    drawCurve();

    const rides = await loadRides();
    const DURS = [5, 15, 30, 60, 300, 600, 1200, 1800, 3600];
    const be = card(g, "Best efforts over time", { views: DURS.map((x) => [String(x), DUR_LABEL(x)]), view: "1200", onView: (v) => drawBest(v) });
    function drawBest(dur) {
      const n = rideScatter(be.plot, rides, (r) => r.date, (r) => r.best[dur], { yT: "W", unit: "W" });
      if (!n) emptyMsg(be.plot, `No ride with a continuous ${DUR_LABEL(+dur)} stretch of complete power data in this selection.`);
      be.table(["Date", "Ride", `Best ${DUR_LABEL(+dur)} (W)`, "W/kg"], rides.filter((r) => r.best[dur] != null)
        .map((r) => [r.date, r.name, fmt(r.best[dur]), r.weight_kg ? fmt(r.best[dur] / r.weight_kg, 2) : "N/A"]));
    }
    drawBest("1200");

    const fc = card(g, "FTP development");
    function drawFtp() {
      const f = d.ftp, wk = unit === "wkg";
      const today = new Date().toISOString().slice(0, 10);
      const man = f.manual;
      const traces = [];
      if (man.length) {
        const xs = man.map((m) => m.valid_from).concat([today]);
        const ys = man.map((m) => wk ? m.wkg : m.ftp_w); ys.push(ys[ys.length - 1]);
        traces.push({ type: "scatter", mode: "lines", line: { shape: "hv", width: 2, color: css("--ink") }, name: "Your FTP (manual)", x: xs, y: ys,
          hovertemplate: `<b>%{y:${wk ? ".2f" : ".0f"}}</b> ${wk ? "W/kg" : "W"}<extra>Manual FTP</extra>` });
      }
      traces.push({ type: "scatter", mode: "markers", name: "Estimate: 95% of best 20 min (42 days)", x: f.estimated.map((e) => e.date),
        y: f.estimated.map((e) => wk ? e.wkg : e.ftp_w), marker: { size: 7, color: css("--s7"), line: { color: css("--surface"), width: 1.5 } },
        hovertemplate: `<b>%{y:${wk ? ".2f" : ".0f"}}</b><extra>Estimated</extra>` });
      if (!wk) traces.push({ type: "scatter", mode: "markers", name: "FTP set on your Garmin", x: f.garmin_setting.map((e) => e.date),
        y: f.garmin_setting.map((e) => e.ftp_w), marker: { size: 7, symbol: "diamond", color: css("--cat-other"), line: { color: css("--surface"), width: 1.5 } },
        hovertemplate: "<b>%{y:.0f} W</b><extra>Garmin setting</extra>" });
      draw(fc.plot, traces, lay({ showlegend: true, xaxis: dateX(), yaxis: yTitle(wk ? "W/kg" : "W", { rangemode: "normal" }) }));
      fc.table(["From", "Manual FTP (W)", "W/kg", "Note"], man.map((m) => [fmtDate(m.valid_from), fmt(m.ftp_w), m.wkg == null ? "N/A" : fmt(m.wkg, 2), m.note || ""]));
    }
    drawFtp();
    g.append(el("div", { class: "card wide explain" },
      Object.assign(el("div"), { innerHTML: `<h3>How to read this</h3>
      <b>Manual FTP</b> is what you entered; it is the only FTP used for IF, TSS and power zones.
      <b>Estimates</b> are 95% of your best 20-minute power within the previous 42 days (Coggan's rule of thumb). They are only as good as your hardest recent 20-minute effort: without a maximal effort they <i>under</i>-estimate FTP, so they are shown for comparison and never used automatically.
      <b>Garmin setting</b> is the FTP your Garmin used for its own IF/TSS (derived as Garmin NP ÷ Garmin IF).
      The curve uses only rides whose power data passed the completeness checks; W/kg uses the body weight valid on the day of each effort.` })));
  }

  // ------------------------------------------------------------ Training load
  async function renderLoad(root) {
    const [d, z] = await Promise.all([api(`/api/load?${q()}`), api(`/api/zones?kind=power&${q()}`)]);
    root.replaceChildren();
    if (!d.days.length) { root.append(note("No rides with power-based TSS yet. TSS needs complete power data and an FTP entered for the ride date.")); return; }
    const cov = d.coverage == null ? "" : ` In this period <b>${fmt(d.coverage * 100)}%</b> of your riding time has power-based TSS; rides without complete power add no load, so CTL/ATL are lower than your true load when that share is low.`;
    root.append(note(`Load starts on ${fmtDate(d.first_tss_date)} (first ride with power-based TSS). CTL needs about ${fmt(d.ctl_days)} days to build up, so values before ${fmtDate(d.warmup_until)} under-state fitness.${cov}`));
    const g = grid(root);
    const days = d.days;
    const x = days.map((p) => p.date);
    const fit = card(g, "Fitness (CTL) and fatigue (ATL)", { wide: true });
    draw(fit.plot, [
      { type: "scatter", mode: "lines", name: `CTL · fitness (${fmt(d.ctl_days)} d)`, x, y: days.map((p) => p.ctl), line: { color: css("--cat-outdoor"), width: 2 }, hovertemplate: "%{y:.0f}<extra>CTL</extra>" },
      { type: "scatter", mode: "lines", name: `ATL · fatigue (${fmt(d.atl_days)} d)`, x, y: days.map((p) => p.atl), line: { color: css("--s5"), width: 2 }, hovertemplate: "%{y:.0f}<extra>ATL</extra>" },
    ], baseLayout({ xaxis: dateX(), yaxis: yTitle("TSS per day"), legend: { ...baseLayout().legend, traceorder: "normal" } }));
    fit.table(["Date", "TSS", "CTL", "ATL", "TSB"], days.slice().reverse().map((p) => [fmtDate(p.date), fmt(p.tss), fmt(p.ctl, 1), fmt(p.atl, 1), fmt(p.tsb, 1)]));
    const form = card(g, "Form (TSB = yesterday's CTL − ATL)", { wide: true, height: 220 });
    draw(form.plot, [{ type: "scatter", mode: "lines", name: "TSB", x, y: days.map((p) => p.tsb), line: { color: css("--ink-2"), width: 2 },
      fill: "tozeroy", fillcolor: css("--accent") + "1a", hovertemplate: "%{y:.0f}<extra>TSB</extra>" }],
      baseLayout({ showlegend: false, xaxis: dateX(), yaxis: { ...yTitle("TSB"), rangemode: "normal", zeroline: true, zerolinecolor: css("--axis") } }));
    form.table(["Date", "TSB"], days.slice().reverse().map((p) => [fmtDate(p.date), fmt(p.tsb, 1)]));

    // TSS per bucket
    const bucketKey = (iso) => { const dt = new Date(iso + "T00:00:00");
      if (state.bucket === "day") return iso;
      if (state.bucket === "week") { const w = new Date(dt); w.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); return w.toISOString().slice(0, 10); }
      if (state.bucket === "month") return iso.slice(0, 7) + "-01"; return iso.slice(0, 4) + "-01-01"; };
    const agg = {}; days.forEach((p) => { const k = bucketKey(p.date); agg[k] = (agg[k] || 0) + p.tss; });
    const keys = Object.keys(agg).sort();
    const tb = card(g, `TSS per ${state.bucket}`);
    draw(tb.plot, [{ type: "bar", x: keys, y: keys.map((k) => agg[k]), marker: { color: css("--accent") }, hovertemplate: "%{y:.0f} TSS<extra></extra>" }],
      baseLayout({ showlegend: false, xaxis: dateX(), yaxis: yTitle("TSS") }));
    tb.table(["Period", "TSS"], keys.slice().reverse().map((k) => [window.CD.periodLabel(k, state.bucket), fmt(agg[k])]));
    let run = 0; const cum = days.map((p) => (run += p.tss));
    const cu = card(g, "Cumulative training load");
    draw(cu.plot, [{ type: "scatter", mode: "lines", x, y: cum, line: { color: css("--accent"), width: 2 }, fill: "tozeroy", fillcolor: css("--accent") + "1a", hovertemplate: "%{y:,.0f} TSS<extra></extra>" }],
      baseLayout({ showlegend: false, xaxis: dateX(), yaxis: yTitle("TSS") }));
    cu.table(["Date", "Cumulative TSS"], days.slice().reverse().map((p, i) => [fmtDate(p.date), fmt(cum[cum.length - 1 - i])]));

    zoneCards(g, z, "power");
    g.append(el("div", { class: "card wide explain" }, Object.assign(el("div"), { innerHTML: `<h3>What these numbers mean</h3>
      <b>TSS</b> (Training Stress Score) = duration × NP × IF ÷ (FTP × 3600) × 100, using the FTP valid on the ride date. One hour at FTP = 100.
      <b>CTL</b> ("fitness") is an exponentially weighted average of daily TSS over ${fmt(d.ctl_days)} days; <b>ATL</b> ("fatigue") the same over ${fmt(d.atl_days)} days.
      <b>TSB</b> ("form") is yesterday's CTL minus yesterday's ATL: negative after hard training blocks, positive when rested. The time constants can be changed under Settings.
      <h3>Limits</h3>These are training-model estimates based only on power data, not medical or physiological measurements, and not a definitive measure of fatigue or readiness. Sleep, illness, stress and non-cycling exercise are not included.` })));
  }

  function zoneCards(g, z, kind) {
    const m = z.model;
    if (z.rides_used === 0) {
      const why = kind === "hr" && !z.threshold ? `Set your ${m.basis === "lthr" ? "lactate threshold heart rate" : m.basis === "hrr" ? "maximum and resting heart rate" : "maximum heart rate"} under <a href="#settings">Settings</a> to see heart-rate zones.`
        : "No ride in this selection has complete data for zone analysis.";
      g.append(el("article", { class: "card wide" }, el("header", {}, el("h2", { text: `Time in ${kind === "hr" ? "heart-rate" : "power"} zones` })), note(why)));
      return;
    }
    const colors = zoneColors(m.zones.length);
    const unit = kind === "hr" ? "bpm" : "W";
    const absRange = (zz) => zz.lower_abs == null && zz.upper_abs == null ? ""
      : `${zz.lower ? zz.lower_abs : "<"}${zz.lower && zz.upper_abs != null ? "–" : ""}${zz.upper_abs != null ? zz.upper_abs : "+"}`;
    // Power zone names are long, so their watt range goes on a second line.
    const zoneLabel = (zz) => !absRange(zz) ? zz.label : kind === "hr" ? `${zz.label} (${absRange(zz)})` : `${zz.label}<br><b>${absRange(zz)} W</b>`;
    const total = z.total_s.reduce((a, b) => a + b, 0);
    const c1 = card(g, `Time in ${kind === "hr" ? "heart-rate" : "power"} zones · ${m.name}`);
    draw(c1.plot, [{ type: "bar", orientation: "h", y: m.zones.map(zoneLabel), x: z.total_s.map((s) => s / total * 100),
      customdata: z.total_s.map((s) => (s / 3600).toFixed(1)), marker: { color: colors },
      hovertemplate: "<b>%{x:.0f}%</b> · %{customdata} h<extra>%{y}</extra>" }],
      lay({ showlegend: false, margin: { l: 150, r: 12, t: 8, b: 36 }, yaxis: { autorange: "reversed", tickfont: { color: css("--ink-2") } },
        xaxis: { ...baseLayout().xaxis, ticksuffix: "%", showgrid: true, gridcolor: css("--grid") } }));
    c1.table(["Zone", "Range", "Hours", "Share"], m.zones.map((zz, i) => [zz.label,
      `${fmt(zz.lower * 100)}–${zz.upper == null ? "…" : fmt(zz.upper * 100)}% ${m.basis === "ftp" ? "FTP" : m.basis === "lthr" ? "LTHR" : m.basis === "hrr" ? "HRR" : "HRmax"}`
        + (absRange(zz) ? ` (${absRange(zz)} ${unit})` : ""),
      fmt(z.total_s[i] / 3600, 1), fmt(z.total_s[i] / total * 100) + "%"]));
    if (kind === "power" && z.threshold) {
      const older = (z.ride_ftps || []).filter((w) => w !== z.threshold);
      c1.plot.after(note(`Watt ranges are for your current FTP (${fmt(z.threshold)} W, since ${fmtDate(z.ftp_from)}).`
        + (older.length ? ` Rides from before that were sorted with the FTP valid on their date (${older.map((w) => fmt(w)).join(", ")} W).` : "")));
    }
    const byKey = state.bucket === "week" || state.bucket === "day" ? "by_week" : "by_month";
    const periods = Object.keys(z[byKey]);
    const c2 = card(g, `Zone distribution per ${byKey === "by_week" ? "week" : "month"} (% of time)`);
    draw(c2.plot, m.zones.map((zz, i) => ({ type: "bar", name: zz.label.split(" ")[0], x: periods,
      y: periods.map((p) => { const t = z[byKey][p].reduce((a, b) => a + b, 0); return t ? z[byKey][p][i] / t * 100 : 0; }),
      marker: { color: colors[i], line: { color: css("--surface"), width: 1 } }, hovertemplate: `%{y:.0f}%<extra>${esc(zz.label)}</extra>` })),
      baseLayout({ barcornerradius: 0, xaxis: dateX(), yaxis: yTitle("% of time", { range: [0, 100] }), legend: { ...baseLayout().legend, traceorder: "normal" } }));
    c2.table(["Period", ...m.zones.map((zz) => zz.label.split(" ")[0])], periods.map((p) => [p, ...z[byKey][p].map((s) => fmt(s / 3600, 1) + " h")]));
    g.append(note(`Based on ${z.rides_used} of ${z.rides_total} rides with complete ${kind === "hr" ? "heart-rate" : "power"} data${kind === "power" ? " and an FTP for the ride date" : (m.basis === "hrr" ? ` (HRmax ${fmt(z.threshold)}, resting ${fmt(z.hr_rest)} bpm; zone bpm = resting + % × (HRmax − resting))` : ` (threshold ${fmt(z.threshold)} bpm)`)}. Model: ${esc(m.source)}. Change the model under <a href="#settings">Settings</a>.`));
  }

  // ------------------------------------------------------------ Heart rate
  async function renderHeart(root) {
    const [rides, z] = await Promise.all([loadRides(), api(`/api/zones?kind=hr&${q()}`)]);
    root.replaceChildren();
    const g = grid(root);
    const hr = card(g, "Heart rate per ride", { views: [["avg_hr", "Average"], ["max_hr", "Maximum"]], view: "avg_hr", onView: (v) => drawHr(v) });
    function drawHr(k) {
      rideScatter(hr.plot, rides, (r) => r.date, (r) => r[k], { yT: "bpm", unit: "bpm" });
      hr.table(["Date", "Ride", k === "avg_hr" ? "Avg HR" : "Max HR"], rides.filter((r) => r[k]).map((r) => [r.date, r.name, fmt(r[k])]));
    }
    drawHr("avg_hr");
    const rel = card(g, "Heart rate vs …", { views: [["np_w", "Power"], ["avg_speed_kmh", "Speed"], ["moving_h", "Duration"]], view: "np_w", onView: (v) => drawRel(v) });
    function drawRel(k) {
      const lab = { np_w: ["Normalized Power (W)", "W", ".0f"], avg_speed_kmh: ["Average speed (km/h)", "km/h", ".1f"], moving_h: ["Moving time (h)", "h", ".1f"] }[k];
      rideScatter(rel.plot, rides, (r) => r[k], (r) => r.avg_hr, { xDate: false, xTitle: lab[0], yT: "Average HR (bpm)", unit: "bpm", fmtX: lab[2], xUnit: lab[1] });
      rel.table(["Ride", lab[0], "Avg HR"], rides.filter((r) => r[k] != null && r.avg_hr).map((r) => [r.name, fmt(r[k], 1), fmt(r.avg_hr)]));
    }
    drawRel("np_w");
    const ef = card(g, "Aerobic efficiency over time", { views: [["ef", "Power : HR"], ["spd", "Speed : HR"]], view: "ef", onView: (v) => drawEf(v) });
    function drawEf(k) {
      const get = k === "ef" ? (r) => r.ef : (r) => (r.avg_speed_kmh && r.avg_hr ? r.avg_speed_kmh / r.avg_hr : null);
      const n = rideScatter(ef.plot, rides, (r) => r.date, get, { yT: k === "ef" ? "W per bpm" : "km/h per bpm", fmtY: ".3f", unit: "" });
      if (!n) emptyMsg(ef.plot, "No rides with the data needed (complete power and heart rate).");
      ef.table(["Date", "Ride", k === "ef" ? "EF (NP ÷ HR)" : "Speed ÷ HR"], rides.filter((r) => get(r) != null).map((r) => [r.date, r.name, fmt(get(r), 3)]));
    }
    drawEf("ef");
    const dc = card(g, "Aerobic decoupling (steady rides only)");
    const ok = rides.filter((r) => r.decoupling_pct != null);
    if (ok.length) rideScatter(dc.plot, ok, (r) => r.date, (r) => r.decoupling_pct, { yT: "% (lower = better)", fmtY: ".1f", unit: "%" });
    else emptyMsg(dc.plot, "No ride in this selection meets the requirements (see below).");
    dc.table(["Date", "Ride", "Decoupling", "Why not calculated"], rides.filter((r) => r.has_power && r.has_hr)
      .map((r) => [r.date, r.name, r.decoupling_pct == null ? "N/A" : fmt(r.decoupling_pct, 1) + "%", r.decoupling_note || ""]));
    zoneCards(g, z, "hr");
    const reasons = {}; rides.filter((r) => r.decoupling_pct == null && r.decoupling_note).forEach((r) => { reasons[r.decoupling_note] = (reasons[r.decoupling_note] || 0) + 1; });
    g.append(el("div", { class: "card wide explain" }, Object.assign(el("div"), { innerHTML: `<h3>How these are calculated</h3>
      <b>Efficiency factor</b> = Normalized Power ÷ average heart rate. Rising EF at similar effort means more power for the same heart rate. Compare similar rides (type, duration, intensity); heat, fatigue and caffeine also move it.
      <b>Speed : HR</b> is only meaningful within one ride type and on similar routes.
      <b>Aerobic decoupling</b> compares power ÷ HR in the first and second half of a ride, after removing pauses and a 10-minute warm-up. Under ~5% is usually read as good aerobic endurance. It is only calculated for steady rides: at least 60 minutes after warm-up, power and HR both present ≥ 95% of the time, and variability index (NP ÷ average power) ≤ 1.10.
      ${Object.keys(reasons).length ? "<h3>Rides left out of decoupling in this selection</h3>" + Object.entries(reasons).map(([k, v]) => `${esc(k)}: ${v}`).join("<br>") : ""}` })));
  }

  // ------------------------------------------------------------ Endurance
  async function renderEndurance(root) {
    const rides = await loadRides();
    root.replaceChildren();
    if (!rides.length) { root.append(note("No rides in this selection.")); return; }
    const longest = rides.reduce((a, b) => (b.distance_km > a.distance_km ? b : a));
    const longestT = rides.reduce((a, b) => (b.moving_h > a.moving_h ? b : a));
    const long = rides.filter((r) => r.moving_h >= 2);
    const avg = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    const tiles = el("section", { class: "kpis small" });
    const tile = (label, value, sub) => tiles.append(el("div", { class: "kpi" }, el("div", { class: "label" }, el("span", { text: label })),
      Object.assign(el("div", { class: "value" }), { innerHTML: value }), el("div", { class: "sub", text: sub })));
    tile("Longest ride", `${fmt(longest.distance_km, 1)}<small>km</small>`, `${fmtDate(longest.date)} · ${longest.name}`);
    tile("Longest duration", hm(longestT.moving_h), `${fmtDate(longestT.date)} · ${longestT.name}`);
    tile("Long rides (≥ 2 h)", `${long.length}`, "in this selection");
    tile("Avg speed on long rides", long.length ? `${fmt(avg(long.map((r) => r.avg_speed_kmh).filter(Boolean)), 1)}<small>km/h</small>` : "N/A", "rides ≥ 2 h moving time");
    tile("Avg elevation on long rides", long.length ? `${fmt(avg(long.map((r) => r.elevation_m || 0)))}<small>m</small>` : "N/A", "rides ≥ 2 h moving time");
    root.append(tiles);
    const g = grid(root);
    // longest ride progression
    let best = 0; const prog = rides.filter((r) => (r.distance_km > best ? (best = r.distance_km, true) : false));
    const pg = card(g, "Longest ride progression");
    draw(pg.plot, [{ type: "scatter", mode: "lines+markers", x: prog.map((r) => r.date).concat([new Date().toISOString().slice(0, 10)]),
      y: prog.map((r) => r.distance_km).concat([best]), line: { shape: "hv", color: css("--accent"), width: 2 },
      marker: { size: 8, color: css("--accent"), line: { color: css("--surface"), width: 2 } },
      customdata: prog.map((r) => esc(r.name)).concat([""]), hovertemplate: "<b>%{y:.1f} km</b><br>%{customdata}<extra></extra>" }],
      lay({ showlegend: false, xaxis: dateX(), yaxis: yTitle("km") }));
    pg.table(["Date", "Ride", "New longest (km)"], prog.map((r) => [fmtDate(r.date), r.name, fmt(r.distance_km, 1)]));
    // longest per month / year
    const per = (keyf) => { const m = {}; rides.forEach((r) => { const k = keyf(r); if (!m[k] || r.distance_km > m[k].distance_km) m[k] = r; }); return m; };
    const pm = per((r) => r.date.slice(0, 7) + "-01");
    const lm = card(g, "Longest ride per month", { views: [["month", "Month"], ["year", "Year"]], view: "month", onView: (v) => drawLm(v) });
    function drawLm(v) {
      const m = v === "month" ? pm : per((r) => r.date.slice(0, 4) + "-01-01");
      const ks = Object.keys(m).sort();
      draw(lm.plot, [{ type: "bar", x: ks, y: ks.map((k) => m[k].distance_km), customdata: ks.map((k) => esc(m[k].name)),
        marker: { color: css("--accent") }, hovertemplate: "<b>%{y:.1f} km</b><br>%{customdata}<extra></extra>" }],
        baseLayout({ showlegend: false, hovermode: "closest", xaxis: { ...dateX(), tickformat: v === "month" ? "%b %Y" : "%Y" }, yaxis: yTitle("km") }));
      lm.table([v === "month" ? "Month" : "Year", "Ride", "km"], ks.slice().reverse().map((k) => [v === "month" ? k.slice(0, 7) : k.slice(0, 4), m[k].name, fmt(m[k].distance_km, 1)]));
    }
    drawLm("month");
    const sc = card(g, "Distance vs …", { wide: true, views: [["avg_speed_kmh", "Avg speed"], ["avg_power_w", "Avg power"], ["avg_hr", "Avg HR"], ["moving_h", "Duration"]],
      view: "avg_speed_kmh", onView: (v) => drawSc(v) });
    function drawSc(k) {
      const lab = { avg_speed_kmh: ["km/h", ".1f"], avg_power_w: ["W", ".0f"], avg_hr: ["bpm", ".0f"], moving_h: ["h", ".1f"] }[k];
      const n = rideScatter(sc.plot, rides, (r) => r.distance_km, (r) => r[k], { xDate: false, xTitle: "Distance (km)", yT: lab[0], unit: lab[0], fmtY: lab[1], xUnit: "km", fmtX: ".1f" });
      if (!n) emptyMsg(sc.plot, "No rides with this data in the selection.");
      sc.table(["Ride", "km", lab[0]], rides.filter((r) => r[k] != null).map((r) => [r.name, fmt(r.distance_km, 1), fmt(r[k], 1)]));
    }
    drawSc("avg_speed_kmh");
    // milestones (all time, filter by category only)
    const all = (await api(`/api/rides?range=all&categories=${catsParam()}`)).rides;
    const ms = [50, 75, 100, 125, 150, 200].map((km) => [km, all.find((r) => r.distance_km >= km)]);
    const mc = el("article", { class: "card wide" }, el("header", {}, el("h2", { text: "Distance milestones (all time)" })));
    const t = el("table"); const h = t.createTHead().insertRow(); ["Milestone", "First achieved", "Ride", "Distance"].forEach((x) => h.append(el("th", { text: x })));
    const tb = t.createTBody();
    ms.forEach(([km, r]) => { const row = tb.insertRow(); [`${km} km`, r ? fmtDate(r.date) : "Not yet", r ? r.name : "", r ? fmt(r.distance_km, 1) + " km" : ""].forEach((v) => { row.insertCell().textContent = v; }); });
    mc.append(t); g.append(mc);
  }

  // ------------------------------------------------------------ Records
  async function renderRecords(root) {
    const d = await api("/api/records");
    let group = sessionStorage.getItem("cd-rec-group") || "all", sel = null;
    root.replaceChildren();
    const seg = el("div", { class: "seg" });
    [["all", "All cycling"], ["outdoor", "Outdoor"], ["virtual", "Virtual"]].forEach(([v, l]) => {
      const b = el("button", { text: l, onclick: () => { group = v; sessionStorage.setItem("cd-rec-group", v); paint(); } }); b.dataset.v = v; seg.append(b); });
    root.append(el("div", { class: "form-row" }, seg));
    const wrap = el("article", { class: "card wide" });
    const chartCard = el("article", { class: "card wide" }, el("header", {}, el("h2", { id: "rec-title", text: "Progression" })), el("div", { class: "plot" }));
    root.append(wrap, chartCard,
      note("Records only count rides whose data passes the quality checks: power records need complete power data (≥ 95% coverage, continuous stretches), average speed needs at least 30 minutes. Fastest distances use moving time inside one ride (stops and auto-pause left out), so a 40 km record can be any 40 km stretch of a longer ride. Indoor and virtual speeds are kept apart from outdoor in the separate tabs. Click a record to see how it progressed."));
    function paint() {
      $$("button", seg).forEach((b) => b.classList.toggle("on", b.dataset.v === group));
      const recs = d[group];
      const t = el("table"); const h = t.createTHead().insertRow();
      ["Record", "Current", "Date", "Ride", "Previous", "Improvement"].forEach((x) => h.append(el("th", { text: x })));
      const tb = t.createTBody();
      const distM = (r) => r.unit === "s" ? Number(r.key.split("_")[1]) : null;
      const fv = (r, v) => v == null ? "N/A" : r.unit === "h" ? hm(v).replace(/<\/?small>/g, "")
        : r.unit === "s" ? `${hms(v)} · ${fmt(distM(r) / v * 3.6, 1)} km/h`
        : `${fmt(v, r.unit === "km" || r.unit === "h" || r.unit === "km/h" ? 1 : 0)} ${r.unit}`;
      const improvement = (r, c, p) => !(c && p) ? "—" : r.lower_is_better
        ? `−${hms(p.value - c.value)} (−${fmt((p.value - c.value) / p.value * 100, 1)}%)`
        : `+${fmt((c.value - p.value) / p.value * 100, 1)}%`;
      let section = null;
      recs.forEach((r) => {
        const sec = r.unit === "s" ? "Fastest distances" : r.key.startsWith("best_") ? "Best power" : "Ride records";
        if (sec !== section) {
          section = sec;
          const hr = tb.insertRow(); hr.className = "section-row";
          const cell = hr.insertCell(); cell.colSpan = 6; cell.textContent = sec;
        }
        const row = tb.insertRow(); row.className = "clickable" + (sel === r.key ? " selected" : "");
        const c = r.current, p = r.previous;
        [r.label, fv(r, c?.value), c ? fmtDate(c.date) : "", c ? c.ride : "", p ? `${fv(r, p.value)} (${fmtDate(p.date)})` : "—",
          improvement(r, c, p)].forEach((v) => { row.insertCell().textContent = v; });
        row.title = r.requirement ? `Counted from ${r.requirement}` : "";
        row.addEventListener("click", () => { sel = r.key; paint(); });
      });
      wrap.replaceChildren(el("header", {}, el("h2", { text: "Personal records" })), t);
      const r = recs.find((x) => x.key === sel) || recs[0];
      $("#rec-title", chartCard).textContent = `Progression · ${r.label}`;
      const isTime = r.unit === "s";
      draw($(".plot", chartCard), [{ type: "scatter", mode: "lines+markers", x: r.progression.map((p) => p.date),
        y: r.progression.map((p) => isTime ? p.value / 60 : p.value),
        customdata: r.progression.map((p) => [esc(p.ride), isTime ? fv(r, p.value) : ""]), line: { shape: "hv", color: css("--accent"), width: 2 },
        marker: { size: 8, color: css("--accent"), line: { color: css("--surface"), width: 2 } },
        hovertemplate: isTime ? "<b>%{customdata[1]}</b><br>%{customdata[0]}<extra></extra>" : `<b>%{y:.1f} ${r.unit}</b><br>%{customdata[0]}<extra></extra>` }],
        lay({ showlegend: false, xaxis: dateX(), yaxis: yTitle(isTime ? "min (lower is faster)" : r.unit, { rangemode: "normal" }) }));
    }
    paint();
  }

  // ------------------------------------------------------------ Settings
  async function renderSettings(root) {
    const [s, a] = await Promise.all([api("/api/settings"), api("/api/athlete")]);
    root.replaceChildren();
    const g = el("section", { class: "settings-grid" }); root.append(g);
    const input = (id, type, value, attrs = {}) => el("input", Object.assign({ id, type, value: value ?? "" }, attrs));
    const busy = async (btn, fn) => { btn.disabled = true; const t = btn.textContent; btn.textContent = "Saving… (recalculating)";
      try { await fn(); await renderSettings(root); } catch (e) { showError(e.message); btn.disabled = false; btn.textContent = t; } };

    // FTP
    const ftpCard = el("article", { class: "card" }, el("header", {}, el("h2", { text: "FTP history" })));
    const ft = el("table"); const fh = ft.createTHead().insertRow(); ["Valid from", "FTP", "Note", ""].forEach((x) => fh.append(el("th", { text: x })));
    const fb = ft.createTBody();
    s.ftp.filter((f) => f.source === "manual").forEach((f) => { const row = fb.insertRow();
      [fmtDate(f.valid_from), `${fmt(f.ftp_w)} W`, f.note || ""].forEach((v) => { row.insertCell().textContent = v; });
      const del = el("button", { class: "ghost small", text: "Delete", onclick: (e) => {
        if (confirm(`Delete the FTP entry from ${f.valid_from}? IF/TSS will be recalculated.`)) busy(e.target, () => api(`/api/ftp/${f.valid_from}`, { method: "DELETE" })); } });
      row.insertCell().append(del); });
    const addBtn = el("button", { text: "Add FTP", onclick: (e) => busy(e.target, () => api("/api/ftp", json("POST",
      { valid_from: $("#ftp-date").value, ftp_w: +$("#ftp-w").value, note: $("#ftp-note").value || null }))) });
    ftpCard.append(ft, el("div", { class: "form-row" }, input("ftp-date", "date", new Date().toISOString().slice(0, 10)),
      input("ftp-w", "number", "", { placeholder: "W", min: 50, max: 600 }), input("ftp-note", "text", "", { placeholder: "note (e.g. ramp test)" }), addBtn),
      el("p", { class: "muted", text: "Each FTP applies from its date until the next entry. Changing FTP recalculates IF, TSS and power zones for all rides." }));
    g.append(ftpCard);

    // Weight
    const wCard = el("article", { class: "card" }, el("header", {}, el("h2", { text: "Body weight" })));
    const wt = el("table"); const wh = wt.createTHead().insertRow(); ["Date", "Weight", "Source"].forEach((x) => wh.append(el("th", { text: x })));
    const wb = wt.createTBody();
    s.weight.filter((w) => s.use_garmin_weight || w.source === "manual").slice(-8).reverse().forEach((w) => { const row = wb.insertRow();
      [fmtDate(w.date), `${fmt(w.kg, 1)} kg`, w.source === "manual" ? "Manual" : "Garmin"].forEach((v) => { row.insertCell().textContent = v; }); });
    wCard.append(wt, el("div", { class: "form-row" }, input("w-date", "date", new Date().toISOString().slice(0, 10)),
      input("w-kg", "number", "", { placeholder: "kg", step: "0.1" }),
      el("button", { text: "Add weight", onclick: (e) => busy(e.target, () => api("/api/weight", json("POST", { date: $("#w-date").value, kg: +$("#w-kg").value }))) })),
      el("p", { class: "muted", text: s.use_garmin_weight ? "Garmin weigh-ins are used (each valid 60 days); manual entries apply until the next one."
        : "Only manual entries are used (Garmin weigh-ins switched off); each applies until the next one." }));
    g.append(wCard);

    // Heart rate thresholds and zones
    const zCard = el("article", { class: "card" }, el("header", {}, el("h2", { text: "Heart rate and zones" })));
    const sel = (id, kind, cur) => { const x = el("select", { id, class: "select" });
      a.zone_models.filter((m) => m.kind === kind).forEach((m) => { const o = el("option", { value: m.key, text: m.name }); if (m.key === cur) o.selected = true; x.append(o); }); return x; };
    zCard.append(
      el("div", { class: "form-row" }, el("label", { text: "Maximum heart rate (bpm)" }), input("hrmax", "number", a.hr_max, { placeholder: "not set" })),
      el("div", { class: "form-row" }, el("label", { text: "Resting heart rate (bpm)" }), input("hrrest", "number", a.hr_rest, { placeholder: "not set" })),
      el("div", { class: "form-row" }, el("label", { text: "Threshold heart rate, LTHR (bpm)" }), input("lthr", "number", a.lthr, { placeholder: "not set" })),
      el("div", { class: "form-row" }, el("label", { text: "Power zone model" }), sel("pzm", "power", a.power_zone_model)),
      el("div", { class: "form-row" }, el("label", { text: "Heart-rate zone model" }), sel("hzm", "hr", a.hr_zone_model)),
      el("div", { class: "form-row" }, el("button", { text: "Save", onclick: (e) => busy(e.target, () => api("/api/athlete", json("PUT", {
        hr_max: $("#hrmax").value ? +$("#hrmax").value : null, lthr: $("#lthr").value ? +$("#lthr").value : null,
        hr_rest: $("#hrrest").value ? +$("#hrrest").value : null,
        power_zone_model: $("#pzm").value, hr_zone_model: $("#hzm").value }))) })),
      el("p", { class: "muted", text: "Heart-rate zones need the values the chosen model is based on (HRmax, HRmax + resting HR for heart-rate reserve, or LTHR). Measure resting HR lying down just after waking. Nothing is assumed: without it, heart-rate zones show N/A. Use a value from a test or a reliable max effort; your highest recorded HR is a lower bound for HRmax." }));
    g.append(zCard);

    // Training load constants
    const lCard = el("article", { class: "card" }, el("header", {}, el("h2", { text: "Training load" })));
    lCard.append(
      el("div", { class: "form-row" }, el("label", { text: "CTL time constant (days)" }), input("ctl", "number", a.ctl_days)),
      el("div", { class: "form-row" }, el("label", { text: "ATL time constant (days)" }), input("atl", "number", a.atl_days)),
      el("div", { class: "form-row" }, el("button", { text: "Save", onclick: (e) => busy(e.target, () => api("/api/athlete", json("PUT", { ctl_days: +$("#ctl").value, atl_days: +$("#atl").value }))) })),
      el("p", { class: "muted", text: "Defaults 42 and 7 days (TrainingPeaks convention)." }));
    g.append(lCard);

    if (!window.VB_MOBILE) g.append(await phoneCard());
  }

  // ------------------------------------------------------------ Phone app (Settings)
  async function phoneCard() {
    const c = el("article", { class: "card phone-card" }, el("header", {}, el("h2", { text: "Phone app" })));
    const body = el("div"); c.append(body);
    let timer = null;
    async function paint(showForm = false) {
      clearTimeout(timer);
      if (!c.isConnected && body.childElementCount) return;          // left the Settings page
      let st;
      try { st = await api("/api/phone"); } catch (e) { body.replaceChildren(note("Phone app status unavailable: " + esc(e.message))); return; }
      body.replaceChildren();
      if (st.configured && !showForm) {
        const when = st.last_published ? new Date(st.last_published).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "not yet";
        const line = st.running ? (st.message || "Publishing…") : st.pending ? "Change noticed: publishing in a few seconds…" : `Last published: ${when}`;
        body.append(
          el("div", { class: "phone-row" },
            el("img", { class: "phone-qr", src: `/api/phone/qr.svg?t=${Date.now()}`, alt: "QR code that opens and unlocks the phone app", width: 172, height: 172 }),
            el("div", {},
              el("p", { style: "margin-top:0" }, el("b", { text: "Your phone app: " }), el("a", { href: st.app_url, target: "_blank", rel: "noopener", text: st.app_url })),
              el("p", { class: "muted", text: line }),
              st.last_error ? note(`<b>Last publish failed:</b> ${esc(st.last_error)}`) : null,
              st.pages_note ? note(`<b>One more step:</b> ${esc(st.pages_note)}`) : null,
              el("ol", { class: "explain" },
                el("li", { text: "Scan the QR code with your phone's camera and open the link in Chrome. It unlocks the app, so you don't need to type the passphrase." }),
                el("li", { text: "In Chrome, tap ⋮ and then Install app (or Add to Home screen). Veloboard gets its own icon and opens full screen." }),
                el("li", { text: "From then on, every change here (sync, settings, plan, goals) reaches the phone within about a minute while Veloboard is open on this PC." })),
              el("div", { class: "form-row" },
                el("button", { text: "Publish now", onclick: async (e) => { e.target.disabled = true; try { await api("/api/phone/publish", json("POST", {})); } catch (err) { showError(err.message); } paint(); } }),
                el("button", { class: "ghost", text: "Change repository, token or passphrase", onclick: () => paint(true) }),
                el("button", { class: "ghost", text: "Switch off", onclick: async () => {
                  if (!confirm("Stop updating the phone app? The copy already on GitHub stays until you delete the repository.")) return;
                  await api("/api/phone/disable", json("POST", {})); paint(); } })))));
        if (st.running || st.pending) timer = setTimeout(() => paint(), 2500);
        return;
      }
      const repo = el("input", { class: "input", id: "ph-repo", placeholder: "yourname/veloboard-phone", value: st.repo || "" });
      const token = el("input", { class: "input", id: "ph-token", type: "password", autocomplete: "off", placeholder: st.configured ? "(keep the saved token)" : "github_pat_…" });
      const pass = el("input", { class: "input", id: "ph-pass", type: "password", autocomplete: "new-password", placeholder: st.configured ? "(keep the current passphrase)" : "at least 8 characters" });
      const pass2 = el("input", { class: "input", id: "ph-pass2", type: "password", autocomplete: "new-password", placeholder: "repeat passphrase" });
      const msg = el("p", { class: "muted" });
      const save = el("button", { class: "primary", text: st.configured ? "Save and publish" : "Set up phone app", onclick: async () => {
        if (pass.value !== pass2.value) { msg.textContent = "The two passphrases differ."; return; }
        if (!st.configured && pass.value.length < 8) { msg.textContent = "Choose a passphrase of at least 8 characters."; return; }
        save.disabled = true; msg.textContent = "Checking the repository and token…";
        try {
          await api("/api/phone/setup", json("POST", { repo: repo.value, token: token.value || null, passphrase: pass.value || null }));
          paint();
        } catch (e) { msg.textContent = e.message.replace(/^[^:]*: HTTP \d+ /, "").replace(/^\{"detail":"?|"?\}$/g, ""); save.disabled = false; }
      } });
      body.append(...[
        el("p", { class: "explain", text: "Veloboard on your phone, also when this PC is off. After every change this PC uploads an encrypted copy of your data to a GitHub repository of yours; the phone app (installed from Chrome) downloads and decrypts it. Only someone with your passphrase can read it. The phone shows everything but changes are made here." }),
        el("ol", { class: "explain" },
          el("li", {}, "On github.com create a new ", el("b", { text: "public" }), " repository, e.g. ", el("code", { text: "veloboard-phone" }), " (public is needed for the free GitHub Pages that serves the app; your data in it is encrypted)."),
          el("li", {}, "Create a fine-grained token: GitHub › Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token. Repository access: ",
            el("i", { text: "Only select repositories" }), " › that repository. Permissions: ", el("b", { text: "Contents" }), " and ", el("b", { text: "Pages" }), ": Read and write."),
          el("li", { text: "Fill in below and choose a passphrase (you type it once on the phone, or scan the QR code shown after setup)." })),
        el("div", { class: "form-row" }, el("label", { for: "ph-repo", text: "Repository" }), repo),
        el("div", { class: "form-row" }, el("label", { for: "ph-token", text: "GitHub token" }), token),
        el("div", { class: "form-row" }, el("label", { for: "ph-pass", text: "Passphrase" }), pass),
        el("div", { class: "form-row" }, el("label", { for: "ph-pass2", text: "Repeat passphrase" }), pass2),
        st.configured ? el("p", { class: "muted", text: "A new passphrase re-encrypts everything; the phone then asks for it once." }) : null,
        el("div", { class: "form-row" }, save, st.configured ? el("button", { class: "ghost", text: "Cancel", onclick: () => paint() }) : null), msg].filter(Boolean));
    }
    await paint();
    return c;
  }

  // ------------------------------------------------------------ Activity explorer
  const hms = (s) => { if (s == null) return "N/A"; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
  const EXPLORER_COLS = [
    ["date", "Date", (r) => fmtDate(r.date), "text"],
    ["name", "Name", (r) => r.name || "Ride", "text"],
    ["category", "Type", (r) => CAT_LABEL[r.category] + (r.category_override ? " ✎" : ""), "text"],
    ["distance_km", "Distance (km)", (r) => fmt(r.distance_km, 1)],
    ["moving_h", "Moving time", (r) => hms(r.moving_h * 3600)],
    ["elevation_m", "Elevation (m)", (r) => fmt(r.elevation_m)],
    ["avg_speed_kmh", "Avg speed (km/h)", (r) => fmt(r.avg_speed_kmh, 1)],
    ["avg_power_w", "Avg power (W)", (r) => fmt(r.avg_power_w)],
    ["np_w", "NP (W)", (r) => fmt(r.np_w)],
    ["tss", "TSS", (r) => fmt(r.tss)],
    ["avg_hr", "Avg HR (bpm)", (r) => fmt(r.avg_hr)],
  ];

  async function renderExplorer(root) {
    let showHidden = sessionStorage.getItem("cd-exp-hidden") === "1";
    const load = async () => (await api(`/api/explorer?${q()}`)).rides;
    let rides = await load();
    let sort = JSON.parse(sessionStorage.getItem("cd-exp-sort") || '{"k":"date","dir":-1}');
    let search = sessionStorage.getItem("cd-exp-search") || "";
    const searchBox = el("input", { type: "search", class: "input", placeholder: "Search ride name…", "aria-label": "Search rides" });
    searchBox.value = search;
    const hiddenBox = el("input", { type: "checkbox", id: "exp-hidden" }); hiddenBox.checked = showHidden;
    const csv = el("a", { class: "button", text: "Export CSV" });
    const summary = el("p", { class: "muted", style: "margin:6px 0 10px" });
    const tableWrap = el("div", { class: "table-wrap explorer" });
    root.replaceChildren(
      el("div", { class: "toolbar" }, searchBox,
        el("label", { class: "check" }, hiddenBox, el("span", { text: " Show duplicates and excluded rides" })), csv),
      summary, el("article", { class: "card wide" }, tableWrap),
      note("Click a ride for its detail page. Duplicates (double recordings) and rides you excluded are left out of every analysis; tick the box to see them. The CSV contains the rides in the current selection with imported (<i>_garmin</i>) and calculated (<i>_calc</i>) values in separate columns."));
    function paint() {
      const s = search.trim().toLowerCase();
      const rows = rides.filter((r) => (showHidden || (!r.duplicate_of && !r.excluded)) && (!s || (r.name || "").toLowerCase().includes(s)));
      const col = EXPLORER_COLS.find((c) => c[0] === sort.k) || EXPLORER_COLS[0];
      rows.sort((a, b) => {
        const x = a[col[0]], y = b[col[0]];
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
      const counted = rows.filter((r) => !r.duplicate_of && !r.excluded);
      summary.textContent = `${rows.length} rides shown · ${fmt(counted.reduce((a, r) => a + r.distance_km, 0))} km · ${fmt(counted.reduce((a, r) => a + r.moving_h, 0), 1)} h moving` + (rows.length !== counted.length ? ` (totals leave out ${rows.length - counted.length} duplicate/excluded)` : "");
      csv.href = `/api/export/rides.csv?${q(showHidden ? "&include_hidden=true" : "")}`;
      const t = el("table", { class: "sortable" });
      const hr = t.createTHead().insertRow();
      EXPLORER_COLS.forEach(([k, label, , type]) => {
        const th = el("th", { class: type === "text" ? "left" : "", tabindex: "0", role: "button",
          "aria-sort": sort.k === k ? (sort.dir > 0 ? "ascending" : "descending") : "none" });
        th.textContent = label + (sort.k === k ? (sort.dir > 0 ? " ▲" : " ▼") : "");
        const go = () => { sort = { k, dir: sort.k === k ? -sort.dir : (type === "text" && k !== "date" ? 1 : -1) };
          sessionStorage.setItem("cd-exp-sort", JSON.stringify(sort)); paint(); };
        th.addEventListener("click", go); th.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        hr.append(th);
      });
      hr.append(el("th", { class: "left", text: "Data" }));
      const tb = t.createTBody();
      for (const r of rows) {
        const row = tb.insertRow(); row.className = "clickable" + (r.duplicate_of || r.excluded ? " dim" : "");
        row.tabIndex = 0;
        const open = () => { location.hash = `#activity/${r.id}`; };
        row.addEventListener("click", open); row.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
        EXPLORER_COLS.forEach(([k, , f, type], i) => {
          const c = row.insertCell(); c.className = type === "text" ? "left" : "";
          if (k === "category") c.append(el("span", { class: "dot", style: `background:${catColor(r.category)}` }), " ");
          c.append(f(r));
        });
        const flags = [r.has_power && "Power", r.has_hr && "HR", r.has_gps && "GPS"].filter(Boolean).join(" · ");
        const c = row.insertCell(); c.className = "left";
        c.append(flags || "—");
        if (r.duplicate_of) c.append(" ", el("span", { class: "badge", text: "Duplicate" }));
        if (r.excluded) c.append(" ", el("span", { class: "badge", text: "Excluded" }));
      }
      tableWrap.replaceChildren(rows.length ? t : el("p", { class: "muted", style: "padding:20px", text: "No rides match." }));
    }
    searchBox.addEventListener("input", () => { search = searchBox.value; sessionStorage.setItem("cd-exp-search", search); paint(); });
    hiddenBox.addEventListener("change", () => { showHidden = hiddenBox.checked; sessionStorage.setItem("cd-exp-hidden", showHidden ? "1" : "0"); paint(); });
    paint();
  }

  // ------------------------------------------------------------ Activity detail
  const KIND_LABEL = { imported: "Imported", calculated: "Calculated", na: "N/A" };
  const CHANNELS = [
    ["power_w", "Power", "W", "--s7", 0],
    ["heart_rate_bpm", "Heart rate", "bpm", "--s8", 0],
    ["speed_mps", "Speed", "km/h", "--seq-4", 1],
    ["cadence_rpm", "Cadence", "rpm", "--s6", 0],
    ["altitude_m", "Elevation", "m", "--ink-2", 0],
  ];

  async function renderActivity(root) {
    const id = state.param;
    if (!id) { location.hash = "#activities"; return; }
    const d = await api(`/api/activities/${id}/analysis`);
    const S = d.summary;
    const start = d.start ? new Date(d.start) : null;
    root.replaceChildren(el("p", { style: "margin:0 0 10px" }, el("a", { href: "#activities", text: "← Activity explorer" })));
    const head = el("div", { class: "detail-head" },
      el("h2", { class: "detail-title", text: d.name || "Ride" }),
      el("p", { class: "muted" },
        el("span", { class: "dot", style: `background:${catColor(d.category)}` }), ` ${CAT_LABEL[d.category]}${d.platform ? " · " + d.platform : ""} · `,
        start ? start.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "date unknown",
        d.device && !/^\d+$/.test(d.device) ? ` · ${d.device}` : "", " · ", el("a", { href: d.garmin_url, target: "_blank", rel: "noopener", text: "Open in Garmin Connect" })));
    root.append(head);
    if (d.duplicate_of) root.append(note(`<b>Duplicate recording</b> of <a href="#activity/${d.duplicate_of.id}">${esc(d.duplicate_of.name || "another ride")}</a> (${esc(d.duplicate_of.reason || "")}). It is left out of all analyses.`));
    if (d.excluded) root.append(note("<b>Excluded:</b> you left this ride out of all analyses. You can include it again under <i>Data and classification</i> below."));
    if (d.file_status !== "parsed") root.append(note(`<b>No time-series data</b> (file status: ${esc(d.file_status)}${d.file_error ? ", " + esc(d.file_error) : ""}). Only Garmin's summary values are available.`));

    // tiles
    const tiles = el("section", { class: "kpis small" });
    const tile = (label, v, unit, sub, digits = 0) => tiles.append(el("div", { class: "kpi" }, el("div", { class: "label" }, el("span", { text: label })),
      Object.assign(el("div", { class: "value" }), { innerHTML: v == null ? "N/A" : `${typeof v === "string" ? v : fmt(v, digits)}${unit ? `<small>${unit}</small>` : ""}` }),
      el("div", { class: "sub", text: sub })));
    tile("Distance", S.distance_km.value, "km", "Garmin", 1);
    tile("Moving time", S.moving_time_s.value == null ? null : hms(S.moving_time_s.value), "", `elapsed ${hms(S.elapsed_time_s.value)}`);
    tile("Elevation gain", S.elevation_gain_m.value, "m", "Garmin");
    tile("Average speed", S.avg_speed_kmh.value, "km/h", `max ${fmt(S.max_speed_kmh.value, 1)} km/h`, 1);
    tile("Normalized Power", S.np.value, "W", S.np.value == null ? (S.np.note || "no power data") : `avg ${fmt(S.avg_power.value)} W · IF ${fmt(S.if.value, 2)}`);
    tile("TSS", S.tss.value, "", S.tss.value == null ? (S.tss.note || "N/A") : `FTP ${fmt(d.ftp_used && d.ftp_used.w)} W from ${fmtDate(d.ftp_used.valid_from)}`);
    tile("Average heart rate", S.avg_hr.value ?? S.avg_hr_garmin.value, "bpm", `max ${fmt(S.max_hr.value)} bpm`);
    root.append(tiles);

    const g = grid(root);
    // map
    if (d.track) {
      const mc = card(g, "Route", { wide: true, height: 420 });
      mc.card.querySelector("header button").remove();
      const lat = d.track.lat, lon = d.track.lon;
      const span = Math.max(Math.max(...lat) - Math.min(...lat), (Math.max(...lon) - Math.min(...lon)) * Math.cos(lat[0] * Math.PI / 180));
      const zoom = Math.max(3, Math.min(15, Math.log2(360 / Math.max(span, 1e-4)) - 1.2));
      Plotly.react(mc.plot, [
        { type: "scattermap", mode: "lines", lat, lon, line: { width: 4, color: css("--accent") }, hoverinfo: "skip", name: "Route" },
        { type: "scattermap", mode: "markers", lat: [lat[0], lat[lat.length - 1]], lon: [lon[0], lon[lon.length - 1]],
          marker: { size: 12, color: [css("--cat-indoor"), css("--ink")] }, text: ["Start", "Finish"], hovertemplate: "%{text}<extra></extra>" }],
        { margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false, paper_bgcolor: "rgba(0,0,0,0)",
          map: { style: "open-street-map", center: { lat: (Math.max(...lat) + Math.min(...lat)) / 2, lon: (Math.max(...lon) + Math.min(...lon)) / 2 }, zoom } },
        CONFIG);
      g.append(el("p", { class: "muted small wide", text: "Map tiles © OpenStreetMap contributors (loaded from the internet; the route itself comes from your FIT file)." }));
    } else {
      g.append(note(d.category === "outdoor" ? "No GPS track in this recording." : "No GPS track: indoor and virtual rides have no real-world route."));
    }

    // time series: small multiples sharing one x-axis
    const st = d.streams;
    if (st && st.elapsed_s && st.elapsed_s.length) {
      const present = CHANNELS.filter(([k]) => (st[k] || []).some((v) => v != null && v !== 0));
      let xMode = sessionStorage.getItem("cd-act-x") || "time";
      const hasDist = (st.distance_m || []).some((v) => v != null);
      const tc = card(g, "Ride data", { wide: true, views: hasDist ? [["time", "Time"], ["distance", "Distance"]] : null, view: xMode,
        onView: (v) => { xMode = v; sessionStorage.setItem("cd-act-x", v); drawTs(); }, height: Math.max(220, present.length * 150) });
      function drawTs() {
        const x = xMode === "distance" && hasDist ? st.distance_m.map((v) => v == null ? null : v / 1000) : st.elapsed_s.map((s) => s / 60);
        const n = present.length, gap = 0.04, h = (1 - gap * (n - 1)) / n;
        const traces = [], layout = lay({ showlegend: false, hovermode: "x unified", margin: { l: 56, r: 12, t: 8, b: 40 } });
        present.forEach(([k, label, unit, color, dig], i) => {
          const ax = i === 0 ? "" : String(i + 1);
          const y = k === "speed_mps" ? st[k].map((v) => v == null ? null : v * 3.6) : st[k];
          traces.push({ type: "scattergl", mode: "lines", x, y, name: label, xaxis: "x", yaxis: "y" + ax,
            line: { width: 1.5, color: css(color) }, connectgaps: false,
            hovertemplate: `${label}: %{y:.${dig}f} ${unit}<extra></extra>` });
          const top = 1 - i * (h + gap);
          layout["yaxis" + ax] = { ...baseLayout().yaxis, domain: [top - h, top], title: { text: `${label} (${unit})`, font: { size: 11 } },
            rangemode: k === "altitude_m" ? "normal" : "tozero" };
        });
        layout.xaxis = { ...baseLayout().xaxis, anchor: "y" + (n > 1 ? n : ""), title: { text: xMode === "distance" && hasDist ? "Distance (km)" : "Time (min)", font: { size: 11 } } };
        draw(tc.plot, traces, layout);
      }
      drawTs();
      tc.table(["Time", "Distance (km)", ...present.map(([, l, u]) => `${l} (${u})`)],
        st.elapsed_s.map((t, i) => [hms(t), fmt(st.distance_m[i] == null ? null : st.distance_m[i] / 1000, 2),
          ...present.map(([k, , , , dig]) => fmt(st[k][i] == null ? null : k === "speed_mps" ? st[k][i] * 3.6 : st[k][i], dig))]).filter((_, i) => i % 30 === 0));
      g.append(el("p", { class: "muted small wide", text: d.stream_step > 1
        ? `Charts show means over ${d.stream_step} samples (${d.sample_count.toLocaleString("en-GB")} samples in total) to stay fast; every metric is calculated on all samples. Gaps are pauses or missing data, never filled in.`
        : `${d.sample_count.toLocaleString("en-GB")} samples, shown as recorded. Gaps are pauses or missing data, never filled in.` }));
    }

    // best efforts vs all time
    const be = d.best_efforts.filter((b) => b.w != null);
    const bc = card(g, "Best efforts in this ride");
    if (be.length) {
      draw(bc.plot, [
        { type: "scatter", mode: "lines+markers", name: "This ride", x: be.map((b) => b.s), y: be.map((b) => b.w),
          line: { width: 2, color: css("--accent") }, marker: { size: 8 }, customdata: be.map((b) => [DUR_LABEL(b.s), fmt(b.wkg, 2), fmt(b.pct_of_best)]),
          hovertemplate: "<b>%{y:.0f} W</b> · %{customdata[1]} W/kg<br>%{customdata[0]} · %{customdata[2]}% of all-time best<extra></extra>" },
        { type: "scatter", mode: "lines", name: "All-time best", x: be.map((b) => b.s), y: be.map((b) => b.all_time_w),
          line: { width: 2, dash: "dot", color: css("--ink-2") }, hovertemplate: "All-time best %{y:.0f} W<extra></extra>" }],
        lay({ xaxis: { ...baseLayout().xaxis, type: "log", tickvals: [1, 5, 15, 60, 300, 1200, 3600], ticktext: ["1 s", "5 s", "15 s", "1 min", "5 min", "20 min", "1 h"] },
          yaxis: yTitle("W") }));
    } else emptyMsg(bc.plot, S.np.note ? `N/A: ${S.np.note}.` : "N/A: no complete power data in this ride.");
    bc.table(["Duration", "Power (W)", "W/kg", "All-time best (W)", "% of best"], d.best_efforts.map((b) => [DUR_LABEL(b.s), fmt(b.w), fmt(b.wkg, 2), fmt(b.all_time_w), b.pct_of_best == null ? "N/A" : fmt(b.pct_of_best) + "%"]));

    // zones for this ride
    for (const kind of ["power", "hr"]) {
      const z = d.zones[kind];
      const zc = card(g, `Time in ${kind === "hr" ? "heart-rate" : "power"} zones`);
      if (z.note) { emptyMsg(zc.plot, `N/A: ${z.note}.`); continue; }
      const total = z.zones.reduce((a, b) => a + b.s, 0) || 1;
      const unit = kind === "hr" ? "bpm" : "W";
      const lbl = (zz) => `${zz.label.split(" ")[0]} (${zz.upper == null ? zz.lower + "+" : (zz.lower ? zz.lower : "<") + (zz.lower ? "–" : "") + zz.upper})`;
      const colors = zoneColors(z.zones.length);
      draw(zc.plot, [{ type: "bar", orientation: "h", y: z.zones.map(lbl), x: z.zones.map((zz) => zz.s / total * 100),
        customdata: z.zones.map((zz) => hms(zz.s)), marker: { color: colors },
        hovertemplate: `<b>%{x:.0f}%</b> · %{customdata}<extra>%{y} ${unit}</extra>` }],
        lay({ showlegend: false, margin: { l: 110, r: 12, t: 8, b: 36 }, yaxis: { autorange: "reversed", tickfont: { color: css("--ink-2") } },
          xaxis: { ...baseLayout().xaxis, ticksuffix: "%", showgrid: true, gridcolor: css("--grid") } }));
      zc.table(["Zone", `Range (${unit})`, "Time", "Share"], z.zones.map((zz) => [zz.label, lbl(zz).split(" ").slice(1).join(" ").replace(/[()]/g, ""), hms(zz.s), fmt(zz.s / total * 100) + "%"]));
    }

    // all values with their kind
    const mt = el("article", { class: "card wide" }, el("header", {}, el("h2", { text: "All values" })));
    const NAMES = { distance_km: "Distance", moving_time_s: "Moving time", elapsed_time_s: "Elapsed time", elevation_gain_m: "Elevation gain",
      avg_speed_kmh: "Average speed", max_speed_kmh: "Maximum speed", avg_hr_garmin: "Average HR (Garmin)", max_hr: "Maximum HR",
      avg_cadence: "Average cadence", calories: "Calories", avg_temp_c: "Average temperature", avg_power_garmin: "Average power (Garmin)",
      max_power: "Maximum power", np_garmin: "Normalized Power (Garmin)", tss_garmin: "TSS (Garmin)", avg_power: "Average power",
      np: "Normalized Power", if: "Intensity Factor", tss: "Training Stress Score", vi: "Variability index", avg_hr: "Average HR",
      ef: "Efficiency factor (NP ÷ HR)", decoupling_pct: "Aerobic decoupling" };
    const DIG = { distance_km: 2, avg_speed_kmh: 1, max_speed_kmh: 1, if: 2, vi: 2, ef: 2, decoupling_pct: 1, avg_temp_c: 1 };
    const t = el("table");
    const hr = t.createTHead().insertRow(); ["Metric", "Value", "Kind", "Note"].forEach((h, i) => hr.append(el("th", { class: i === 0 || i === 3 ? "left" : "", text: h })));
    const tb = t.createTBody();
    for (const [k, v] of Object.entries(S)) {
      const r = tb.insertRow();
      r.insertCell().outerHTML = `<td class="left">${esc(NAMES[k] || k)}</td>`;
      const vc = r.insertCell(); vc.textContent = v.value == null ? "N/A" : (k.endsWith("_time_s") ? hms(v.value) : `${fmt(v.value, DIG[k] ?? 0)} ${v.unit}`);
      const kc = r.insertCell(); kc.append(el("span", { class: `kind ${v.kind}`, text: KIND_LABEL[v.kind] }));
      const nc = r.insertCell(); nc.className = "left muted"; nc.textContent = v.kind === "na" ? (v.note || "") : (v.kind === "calculated" ? (v.note || v.method || "") : "");
    }
    mt.append(el("div", { class: "table-wrap", style: "max-height:none" }, t),
      el("p", { class: "muted small", text: `FTP used: ${d.ftp_used ? `${fmt(d.ftp_used.w)} W (valid from ${fmtDate(d.ftp_used.valid_from)})` : "none for this date, so IF/TSS/power zones are N/A"}. Weight used: ${d.weight_used ? `${fmt(d.weight_used.kg, 1)} kg (${d.weight_used.source})` : "none, so W/kg is N/A"}.` }));
    g.append(mt);

    // laps
    if (d.laps.length > 1) {
      const lc = el("article", { class: "card" }, el("header", {}, el("h2", { text: `Laps (${d.laps.length})` })));
      const wrapL = el("div", { class: "table-wrap" });
      setTable(wrapL, ["Lap", "Time", "Distance (km)", "Avg speed (km/h)", "Avg power (W)", "Avg HR (bpm)"],
        d.laps.map((l) => [l.index, hms(l.time_s), fmt(l.distance_km, 2), fmt(l.avg_speed_kmh, 1), fmt(l.avg_power_w), fmt(l.avg_hr)]));
      lc.append(wrapL, el("p", { class: "muted small", text: "Lap values as recorded by your device (imported)." }));
      g.append(lc);
    }

    // data & classification
    const dc = el("article", { class: "card" }, el("header", {}, el("h2", { text: "Data and classification" })));
    const sel = el("select", { class: "select", id: "act-cat" });
    [["", `Automatic (${CAT_LABEL[d.category_auto] || "unknown"})`], ...["outdoor", "virtual", "indoor", "other"].map((c) => [c, CAT_LABEL[c]])]
      .forEach(([v, l]) => { const o = el("option", { value: v, text: l }); if ((d.category_override || "") === v) o.selected = true; sel.append(o); });
    const exBox = el("input", { type: "checkbox", id: "act-ex" }); exBox.checked = !!d.excluded;
    dc.append(
      el("div", { class: "form-row" }, el("label", { for: "act-cat", text: "Ride type" }), sel),
      el("p", { class: "muted small", text: `Automatic classification: ${d.category_reason || "no reason recorded"}.` }),
      el("p", {}, el("label", { class: "check" }, exBox, el("span", { text: " Exclude this ride from all analyses (e.g. a faulty recording)" }))),
      el("p", { class: "muted small", text: `Channels: ${["power", "hr", "cadence", "gps"].filter((k) => d.has[k]).map((k) => k === "hr" ? "heart rate" : k === "gps" ? "GPS" : k).join(", ") || "none"}. Garmin type: ${d.garmin_type || "unknown"}.` }),
      el("div", { class: "form-row" }, el("a", { class: "button", href: `/api/activities/${d.id}/samples.csv`, text: "Download time-series (CSV)" })));
    sel.addEventListener("change", async () => {
      try { await api(`/api/activities/${d.id}/category`, json("PATCH", { category: sel.value || null })); route(); }
      catch (e) { showError("Could not change the ride type. " + e.message); }
    });
    exBox.addEventListener("change", async () => {
      try { await api(`/api/activities/${d.id}/excluded`, json("PATCH", { excluded: exBox.checked })); route(); }
      catch (e) { showError("Could not change this setting. " + e.message); }
    });
    g.append(dc);
  }

  // ------------------------------------------------------------ My progress
  const PROG_STATUS = { improving: ["▲", "Improving"], steady: ["■", "No clear change"], slipping: ["▼", "Worse for now"], unknown: ["○", "Not enough data"] };
  const statusPill = (st) => el("span", { class: `pstat ${st}` }, el("i", { "aria-hidden": "true", text: PROG_STATUS[st][0] }), PROG_STATUS[st][1]);
  const dayMonth = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  async function renderProgress(root) {
    const weeks = [6, 8, 12].includes(+localStorage.getItem("cd-progress-weeks")) ? +localStorage.getItem("cd-progress-weeks") : 8;
    const d = await api(`/api/progress?weeks=${weeks}`);
    root.replaceChildren();
    if (!d.has_rides) { root.append(note("No rides yet. Sync your rides first, then this page shows whether you are getting fitter.")); return; }
    const inBlock = (iso) => iso >= d.now[0];
    const muted = css("--ink-2"), ring = { color: css("--surface"), width: 2 };

    // the answer
    const seg = el("div", { class: "seg small", role: "group", "aria-label": "Length of the block" });
    d.options.forEach((w) => {
      const b = el("button", { text: `${w} weeks`, "aria-pressed": String(w === weeks), onclick: () => { localStorage.setItem("cd-progress-weeks", w); renderProgress(root).catch((e) => showError(e.message)); } });
      b.classList.toggle("on", w === weeks);
      seg.append(b);
    });
    root.append(el("section", { class: `prog-hero ${d.verdict.level}` },
      el("div", { class: "prog-mark", "aria-hidden": "true", text: PROG_STATUS[d.verdict.level][0] }),
      el("div", { class: "prog-answer" }, el("h2", { text: d.verdict.title }), el("p", { text: d.verdict.text })),
      el("div", { class: "prog-block" }, el("span", { class: "muted small", text: "Look at the last" }), seg,
        el("span", { class: "muted small", text: `${dayMonth(d.now[0])} to ${fmtDate(d.now[1])}` }))));

    // the three signs
    const signs = el("section", { class: "grid prog-signs" });
    root.append(signs);
    function signCard(key, title, big, unit, caption, opts = {}) {
      const s = d.signs[key], c = card(signs, title, { height: 210, ...opts });
      const value = el("div", { class: "prog-big" }, el("b", { text: big }), unit ? el("small", { text: unit }) : null, el("span", { class: "muted", text: caption }));
      c.plot.before(el("div", { class: "prog-head" }, statusPill(s.status), value, el("p", { class: "prog-text", text: s.text })));
      return c;
    }
    const small = (extra = {}) => lay({ margin: { l: 40, r: 10, t: 10, b: 30 }, legend: { ...baseLayout().legend, y: -0.2 }, ...extra });
    const dots = (name, pts, get, color, hover) => ({ type: "scatter", mode: "markers", name, x: pts.map((p) => p.date), y: pts.map(get),
      customdata: pts.map((p) => [esc(p.name || "Ride"), fmtDate(p.date), hover ? hover(p) : ""]), marker: { color, size: 10, line: ring } });
    const split = (pts) => [["Earlier", pts.filter((p) => !inBlock(p.date)), css("--prog-before")], [`Last ${weeks} weeks`, pts.filter((p) => inBlock(p.date)), css("--accent")]].filter(([, p]) => p.length);
    const refLine = (y, text) => ({ shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: y, y1: y, line: { color: muted, width: 1.5, dash: "dash" } }],
      annotations: [{ xref: "paper", x: 0, xanchor: "left", y, yanchor: "top", text, showarrow: false, font: { size: 11, color: muted } }] });

    const h = d.signs.heart;
    const hc = signCard("heart", "Fewer heartbeats for the same power?", h.now_hr == null ? "N/A" : fmt(h.now_hr), h.now_hr == null ? "" : "bpm",
      h.benchmark_w ? `at ${h.benchmark_w} W${h.prev_hr == null ? "" : ` · was ${fmt(h.prev_hr)}`}` : "");
    if (h.rides.length) {
      const hrs = h.rides.map((r) => r.hr).concat(h.target_hr ? [h.target_hr] : []);
      draw(hc.plot, split(h.rides).map(([n, p, c]) => ({ ...dots(n, p, (r) => r.hr, c, (r) => `${fmt(r.np_w)} W, ${fmt(r.hours * 60)} min`),
        hovertemplate: "<b>%{y:.0f} bpm</b> at %{customdata[2]}<br>%{customdata[0]}<br>%{customdata[1]}<extra></extra>" })),
        small({ xaxis: dateX(), yaxis: yTitle("bpm, lower is better", { range: [Math.min(...hrs) - 6, Math.max(...hrs) + 4] }), ...(h.target_hr ? refLine(h.target_hr, `Clear progress: ${h.target_hr} bpm or lower`) : {}) }));
    } else emptyMsg(hc.plot, "No comparable trainer rides yet.");
    hc.table(["Date", "Ride", "Power (W)", "Heart rate (bpm)"], h.rides.slice().reverse().map((r) => [fmtDate(r.date), r.name, fmt(r.np_w), fmt(r.hr)]));

    const e = d.signs.efforts, bars = e.curve.filter((c) => c.before || c.now), top = e.top || e.curve.find((c) => c.duration_s === 1200);
    const ec = signCard("efforts", "More power when you go all-out?", top.now ? fmt(top.now.value) : "N/A", top.now ? "W" : "",
      top.now ? `for ${top.label}${top.before ? ` · was ${fmt(top.before.value)}` : ""}` : "", { views: [["cmp", "Then and now"], ["time", "Over time"]], view: "cmp", onView: drawEfforts });
    function drawEfforts(v) {
      if (!bars.length) { emptyMsg(ec.plot, "No rides with complete power data yet."); return; }
      if (v === "cmp") {
        const bar = (name, k, color) => ({ type: "bar", name, x: bars.map((c) => c.label), y: bars.map((c) => c[k] && c[k].value), marker: { color },
          customdata: bars.map((c) => c[k] ? [esc(c[k].name || "Ride"), fmtDate(c[k].date)] : ["", ""]),
          hovertemplate: `<b>%{y:.0f} W</b> for %{x}<br>%{customdata[0]}<br>%{customdata[1]}<extra>${name}</extra>` });
        draw(ec.plot, [bar("Year before", "before", css("--prog-before")), bar(`Last ${weeks} weeks`, "now", css("--accent"))],
          small({ barmode: "group", bargroupgap: 0.08, xaxis: { ...baseLayout().xaxis, type: "category" }, yaxis: yTitle("W") }));
        ec.table(["Effort", "Year before (W)", `Last ${weeks} weeks (W)`, "Difference"], bars.map((c) => [c.label, c.before ? `${fmt(c.before.value)} (${dayMonth(c.before.date)})` : "N/A",
          c.now ? `${fmt(c.now.value)} (${dayMonth(c.now.date)})` : "N/A", c.gain_w == null ? "" : `${c.gain_w > 0 ? "+" : ""}${fmt(c.gain_w)}`]));
      } else {
        draw(ec.plot, e.progression.filter((p) => p.points.length).map((p, i) => ({ type: "scatter", mode: "lines+markers", name: p.label,
          x: [...p.points.map((q2) => q2.date), d.now[1]], y: [...p.points.map((q2) => q2.value), p.points[p.points.length - 1].value],
          line: { shape: "hv", width: 2, color: css(SLOT[i]) }, marker: { size: [...p.points.map(() => 8), 0], line: ring },
          customdata: [...p.points.map((q2) => esc(q2.name || "Ride")), "Still your best today"], hovertemplate: `<b>%{y:.0f} W</b> for ${p.label}<br>%{customdata}<br>%{x|%d %b %Y}<extra></extra>` })),
          small({ xaxis: dateX(), yaxis: yTitle("W, best so far", { rangemode: "normal" }) }));
        ec.table(["Date", "Effort", "New best (W)", "Ride"], e.progression.flatMap((p) => p.points.map((q2) => [q2.date, p.label, fmt(q2.value), q2.name])).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map((r) => [fmtDate(r[0]), ...r.slice(1)]));
      }
    }
    drawEfforts("cmp");

    const n = d.signs.endurance;
    const nc = signCard("endurance", "Still strong on tired legs?", n.now ? fmt(n.now.value) : "N/A", n.now ? "W" : "",
      n.now ? `for 20 min after 2 h${n.before ? ` · was ${fmt(n.before.value)}` : ""}` : "", { views: [["late", "After 2 h"], ["drift", "Heart rate drift"]], view: "late", onView: drawLate });
    function drawLate(v) {
      const late = v === "late", pts = late ? n.rides : n.decoupling;
      nc.table(late ? ["Date", "Ride", "Best 20 min after 2 h (W)"] : ["Date", "Ride", "Drift (%)", "Power (W)"],
        pts.slice().reverse().map((r) => [fmtDate(r.date), r.name, fmt(r.value, late ? 0 : 1), ...(late ? [] : [fmt(r.power_w)])]));
      if (!pts.length) { emptyMsg(nc.plot, late ? "No long rides with power yet." : "No ride yet with 70 steady minutes and even power."); return; }
      const ys = pts.map((p) => p.value);
      draw(nc.plot, split(pts).map(([name, p, c]) => ({ ...dots(name, p, (r) => r.value, c, (r) => late ? "" : ` at ${fmt(r.power_w)} W`),
        hovertemplate: `<b>%{y:${late ? ".0f} W" : ".1f} %"}</b>%{customdata[2]}<br>%{customdata[0]}<br>%{customdata[1]}<extra></extra>` })),
        small({ xaxis: dateX(), yaxis: late ? yTitle("W, best 20 min", { range: [Math.min(...ys) - 20, Math.max(...ys) + 20] }) : yTitle("%, lower is better", { range: [Math.min(0, ...ys) - 1.5, Math.max(6, ...ys) + 1.5] }),
          ...(late ? {} : refLine(5, "Under 5%: strong endurance")) }));
    }
    drawLate("late");

    // wins, targets, next rides, work done
    const g = el("section", { class: "grid prog-more" });
    root.append(g);
    const box = (title, sub) => { const c = el("article", { class: "card" }, el("header", {}, el("h2", { text: title }), sub ? el("span", { class: "muted small", text: sub }) : null)); g.append(c); return c; };
    const val = (v, unit) => `${fmt(v, unit === "km" ? 1 : 0)} ${unit}`;

    const wc = box("Your latest wins", d.wins_in_block ? `${d.wins_in_block} in the last ${weeks} weeks` : "");
    if (!d.wins.length) wc.append(el("p", { class: "muted", text: "Beat one of your bests and it appears here." }));
    const wl = el("ol", { class: "wins" });
    d.wins.slice(0, 6).forEach((w) => wl.append(el("li", { class: inBlock(w.date) ? "new" : "" }, el("a", { href: `#activity/${w.id}` },
      el("span", { class: "win-what" }, el("b", { text: w.what }), el("small", { class: "muted", text: `${fmtDate(w.date)} · ${w.name || "Ride"}` })),
      el("span", { class: "win-val" }, el("b", { text: val(w.value, w.unit) }), el("small", { text: `▲ ${val(w.value - w.previous, w.unit)}` }))))));
    wc.append(wl);

    const tc = box("Within reach", "Next step above your best of the last year");
    d.targets.forEach((t) => {
      const pct = Math.max(3, Math.min(100, (t.value - t.start) / (t.target - t.start) * 100));
      // subtract the numbers as shown, so 283 W and 290 W always read "7 W to go"
      const dg = t.unit === "km" ? 1 : 0, left = t.target - +t.value.toFixed(dg);
      tc.append(el("div", { class: "reach" },
        el("div", { class: "reach-top" }, el("b", { text: t.what }), el("span", { text: `${val(t.value, t.unit)} → ${fmt(t.target)} ${t.unit}${t.from_goal ? " (your goal)" : ""}` })),
        el("div", { class: "meter", role: "img", "aria-label": `${val(left, t.unit)} to go` }, el("div", { class: "fill", style: `width:${pct}%` })),
        el("small", { class: "muted", text: `${val(left, t.unit)} to go` })));
    });
    if (!d.targets.length) tc.append(el("p", { class: "muted", text: "Appears after your first rides with power." }));

    const nx = box("What to ride next", "These rides show progress best");
    d.next.forEach((s) => nx.append(el("div", { class: "nextride" + (s.due_now ? " due" : "") },
      el("div", { class: "reach-top" }, el("b", { text: s.title }), el("span", { class: "due-tag", text: s.due_now ? "Due now" : `By ${dayMonth(s.due)}` })),
      el("p", { class: "muted", text: s.text + (s.last ? ` Last one: ${dayMonth(s.last)}.` : "") }))));

    const f = d.effort, wk = box("The work behind it", `Last ${weeks} weeks`);
    const stat = (v, unit, label, cmp) => el("div", { class: "work" }, el("div", { class: "prog-big" }, el("b", { text: v }), el("small", { text: unit })), el("div", { text: label }), el("small", { class: "muted", text: cmp }));
    wk.append(el("div", { class: "workrow" },
      stat(fmt(f.now.hours, 1), "h", "riding time", `${fmt(f.previous.hours, 1)} h in the ${weeks} weeks before`),
      stat(fmt(f.now.distance_km), "km", "distance", `${fmt(f.previous.distance_km)} km before`),
      stat(fmt(f.now.rides), "", "rides", `${fmt(f.previous.rides)} before`),
      stat(fmt(f.week_streak), "", `week${f.week_streak === 1 ? "" : "s"} in a row with a ride`, "keep it going")),
      el("p", { class: "muted small", text: "This is what you put in, not proof of fitness. The three signs above show what you get out of it." }));

    root.append(el("details", { class: "goal-hist explain" }, el("summary", { text: "How this page decides" }), Object.assign(el("div"), { innerHTML: `
      <h3>Fewer heartbeats</h3>Only steady trainer rides of 40 to 75 minutes within 5 W of each other are compared (variability index up to 1.05), and the middle value of this block is set against the block before. Under 3% difference counts as normal variation. It takes at least 2 rides in each block.
      <h3>More power</h3>Your best 5, 20 and 60 minutes in this block against your best of the year before it. At least 2% more counts as better. A lower value never counts as worse, because it usually means you did not go all-out.
      <h3>Tired legs</h3>Your best 20 minutes that start after 2 hours of riding, compared in the same way. Heart rate drift is only shown for rides with about the same power in both halves.
      <h3>Good to know</h3>Pedals and trainer can differ by a few percent, so a small gain between an outdoor and a trainer ride may be the power meter.` })));
  }

  // ------------------------------------------------------------ Goals
  const PERIOD_LABEL = { week: "every week", month: "every month", year: "every year", by_date: "by a date" };
  function goalCard(g, gl, reload) {
    const unitFmt = (v) => v == null ? "N/A" : `${fmt(v, g.unit === "h" || (g.unit === "km" && v < 100) ? 1 : 0)} ${g.unit}`;
    const scope = g.period === "by_date" ? `by ${fmtDate(g.end_date)}` : g.period_label;
    const title = `${g.kind_label} · ${scope}${g.category ? " · " + CAT_LABEL[g.category] + " only" : ""}`;
    const del = el("button", { class: "ghost small", text: "Delete", "aria-label": `Delete goal ${title}` });
    const c = el("article", { class: "card goal" + (g.daily && g.daily.length > 1 && g.kind !== "ftp" ? "" : "") },
      el("header", {}, el("h2", { text: title }), del));
    del.addEventListener("click", async () => {
      if (!confirm(`Delete the goal "${title}"?`)) return;
      try { await api(`/api/goals/${g.id}`, { method: "DELETE" }); reload(); } catch (e) { showError("Could not delete the goal. " + e.message); }
    });
    const pct = g.pct == null ? 0 : Math.min(100, g.pct);
    const big = el("div", { class: "goal-big" });
    big.innerHTML = `<b>${esc(unitFmt(g.current))}</b> <span class="muted">of ${esc(unitFmt(g.target))}</span> <span class="goal-pct">${g.pct == null ? "N/A" : fmt(g.pct) + "%"}</span>`;
    const meter = el("div", { class: "meter", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)),
      "aria-label": `${title}: ${g.pct == null ? "N/A" : fmt(g.pct) + "%"}` }, el("div", { class: "fill", style: `width:${pct}%` }));
    if (g.expected != null) meter.append(el("div", { class: "pace", style: `left:${Math.min(100, g.expected / g.target * 100)}%`, title: "Pace line: where you would be at an even pace" }));
    c.append(big, meter);
    const lines = el("ul", { class: "goal-lines" });
    const li = (html) => { const x = el("li"); x.innerHTML = html; lines.append(x); };
    if (g.achieved) li("✓ <b>Target reached.</b>");
    if (g.expected != null && !g.achieved) li(g.delta >= 0 ? `▲ <b>Ahead</b> of an even pace by ${esc(unitFmt(g.delta))}.` : `▼ <b>Behind</b> an even pace by ${esc(unitFmt(-g.delta))}.`);
    if (g.projected != null && !g.achieved) li(`Projection <span class="kind calculated">estimate</span>: about ${esc(unitFmt(g.projected))} by ${fmtDate(g.period_end)} at your current rate.`);
    if (g.needed_per_week != null && !g.achieved) li(`Needed: ${esc(unitFmt(g.needed_per_week))} per week for the remaining ${fmt(g.days_left / 7, 1)} weeks.`);
    if (g.days_left != null) li(`${g.days_left} day${g.days_left === 1 ? "" : "s"} left in this ${g.period === "by_date" ? "goal" : g.period}.`);
    c.append(lines);
    if (g.kind !== "ftp" && g.daily && g.daily.length > 1) {
      const plot = el("div", { class: "plot", style: "height:200px" });
      c.append(plot);
      const x = g.daily.map((d) => d[0]), y = g.daily.map((d) => d[1]);
      const traces = [{ type: "scatter", mode: "lines", name: "You", x, y, line: { width: 2, color: css("--accent"), shape: "hv" },
        hovertemplate: `<b>%{y:.1f} ${g.unit}</b><br>%{x|%d %b %Y}<extra></extra>` }];
      if (KINDS_SUM.has(g.kind)) traces.push({ type: "scatter", mode: "lines", name: "Even pace to target", x: [g.period_start, g.period_end], y: [0, g.target],
        line: { width: 1.5, dash: "dot", color: css("--ink-2") }, hoverinfo: "skip" });
      else traces.push({ type: "scatter", mode: "lines", name: "Target", x: [g.period_start, g.period_end], y: [g.target, g.target],
        line: { width: 1.5, dash: "dot", color: css("--ink-2") }, hoverinfo: "skip" });
      // draw once the card is in the page, so Plotly sizes it to the card
      requestAnimationFrame(() => draw(plot, traces, lay({ margin: { l: 48, r: 12, t: 8, b: 30 }, xaxis: { ...dateX(), range: [g.period_start, g.period_end] }, yaxis: yTitle(g.unit, { rangemode: "tozero" }),
        legend: { ...baseLayout().legend, orientation: "h", y: -0.25 } })));
    }
    if (g.history && g.history.length) {
      const done = g.history.filter((h) => h.achieved).length;
      const det = el("details", { class: "goal-hist" }, el("summary", { text: `Earlier ${g.period}s: target reached ${done} of ${g.history.length}` }));
      const w = el("div", { class: "table-wrap" });
      setTable(w, ["Period", "Value", "Target reached"], g.history.slice(0, 24).map((h) => [h.label + (h.partial ? " (partial)" : ""), unitFmt(h.value), h.achieved ? "✓ yes" : "no"]));
      det.append(w); c.append(det);
    }
    if (g.note) c.append(el("p", { class: "muted small", text: g.note }));
    c.append(el("p", { class: "muted small", text: g.explain }));
    return c;
  }
  const KINDS_SUM = new Set(["distance", "hours", "elevation", "rides", "tss"]);

  async function renderGoals(root) {
    const reload = () => renderGoals(root);
    const data = await api("/api/goals");
    root.replaceChildren();
    const g = grid(root);
    if (!data.goals.length) g.append(note("No goals yet. Add one below, for example <b>8,000 km every year</b>, <b>30 hours every month</b>, or <b>FTP 280 W by 1 June</b>. Progress is calculated from your synced rides (duplicates and excluded rides left out)."));
    for (const goal of data.goals) g.append(goalCard(goal, data, reload));

    // add form
    const f = el("article", { class: "card" }, el("header", {}, el("h2", { text: "Add a goal" })));
    const kind = el("select", { class: "select", id: "g-kind" });
    data.kinds.forEach((k) => kind.append(el("option", { value: k.key, text: `${k.label} (${k.unit})` })));
    const period = el("select", { class: "select", id: "g-period" });
    data.periods.forEach((p) => period.append(el("option", { value: p, text: PERIOD_LABEL[p] })));
    period.value = "year";
    const target = el("input", { class: "input", id: "g-target", type: "number", min: "0", step: "any", placeholder: "e.g. 8000" });
    const cat = el("select", { class: "select", id: "g-cat" });
    [["", "All ride types"], ...["outdoor", "virtual", "indoor", "other"].map((c) => [c, CAT_LABEL[c] + " only"])].forEach(([v, l]) => cat.append(el("option", { value: v, text: l })));
    const endRow = el("div", { class: "form-row" }, el("label", { for: "g-end", text: "Target date" }), el("input", { class: "input", id: "g-end", type: "date" }));
    const noteIn = el("input", { class: "input", id: "g-note", type: "text", placeholder: "optional" });
    const sync = () => {
      const isFtp = kind.value === "ftp";
      if (isFtp) period.value = "by_date";
      period.disabled = isFtp;
      endRow.hidden = period.value !== "by_date";
      cat.disabled = isFtp;
    };
    kind.addEventListener("change", sync); period.addEventListener("change", sync);
    const save = el("button", { text: "Add goal" });
    save.addEventListener("click", async () => {
      const body = { kind: kind.value, period: period.value, target: +target.value, category: cat.value || null, note: noteIn.value || null };
      if (period.value === "by_date") body.end_date = $("#g-end").value || null;
      if (!(body.target > 0)) { showError("Enter a target above 0."); return; }
      if (body.period === "by_date" && !body.end_date) { showError("Choose a target date."); return; }
      try { await api("/api/goals", json("POST", body)); reload(); } catch (e) { showError("Could not add the goal. " + e.message); }
    });
    f.append(
      el("div", { class: "form-row" }, el("label", { for: "g-kind", text: "What" }), kind),
      el("div", { class: "form-row" }, el("label", { for: "g-period", text: "When" }), period),
      endRow,
      el("div", { class: "form-row" }, el("label", { for: "g-target", text: "Target" }), target),
      el("div", { class: "form-row" }, el("label", { for: "g-cat", text: "Rides counted" }), cat),
      el("div", { class: "form-row" }, el("label", { for: "g-note", text: "Note" }), noteIn),
      el("div", { class: "form-row" }, save),
      el("p", { class: "muted small", text: "Weekly, monthly and yearly goals repeat: you see this period's progress and how earlier periods went. A goal with a target date runs once, from today until that date. Weeks start on Monday." }));
    sync();
    g.append(f);
  }

  // ------------------------------------------------------------ Training calendar
  // MyWhoosh power-zone colours (Z1 grey … Z7 purple); edges in fraction of FTP.
  const ZONE_SEQ = ["--pz-1", "--pz-2", "--pz-3", "--pz-4", "--pz-5", "--pz-6", "--pz-7"];
  const ZONE_NAMES = ["Recovery", "Endurance", "Tempo", "Threshold", "VO2max", "Anaerobic", "Neuromuscular"];
  const ZONE_EDGES = [0.55, 0.75, 0.90, 1.05, 1.20, 1.50];
  const zoneOf = (f) => { const i = ZONE_EDGES.findIndex((e) => f < e); return i < 0 ? 6 : i; };
  const STATUS = { done: ["✓", "Done"], partial: ["◐", "Partly done"], missed: ["✗", "Missed"], planned: ["○", "Planned"],
    open: ["○", "Not ticked"], rest: ["", "Rest"] };
  const isoD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoD(d); };
  const mondayOf = (iso) => { const d = new Date(iso + "T00:00:00"); const wd = (d.getDay() + 6) % 7; return addDays(iso, -wd); };
  const minLabel = (m) => m == null ? "" : m >= 60 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}` : `${Math.round(m)} min`;
  const pct = (f) => `${Math.round(f * 100)}%`;
  const stepTarget = (st, ftp) => {
    const p = st.ramp ? `${pct(st.lo)} → ${pct(st.hi)}` : st.lo === st.hi ? pct(st.lo) : `${pct(st.lo)}–${pct(st.hi)}`;
    const w = ftp == null ? "" : st.ramp ? `${Math.round(st.lo * ftp)} → ${Math.round(st.hi * ftp)} W` : st.lo === st.hi ? `${Math.round(st.lo * ftp)} W` : `${Math.round(st.lo * ftp)}–${Math.round(st.hi * ftp)} W`;
    return [p, w];
  };

  /** Small SVG workout profile (blocks, height = intensity, colour = zone). */
  function profileSvg(flat, { w = 160, h = 34 } = {}) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`); svg.setAttribute("width", "100%"); svg.setAttribute("height", h);
    svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true"); svg.classList.add("profile");
    const total = flat.reduce((a, s) => a + s.dur, 0) || 1;
    const top = Math.max(1.3, ...flat.map((s) => Math.max(s.lo, s.hi)));
    const Y = (f) => h - (f / top) * h;
    for (const s of flat) {
      const x0 = s.start / total * w, x1 = (s.start + s.dur) / total * w;
      const y0 = s.ramp ? s.lo : (s.lo + s.hi) / 2, y1 = s.ramp ? s.hi : y0;
      const poly = document.createElementNS(NS, "polygon");
      poly.setAttribute("points", `${x0},${h} ${x0},${Y(y0)} ${x1},${Y(y1)} ${x1},${h}`);
      poly.setAttribute("fill", css(ZONE_SEQ[zoneOf((y0 + y1) / 2)]));
      poly.setAttribute("stroke", css("--surface")); poly.setAttribute("stroke-width", "0.6");
      svg.append(poly);
    }
    return svg;
  }

  /** Big interactive workout chart (Plotly): blocks in W (or %FTP), optional ride power on top. */
  function workoutChart(plotEl, w, cmp) {
    const ftp = w.ftp_w, unit = ftp ? "W" : "% FTP", k = ftp || 100;
    const traces = [];
    for (const s of w.flat) {
      const x0 = s.start / 60, x1 = (s.start + s.dur) / 60;
      const y0 = (s.ramp ? s.lo : (s.lo + s.hi) / 2) * k, y1 = (s.ramp ? s.hi : (s.lo + s.hi) / 2) * k;
      const [p, ww] = stepTarget(s, ftp);
      const tip = `<b>${s.label ? esc(s.label) + " · " : ""}${minLabel(s.dur / 60) || s.dur + " s"}${s.dur < 60 ? ` (${s.dur} s)` : ""}</b><br>${p} FTP${ww ? " · " + ww : ""}${s.cad ? `<br>Cadence ${s.cad}+ rpm` : ""}`;
      traces.push({ type: "scatter", mode: "lines", x: [x0, x0, x1, x1, x0], y: [0, y0, y1, 0, 0], fill: "toself",
        fillcolor: css(ZONE_SEQ[zoneOf((y0 + y1) / 2 / k)]), line: { width: 0.8, color: css("--surface") },
        hoveron: "fills", hoverinfo: "text", text: tip, showlegend: false, name: "" });
    }
    if (cmp && cmp.has_power) {
      const xs = cmp.power_10s.map((_, i) => (i * cmp.step_s + cmp.step_s / 2) / 60);
      traces.push({ type: "scatter", mode: "lines", name: "Your ride (10-s mean, pauses removed)", x: xs,
        y: ftp ? cmp.power_10s : cmp.power_10s.map((v) => null), line: { width: 1.5, color: css("--ink") },
        hovertemplate: "%{y:.0f} W at %{x:.0f} min<extra>Your ride</extra>", showlegend: true });
    }
    if (ftp) traces.push({ type: "scatter", mode: "lines", name: `FTP ${Math.round(ftp)} W`, x: [0, Math.max(...w.flat.map((s) => (s.start + s.dur) / 60), cmp && cmp.moving_s ? cmp.moving_s / 60 : 0)],
      y: [ftp, ftp], line: { width: 1, dash: "dot", color: css("--ink-2") }, hoverinfo: "skip" });
    draw(plotEl, traces, lay({ hovermode: "closest", margin: { l: 52, r: 12, t: 8, b: 40 },
      xaxis: { ...baseLayout().xaxis, title: { text: "Time (min)", font: { size: 11 } }, rangemode: "tozero" },
      yaxis: yTitle(unit, { rangemode: "tozero" }), legend: { ...baseLayout().legend, orientation: "h", y: -0.22 } }));
  }

  function dialog(title) {
    const d = el("dialog", { class: "dlg", "aria-label": title });
    const close = el("button", { class: "ghost small", text: "Close", onclick: () => d.close() });
    const body = el("div", { class: "dlg-body" });
    d.append(el("header", {}, el("h2", { text: title }), close), body);
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    return { d, body };
  }

  let planCtx = null;   // { reload }

  async function openWorkout(id) {
    const w = await api(`/api/plan/workout/${id}`);
    const { d, body } = dialog(w.title);
    d.showModal();
    const st = STATUS[w.status] || ["", w.status];
    body.append(el("p", { class: "muted" }, `${new Date(w.day + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · `,
      el("span", { class: "badge", text: `${st[0]} ${st[1]}`.trim() }),
      w.sport === "ride" && w.planned_min ? ` · ${minLabel(w.planned_min)} planned` : "",
      w.tss_est != null ? ` · TSS ≈ ${fmt(w.tss_est)} (estimate)` : "", w.if_est != null ? ` · IF ≈ ${fmt(w.if_est, 2)}` : ""));
    if (w.details) body.append(el("p", { text: w.details }));
    const cmp = w.comparison;
    if (w.flat.length) {
      const plot = el("div", { class: "plot", style: "height:300px" });
      body.append(plot);
      requestAnimationFrame(() => workoutChart(plot, w, cmp));
      if (!w.ftp_w) body.append(note("No FTP is set for this date, so targets are shown as % of FTP. Add your FTP under <a href=\"#settings\">Settings</a>."));
      // steps table
      const t = el("table");
      const hr = t.createTHead().insertRow();
      ["#", "Step", "Duration", "Target", "Watts", "Cadence", ...(cmp && cmp.per_step ? ["Your avg", "In band"] : [])].forEach((h, i) => hr.append(el("th", { class: i === 1 ? "left" : "", text: h })));
      const tb = t.createTBody();
      w.flat.forEach((s, i) => {
        const r = tb.insertRow(); const [p, ww] = stepTarget(s, w.ftp_w);
        const a = cmp && cmp.per_step ? cmp.per_step[i] : null;
        [String(i + 1), s.label || (s.ramp ? "ramp" : ""), s.dur < 60 ? `${s.dur} s` : minLabel(s.dur / 60), p, ww || "N/A", s.cad ? `${s.cad}+ rpm` : "",
          ...(cmp && cmp.per_step ? [a ? `${fmt(a.avg_w)} W${a.covered_s < s.dur ? " (part)" : ""}` : "not reached", a && a.in_band_pct != null ? fmt(a.in_band_pct) + "%" : ""] : [])]
          .forEach((v, j) => { const c = r.insertCell(); c.textContent = v; if (j === 1) c.className = "left"; });
      });
      const det = el("details", {}, el("summary", { text: `Steps (${w.flat.length})` }), el("div", { class: "table-wrap" }, t));
      body.append(det);
      if (w.zone_s) {
        const tot = w.zone_s.reduce((a, b) => a + b, 0) || 1;
        body.append(el("p", { class: "muted small", text: "Planned time per zone: " + w.zone_s.map((v, i) => v ? `Z${i + 1} ${minLabel(v / 60) || Math.round(v) + " s"} (${Math.round(v / tot * 100)}%)` : null).filter(Boolean).join(" · ") }));
      }
    }
    // ride
    if (w.ride) {
      const r = w.ride;
      const box = el("div", { class: "ridebox" }, el("h3", { text: "Your ride" }),
        el("p", {}, el("a", { href: `#activity/${r.id}`, text: r.name || "Ride", onclick: () => d.close() }),
          ` · ${CAT_LABEL[r.category]} · ${minLabel(r.moving_min)} moving of ${minLabel(w.planned_min)} planned (${fmt(r.moving_min / w.planned_min * 100)}%)`,
          r.np_w ? ` · NP ${fmt(r.np_w)} W` : "", r.tss ? ` · TSS ${fmt(r.tss)}${w.tss_est ? ` (plan ≈ ${fmt(w.tss_est)})` : ""}` : ""));
      if (cmp && cmp.main_band) {
        const mb = cmp.main_band;
        box.append(el("p", {}, `Time in the session's main target (${fmt(mb.lo_w)}–${fmt(mb.hi_w)} W): `, el("b", { text: `${minLabel(mb.actual_s / 60) || mb.actual_s + " s"}` }), ` of ${minLabel(mb.planned_s / 60)} planned.`));
      }
      if (cmp && cmp.note) box.append(el("p", { class: "muted", text: cmp.note }));
      if (cmp && cmp.has_power) box.append(el("p", { class: "muted small", text: "The ride is lined up with the workout from your first pedal stroke, with pauses removed. On the trainer (MyWhoosh/ERG) this matches step by step; outdoors it is only a rough guide, so use the time-in-target line." }));
      body.append(box);
    }
    // controls
    const done = el("input", { type: "checkbox", id: "wk-done" }); done.checked = !!w.done_manual;
    const notes = el("textarea", { class: "input", rows: "2", id: "wk-notes", placeholder: "Notes (e.g. felt strong, HRM didn't connect)" }); notes.value = w.notes || "";
    const link = el("select", { class: "select", id: "wk-link" });
    const opts = [["", "Automatic"], ...(w.ride ? [[String(w.ride.id), `${w.ride.name} (${minLabel(w.ride.moving_min)})`]] : []),
      ...w.unplanned_same_day.map((r) => [String(r.id), `${r.name} (${minLabel(r.moving_min)})`])];
    opts.forEach(([v, l]) => { const o = el("option", { value: v, text: l }); if (String(w.activity_link || "") === v) o.selected = true; link.append(o); });
    const save = async (patch) => { try { await api(`/api/plan/workout/${w.id}`, json("PATCH", patch)); planCtx && planCtx.reload(); } catch (e) { showError(e.message); } };
    done.addEventListener("change", () => save({ done_manual: done.checked || null }));
    link.addEventListener("change", () => save({ activity_id: link.value ? +link.value : null }).then(() => { d.close(); openWorkout(w.id); }));
    const moveIn = el("input", { type: "date", class: "input small-input", value: w.day, "aria-label": "Date" });
    body.append(el("div", { class: "dlg-controls" },
      el("label", { class: "check" }, done, el("span", { text: w.sport === "ride" ? " Mark as done myself (e.g. ride not recorded)" : " Done" })),
      w.sport === "ride" ? el("div", { class: "form-row" }, el("label", { for: "wk-link", text: "Ride for this session" }), link) : null,
      notes, el("div", { class: "btnrow" },
        el("button", { text: "Save notes", onclick: () => save({ notes: notes.value || null }) }),
        el("button", { text: "Edit workout", onclick: () => { d.close(); editWorkout(w); } }),
        moveIn,
        el("button", { text: "Move", onclick: async () => { await save({ day: moveIn.value }); d.close(); } }),
        el("button", { text: "Copy", onclick: async () => { try { await api(`/api/plan/workout/${w.id}/copy`, json("POST", { day: moveIn.value })); planCtx && planCtx.reload(); d.close(); } catch (e) { showError(e.message); } } }),
        el("button", { class: "danger", text: "Delete", onclick: async () => { if (!confirm(`Delete "${w.title}" on ${w.day}?`)) return; await api(`/api/plan/workout/${w.id}`, { method: "DELETE" }); planCtx && planCtx.reload(); d.close(); } }))));
  }

  async function editWorkout(w0, dayIso) {
    const isNew = !w0;
    const w = w0 || { day: dayIso, sport: "ride", title: "", details: "", text: "", planned_min: null };
    const { d, body } = dialog(isNew ? "Add session" : `Edit: ${w.title}`);
    const templates = await api("/api/plan/templates");
    const tpl = el("select", { class: "select" }); tpl.append(el("option", { value: "", text: "Start from a template…" }));
    templates.forEach((t, i) => tpl.append(el("option", { value: String(i), text: t.title })));
    const day = el("input", { type: "date", class: "input", value: w.day });
    const sport = el("select", { class: "select" });
    [["ride", "Ride (structured workout)"], ["cross", "Cross-training"], ["rest", "Rest"]].forEach(([v, l]) => { const o = el("option", { value: v, text: l }); if (w.sport === v) o.selected = true; sport.append(o); });
    const title = el("input", { class: "input", value: w.title || "", placeholder: "e.g. Sweet spot 3x12" });
    const details = el("textarea", { class: "input", rows: "2", placeholder: "Description (optional)" }); details.value = w.details || "";
    const text = el("textarea", { class: "input mono", rows: "7", spellcheck: "false", placeholder: "15m ramp 45-70%\n3x(12m 88-94%, 5m 50%)\n10m ramp 60-40%" }); text.value = w.text || "";
    const mins = el("input", { class: "input", type: "number", min: "0", value: w.steps ? "" : (w.planned_min ?? ""), placeholder: "minutes" });
    const preview = el("div", { class: "editor-preview" });
    const msg = el("p", { class: "muted small" });
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const isRide = sport.value === "ride";
        $$(".ride-only", body).forEach((x) => { x.hidden = !isRide; });
        if (!isRide || !text.value.trim()) { preview.replaceChildren(); msg.textContent = isRide ? "Empty: give the planned minutes instead, or write steps." : ""; return; }
        const r = await api("/api/plan/parse", json("POST", { text: text.value }));
        if (!r.ok) { msg.textContent = "⚠ " + r.error; msg.classList.add("warn"); return; }
        msg.classList.remove("warn");
        preview.replaceChildren(profileSvg(r.flat, { w: 600, h: 90 }));
        msg.textContent = `${minLabel(r.stats.duration_s / 60)} · TSS ≈ ${fmt(r.stats.tss_est)} · IF ≈ ${fmt(r.stats.if_est, 2)} (estimates from the targets)`;
      }, 250);
    };
    tpl.addEventListener("change", () => { const t = templates[+tpl.value]; if (!t) return; sport.value = t.sport; text.value = t.text; if (!title.value) title.value = t.title; refresh(); });
    [text, sport].forEach((x) => x.addEventListener("input", refresh)); sport.addEventListener("change", refresh);
    const saveBtn = el("button", { class: "primary", text: isNew ? "Add session" : "Save" });
    saveBtn.addEventListener("click", async () => {
      const payload = { day: day.value, sport: sport.value, title: title.value || (templates[+tpl.value] || {}).title || "Session",
        details: details.value || null, text: sport.value === "ride" ? text.value : "", planned_min: mins.value ? +mins.value : null };
      try {
        if (isNew) await api("/api/plan/workout", json("POST", payload));
        else await api(`/api/plan/workout/${w.id}`, json("PATCH", payload));
        d.close(); planCtx && planCtx.reload();
      } catch (e) { msg.textContent = "⚠ " + e.message.replace(/^.*HTTP \d+ /, ""); msg.classList.add("warn"); }
    });
    body.append(
      el("div", { class: "form-row" }, el("label", { text: "Template" }), tpl),
      el("div", { class: "form-row" }, el("label", { text: "Date" }), day),
      el("div", { class: "form-row" }, el("label", { text: "Type" }), sport),
      el("div", { class: "form-row" }, el("label", { text: "Title" }), title),
      el("div", { class: "form-row" }, el("label", { text: "Description" }), details),
      el("div", { class: "ride-only" }, el("label", { class: "lbl", text: "Workout steps" }), text, preview, msg,
        el("details", { class: "small" }, el("summary", { text: "How to write steps" }),
          el("p", { class: "muted", html: "" }))),
      el("div", { class: "form-row" }, el("label", { text: "Planned minutes (if no steps)" }), mins),
      el("div", { class: "btnrow" }, saveBtn, el("button", { text: "Cancel", onclick: () => d.close() })));
    body.querySelector("details.small p").innerHTML = "One step per line: <code>12m 88-94%</code> (ride inside the band), <code>15m ramp 45-70%</code> (power rises from 45 to 70%), <code>45m 65%</code>. Durations: <code>30s</code>, <code>12m</code>, <code>1h30m</code>, <code>2.5h</code>. Repeats: <code>4x(4m 110%, 4m 50%)</code>. Optional cadence <code>@100rpm</code> and a label in quotes <code>\"warm-up\"</code>. All % are of the FTP valid on the day.";
    d.showModal();
    refresh();
  }

  function zoneLegend() {
    const pcts = ["< 55%", "55–75%", "75–90%", "90–105%", "105–120%", "120–150%", "> 150%"];
    return el("div", { class: "zone-legend", "aria-label": "Power zone colours" },
      ...ZONE_SEQ.map((v, i) => el("span", { title: `${pcts[i]} FTP` }, el("i", { style: `background:var(${v})` }), `Z${i + 1} ${ZONE_NAMES[i]} (${pcts[i]})`)));
  }

  async function renderPlan(root) {
    let view = sessionStorage.getItem("cd-plan-view") || "month";
    const todayIso = isoD(new Date());
    let anchor = sessionStorage.getItem("cd-plan-anchor") || todayIso;
    const reload = () => paint();
    planCtx = { reload };
    const title = el("h2", { class: "plan-title" });
    const viewSeg = el("div", { class: "seg small" });
    [["month", "Month"], ["week", "Week"], ["weeks", "Weekly overview"]].forEach(([v, l]) => {
      const b = el("button", { text: l, "data-v": v, onclick: () => { view = v; sessionStorage.setItem("cd-plan-view", v); paint(); } });
      viewSeg.append(b);
    });
    const step = (dir) => { const d = new Date(anchor + "T00:00:00");
      if (view === "week") d.setDate(d.getDate() + 7 * dir); else if (view === "weeks") d.setDate(d.getDate() + 28 * dir); else d.setMonth(d.getMonth() + dir, 1);
      anchor = isoD(d); sessionStorage.setItem("cd-plan-anchor", anchor); paint(); };
    const file = el("input", { type: "file", accept: ".xlsx", hidden: "" });
    file.addEventListener("change", async () => {
      const f = file.files[0]; if (!f) return;
      const buf = new Uint8Array(await f.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      if (!confirm(`Import ${f.name}? Sessions already in the calendar on the dates this file covers are replaced.`)) { file.value = ""; return; }
      try {
        const r = await api("/api/plan/import", json("POST", { filename: f.name, data_b64: btoa(bin), replace: true }));
        alert(`Imported ${r.imported} days (${r.start} to ${r.end}), ${r.structured} as structured workouts.` + (r.unparsed.length ? `\n\nThese kept their text and minutes because the steps could not be read:\n${r.unparsed.join("\n")}` : ""));
        anchor = r.start; sessionStorage.setItem("cd-plan-anchor", anchor); paint();
      } catch (e) { showError(e.message); }
      file.value = "";
    });
    async function removeAll() {
      try {
        const sm = await api("/api/plan/summary");
        if (!sm.sessions && !sm.week_labels) { alert("The calendar has no planned sessions."); return; }
        if (!confirm(`Remove all ${sm.sessions} planned sessions (${sm.first ? `${fmtDate(sm.first)} to ${fmtDate(sm.last)}` : "none"}) and the phase/focus labels of ${sm.week_labels} weeks?\n\nYour synced rides are not affected. This cannot be undone.`)) return;
        const r = await api("/api/plan/workouts", { method: "DELETE" });
        alert(`Removed ${r.deleted} sessions and ${r.week_labels_deleted} week labels.`);
        paint();
      } catch (e) { showError(e.message); }
    }
    const body = el("div", { class: "plan-body" });
    root.replaceChildren(el("div", { class: "toolbar" },
      el("button", { text: "‹", "aria-label": "Previous", onclick: () => step(-1) }), title,
      el("button", { text: "›", "aria-label": "Next", onclick: () => step(1) }),
      el("button", { text: "Today", onclick: () => { anchor = todayIso; sessionStorage.setItem("cd-plan-anchor", anchor); paint(); } }),
      viewSeg, el("span", { class: "spacer" }),
      el("button", { text: "Add session", onclick: () => editWorkout(null, anchor >= todayIso ? anchor : todayIso) }),
      el("button", { text: "Import Excel plan", onclick: () => file.click() }), file,
      el("button", { class: "danger", text: "Remove all sessions", onclick: removeAll })),
      body,
      zoneLegend(),
      note("Target watts use the FTP valid on each day (Settings). Ride sessions are ticked off automatically from your synced rides (≥ 80% of the planned time = done); tick cross-training yourself. TSS and IF of a planned workout are estimates from its targets."));

    async function paint() {
      $$("button", viewSeg).forEach((b) => b.classList.toggle("on", b.dataset.v === view));
      let start, end;
      const a = new Date(anchor + "T00:00:00");
      if (view === "month") {
        const first = isoD(new Date(a.getFullYear(), a.getMonth(), 1)), last = isoD(new Date(a.getFullYear(), a.getMonth() + 1, 0));
        start = mondayOf(first); end = addDays(mondayOf(last), 6);
        title.textContent = a.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      } else if (view === "week") {
        start = mondayOf(anchor); end = addDays(start, 6);
        title.textContent = `Week of ${fmtDate(start)}`;
      } else {
        start = addDays(mondayOf(anchor), -7 * 8); end = addDays(mondayOf(anchor), 7 * 8 - 1);
        title.textContent = `${fmtDate(start)} – ${fmtDate(end)}`;
      }
      const cal = await api(`/api/plan?start=${start}&end=${end}`);
      if (view === "month") paintMonth(cal, a.getMonth());
      else if (view === "week") paintWeek(cal);
      else paintWeeks(cal);
    }

    function chip(w) {
      const st = STATUS[w.status] || ["", ""];
      const c = el("button", { class: `chip ${w.sport} st-${w.status}`, title: `${w.title} · ${st[1]}`, onclick: (e) => { e.stopPropagation(); openWorkout(w.id); } });
      c.append(el("span", { class: "chip-top" }, el("span", { class: "chip-title", text: w.title }), el("span", { class: "chip-st", text: st[0], "aria-label": st[1] })));
      if (w.flat.length) c.append(profileSvg(w.flat));
      const sub = [w.sport === "ride" && w.planned_min ? minLabel(w.planned_min) : "", w.ride ? `rode ${minLabel(w.ride.moving_min)}` : ""].filter(Boolean).join(" · ");
      if (sub) c.append(el("span", { class: "chip-sub", text: sub }));
      return c;
    }
    function unplannedChip(r) {
      return el("a", { class: "chip unplanned", href: `#activity/${r.id}`, title: "Ride without a planned session" },
        el("span", { class: "chip-title", text: `+ ${r.name || "Ride"}` }), el("span", { class: "chip-sub", text: `${minLabel(r.moving_min)} · unplanned` }));
    }

    function paintMonth(cal, month) {
      const grid = el("div", { class: "cal", role: "grid" });
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Week"].forEach((h) => grid.append(el("div", { class: "cal-h", text: h })));
      cal.days.forEach((d, i) => {
        const dt = new Date(d.date + "T00:00:00");
        const cell = el("div", { class: "cal-d" + (dt.getMonth() !== month ? " out" : "") + (d.date === cal.today ? " today" : ""), tabindex: "-1" },
          el("span", { class: "cal-n", text: String(dt.getDate()) }));
        d.workouts.forEach((w) => cell.append(chip(w)));
        d.unplanned.forEach((r) => cell.append(unplannedChip(r)));
        const add = el("button", { class: "cal-add", text: "+", title: `Add a session on ${fmtDate(d.date)}`, "aria-label": `Add a session on ${fmtDate(d.date)}`, onclick: () => editWorkout(null, d.date) });
        cell.append(add);
        grid.append(cell);
        if (i % 7 === 6) {
          const wk = cal.weeks[Math.floor(i / 7)];
          grid.append(el("div", { class: "cal-w" + (/recovery/i.test(wk.focus || "") ? " recovery" : "") },
            wk.phase ? el("span", { class: "muted small", text: wk.phase }) : null,
            wk.focus ? el("span", { class: "small", text: wk.focus }) : null,
            el("span", { class: "small" }, el("b", { text: `${fmt(wk.done_h, 1)} / ${fmt(wk.planned_h, 1)} h` })),
            wk.completion != null ? el("div", { class: "meter thin" }, el("div", { class: "fill", style: `width:${Math.min(100, wk.completion * 100)}%` })) : null,
            el("span", { class: "muted small", text: `TSS ${fmt(wk.tss_actual)}${wk.tss_planned_est ? ` / ≈${fmt(wk.tss_planned_est)}` : ""}` })));
        }
      });
      body.replaceChildren(grid);
    }

    function paintWeek(cal) {
      const wk = cal.weeks[0];
      const wrap = el("div", { class: "weekview" });
      const phase = el("input", { class: "input", value: wk.phase || "", placeholder: "Phase (e.g. 2 Build)" });
      const focus = el("input", { class: "input", value: wk.focus || "", placeholder: "Focus of this week" });
      wrap.append(el("div", { class: "toolbar" }, phase, focus, el("button", { text: "Save week", onclick: async () => { await api(`/api/plan/week/${wk.week_start}`, json("PUT", { phase: phase.value, focus: focus.value })); paint(); } }),
        el("span", { class: "muted", text: `${fmt(wk.done_h, 1)} of ${fmt(wk.planned_h, 1)} h planned riding done · ${wk.sessions_done}/${wk.sessions} ride sessions · TSS ${fmt(wk.tss_actual)} (plan ≈ ${fmt(wk.tss_planned_est)})` })));
      for (const d of cal.days) {
        const row = el("div", { class: "wv-day" + (d.date === cal.today ? " today" : "") },
          el("div", { class: "wv-date" }, el("b", { text: new Date(d.date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short" }) }), el("span", { class: "muted", text: fmtDate(d.date) }),
            el("button", { class: "ghost small", text: "+ Add", onclick: () => editWorkout(null, d.date) })));
        const list = el("div", { class: "wv-items" });
        for (const w of d.workouts) {
          const st = STATUS[w.status] || ["", ""];
          const card = el("button", { class: `wv-item st-${w.status}`, onclick: () => openWorkout(w.id) },
            el("div", { class: "wv-head" }, el("b", { text: w.title }), w.sport === "rest" ? null : el("span", { class: "badge", text: `${st[0]} ${st[1]}`.trim() }),
              el("span", { class: "muted", text: [w.sport === "ride" && w.planned_min ? minLabel(w.planned_min) : "", w.tss_est ? `TSS ≈ ${fmt(w.tss_est)}` : "",
                w.main_band && w.ftp_w ? `main: ${Math.round(w.main_band.lo * w.ftp_w)}–${Math.round(w.main_band.hi * w.ftp_w)} W` : "",
                w.ride ? `rode ${minLabel(w.ride.moving_min)}${w.ride.np_w ? `, NP ${fmt(w.ride.np_w)} W` : ""}` : ""].filter(Boolean).join(" · ") })));
          if (w.flat.length) card.append(profileSvg(w.flat, { w: 600, h: 60 }));
          if (w.details) card.append(el("span", { class: "muted small", text: w.details }));
          if (w.notes) card.append(el("span", { class: "small", text: "📝 " + w.notes }));
          list.append(card);
        }
        d.unplanned.forEach((r) => list.append(unplannedChip(r)));
        if (!d.workouts.length && !d.unplanned.length) list.append(el("span", { class: "muted small", text: "Nothing planned" }));
        row.append(list); wrap.append(row);
      }
      body.replaceChildren(wrap);
    }

    function paintWeeks(cal) {
      const weeks = cal.weeks;
      const c = el("article", { class: "card wide" }, el("header", {}, el("h2", { text: "Planned vs done riding per week" })));
      const plot = el("div", { class: "plot", style: "height:280px" });
      c.append(plot);
      const t = el("table");
      const hr = t.createTHead().insertRow();
      ["Week", "Phase", "Focus", "Planned h", "Done h", "Completion", "Sessions done", "TSS plan (est.)", "TSS actual"].forEach((h, i) => hr.append(el("th", { class: i < 3 ? "left" : "", text: h })));
      const tb = t.createTBody();
      weeks.forEach((wk) => {
        const r = tb.insertRow(); r.className = "clickable" + (/recovery/i.test(wk.focus || "") ? " recovery" : "");
        r.addEventListener("click", () => { anchor = wk.week_start; view = "week"; sessionStorage.setItem("cd-plan-view", view); sessionStorage.setItem("cd-plan-anchor", anchor); paint(); });
        [fmtDate(wk.week_start), wk.phase || "", wk.focus || "", fmt(wk.planned_h, 1), fmt(wk.done_h, 1), wk.completion == null ? "—" : fmt(wk.completion * 100) + "%",
          wk.sessions ? `${wk.sessions_done}/${wk.sessions}` : "—", wk.tss_planned_est ? fmt(wk.tss_planned_est) : "—", fmt(wk.tss_actual)]
          .forEach((v, i) => { const cc = r.insertCell(); cc.textContent = v; if (i < 3) cc.className = "left"; });
      });
      c.append(el("div", { class: "table-wrap", style: "max-height:none" }, t));
      body.replaceChildren(c);
      const x = weeks.map((w) => w.week_start);
      requestAnimationFrame(() => draw(plot, [
        { type: "bar", name: "Planned", x, y: weeks.map((w) => w.planned_h), marker: { color: css("--seq-2") }, hovertemplate: "Planned %{y:.1f} h<extra>%{x|%d %b}</extra>" },
        { type: "bar", name: "Done (as planned)", x, y: weeks.map((w) => w.done_h), marker: { color: css("--accent") }, hovertemplate: "Done %{y:.1f} h<extra>%{x|%d %b}</extra>" }],
        lay({ barmode: "group", bargap: 0.25, xaxis: dateX(), yaxis: yTitle("hours"), legend: { ...baseLayout().legend, orientation: "h", y: -0.2 } })));
    }
    await paint();
  }

  // ------------------------------------------------------------ registry
  const wrap = (fn) => async (root) => {
    root.classList.add("loading");
    try { await fn(root); } catch (e) { showError("Could not load this page. " + e.message); }
    finally { root.classList.remove("loading"); }
  };
  window.PAGE_IMPL = {
    performance: { title: "Performance", render: wrap(renderPerformance) },
    power: { title: "Power analysis", render: wrap(renderPower) },
    "training-load": { title: "Training load", render: wrap(renderLoad), bucket: true },
    "heart-rate": { title: "Heart rate analysis", render: wrap(renderHeart) },
    endurance: { title: "Endurance", render: wrap(renderEndurance) },
    records: { title: "Personal records", render: wrap(renderRecords), filters: false },
    settings: { title: "Settings", render: wrap(renderSettings), filters: false },
    activities: { title: "Activity explorer", render: wrap(renderExplorer) },
    plan: { title: "Training calendar", render: wrap(renderPlan), filters: false },
    progress: { title: "My progress", render: wrap(renderProgress), filters: false },
    goals: { title: "Goals", render: wrap(renderGoals), filters: false },
    activity: { title: "Ride details", render: wrap(renderActivity), filters: false, nav: "activities" },
  };
})();
