"use strict";
// Veloboard motion and chart styling: purely visual. Wraps Plotly.react so every chart in the app
// gets gradient area fills, hover spike lines and a short entrance animation (bars grow, lines draw in).
// Data, hover values and interactions are left exactly as each page defines them.
(function () {
  if (!window.Plotly) return;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  // "#rrggbb" / "#rrggbbaa" / "rgb(a)" -> [r, g, b] or null
  function rgb(c) {
    if (typeof c !== "string") return null;
    c = c.trim();
    let m = c.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = c.match(/^rgba?\(([^)]+)\)$/i);
    if (m) return m[1].split(",").slice(0, 3).map((x) => parseFloat(x));
    return null;
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  function enliven(traces, layout) {
    let dense = false;
    for (const t of traces || []) {
      if (!t || (t.type && t.type !== "scatter" && t.type !== "scattergl")) continue;
      if ((t.x && t.x.length > 1500) || (t.y && t.y.length > 1500)) dense = true;
      // area under a line: replace the flat tint by a gradient that fades towards the axis
      if ((t.fill === "tozeroy" || t.fill === "tonexty") && !t.fillgradient) {
        const base = rgb((t.line && t.line.color) || t.fillcolor);
        if (base) {
          t.fillgradient = { type: "vertical", colorscale: [[0, rgba(base, 0.02)], [1, rgba(base, 0.32)]] };
        }
      }
    }
    if (layout && layout.hovermode && String(layout.hovermode).startsWith("x")) {
      for (const k of Object.keys(layout)) {
        if (/^xaxis\d*$/.test(k) && layout[k] && layout[k].showspikes === undefined) {
          Object.assign(layout[k], { showspikes: true, spikemode: "across", spikesnap: "cursor",
            spikethickness: 1, spikedash: "dot", spikecolor: cssVar("--ink-2") });
        }
      }
    }
    return dense;
  }

  // a short signature of the data, so a chart only animates when what it shows changes
  function signature(traces) {
    try {
      return (traces || []).map((t) => `${t.type}|${t.name}|${(t.y || t.values || t.z || []).length}|${JSON.stringify((t.y || t.values || t.x || []).slice(0, 40))}`).join("#");
    } catch (e) { return String(Math.random()); }
  }

  function animate(div) {
    if (reduce || !div.animate) return;
    const ease = "cubic-bezier(.2,.8,.2,1)";
    // bars grow from the axis line. All segments of a stack share that origin, so a stacked bar grows as one.
    // In Plotly's bar paths the first point (M x,y) lies on the segment's base; the most common base is the axis.
    const bars = [];
    div.querySelectorAll(".barlayer .trace .point path").forEach((p) => {
      const m = (p.getAttribute("d") || "").match(/^M\s*([-\d.e]+)[ ,]([-\d.e]+)\s*([VH])/i);
      if (m) bars.push({ p, x: +m[1], y: +m[2], vertical: m[3].toUpperCase() === "V" });
    });
    const mode = (vals) => { const c = new Map(); let best = null, n = 0;
      for (const v of vals) { const k = Math.round(v * 2) / 2, x = (c.get(k) || 0) + 1; c.set(k, x); if (x > n) { n = x; best = k; } } return best; };
    const baseY = mode(bars.filter((b) => b.vertical).map((b) => b.y));
    const baseX = mode(bars.filter((b) => !b.vertical).map((b) => b.x));
    const pos = bars.map((b) => (b.vertical ? b.x : -b.y));
    const lo = Math.min(...pos), span = Math.max(...pos) - lo || 1;
    bars.forEach((b, i) => {
      b.p.style.transformBox = "view-box";
      b.p.style.transformOrigin = b.vertical ? `${b.x}px ${baseY}px` : `${baseX}px ${b.y}px`;
      b.p.animate([{ transform: b.vertical ? "scaleY(0)" : "scaleX(0)" }, { transform: "none" }],
        { duration: 650, delay: ((pos[i] - lo) / span) * 380, easing: ease, fill: "backwards" });
    });
    // lines draw themselves in from left to right
    div.querySelectorAll(".scatterlayer .js-line").forEach((p) => {
      if (p.style.strokeDasharray && p.style.strokeDasharray !== "none" && p.style.strokeDasharray !== "0px") return; // dashed: keep
      let len = 0;
      try { len = p.getTotalLength(); } catch (e) { return; }
      if (!len || !isFinite(len)) return;
      const a = p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len },
                           { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }],
        { duration: 900, easing: ease, fill: "none" });
      a.onfinish = () => { p.style.strokeDashoffset = ""; };
    });
    // area fills, markers, pies and heatmaps fade/scale in
    div.querySelectorAll(".scatterlayer .js-fill").forEach((p) =>
      p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 150, easing: ease, fill: "backwards" }));
    div.querySelectorAll(".scatterlayer .points").forEach((g) =>
      g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 200, easing: ease, fill: "backwards" }));
    div.querySelectorAll(".pielayer .slice").forEach((s, i) =>
      s.animate([{ opacity: 0, transform: "scale(.85)" }, { opacity: 1, transform: "none" }],
        { duration: 600, delay: i * 70, easing: ease, fill: "backwards" }));
    div.querySelectorAll(".heatmaplayer image, .heatmaplayer .hm").forEach((s) =>
      s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: ease, fill: "backwards" }));
  }

  const origReact = Plotly.react.bind(Plotly);
  Plotly.react = function (div, traces, layout, config) {
    const el = typeof div === "string" ? document.getElementById(div) : div;
    const dense = enliven(traces, layout);
    if (el && el.classList) el.classList.toggle("dense", dense);
    const sig = signature(traces);
    const changed = el && el.__vbSig !== sig;
    if (el) el.__vbSig = sig;
    const out = origReact(div, traces, layout, config);
    if (changed && el) Promise.resolve(out).then(() => requestAnimationFrame(() => animate(el)));
    return out;
  };

  // KPI numbers count up from zero when they change
  window.VBCountUp = function (root) {
    if (reduce) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (/^\s*-?[\d,]+(\.\d+)?\s*$/.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const raw = n.nodeValue, txt = raw.trim(), lead = raw.slice(0, raw.indexOf(txt)), tail = raw.slice(raw.indexOf(txt) + txt.length);
      const dec = (txt.split(".")[1] || "").length;
      const target = parseFloat(txt.replace(/,/g, ""));
      if (!isFinite(target) || target === 0) continue;
      const pad = /^0\d/.test(txt) ? txt.length : 0;  // keep "05" minutes padded
      const t0 = performance.now(), dur = 700;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        let s = (target * e).toLocaleString("en-GB", { minimumFractionDigits: dec, maximumFractionDigits: dec });
        if (pad) s = s.padStart(pad, "0");
        n.nodeValue = k < 1 ? lead + s + tail : raw;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  };
})();
