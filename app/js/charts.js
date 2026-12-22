// Hand-built SVG charts. Thin marks, recessive axes, direct labels, hover crosshair.
const NS = "http://www.w3.org/2000/svg";
export function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
export const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

function ticks(lo, hi, n) {
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * Multi-series line chart with hover crosshair.
 * series: [{name, color, values:[y], dash}], x: [x values]
 */
export function lineChart(svg, { x, series, yLabel, xLabel, xFmt = (v) => v, yFmt = (v) => v, shade, vline, zero = false, yDomain }) {
  svg.innerHTML = "";
  const [W, H] = svg.viewBox.baseVal ? [svg.viewBox.baseVal.width, svg.viewBox.baseVal.height] : [520, 220];
  const m = { l: 46, r: 92, t: 12, b: 30 };
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  let [ylo, yhi] = yDomain ?? [Math.min(...all), Math.max(...all)];
  const pad = (yhi - ylo) * 0.08 || 1;
  if (!yDomain) { ylo -= pad; yhi += pad; }
  const sx = scale(x[0], x[x.length - 1], m.l, W - m.r), sy = scale(ylo, yhi, H - m.b, m.t);
  const g = el("g", { class: "axis" }, svg);
  for (const t of ticks(ylo, yhi, 4)) {
    el("line", { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t), class: "gridline" }, g);
    el("text", { x: m.l - 8, y: sy(t) + 4, "text-anchor": "end" }, g).textContent = yFmt(t);
  }
  for (const t of ticks(x[0], x[x.length - 1], 6)) {
    el("text", { x: sx(t), y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = xFmt(t);
  }
  if (xLabel) el("text", { x: W - m.r, y: H + 12, "text-anchor": "end" }, g).textContent = xLabel;
  if (yLabel) el("text", { x: m.l - 40, y: m.t - 2, "text-anchor": "start" }, g).textContent = yLabel;
  if (shade) {
    const r = el("rect", { x: sx(shade[0]), width: sx(shade[1]) - sx(shade[0]), y: m.t, height: H - m.b - m.t, fill: "rgba(236,238,237,0.05)" }, svg);
    if (shade[2]) el("text", { x: sx(shade[0]) + 4, y: m.t + 11, class: "lab", style: "font-size:10.5px" }, svg).textContent = shade[2];
    r.setAttribute("pointer-events", "none");
  }
  if (zero && ylo < 0 && yhi > 0) el("line", { x1: m.l, x2: W - m.r, y1: sy(0), y2: sy(0), class: "zero" }, svg);
  if (vline !== undefined) el("line", { x1: sx(vline), x2: sx(vline), y1: m.t, y2: H - m.b, class: "cue" }, svg);
  const labelYs = [];
  for (const s of series) {
    const d = s.values.map((v, i) => `${i ? "L" : "M"}${sx(x[i]).toFixed(1)},${sy(v).toFixed(1)}`).join("");
    el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": s.dash }, svg);
    let ly = sy(s.values[s.values.length - 1]);
    for (const o of labelYs) if (Math.abs(o - ly) < 14) ly = o + (ly >= o ? 14 : -14);
    labelYs.push(ly);
    el("circle", { cx: W - m.r + 8, cy: ly - 4, r: 4, fill: s.color }, svg);
    el("text", { x: W - m.r + 16, y: ly, class: "lab strong" }, svg).textContent = s.name;
  }
  // hover
  const cross = el("line", { y1: m.t, y2: H - m.b, stroke: "var(--ink)", "stroke-width": 1, opacity: 0 }, svg);
  const dots = series.map((s) => el("circle", { r: 4, fill: s.color, stroke: "var(--paper)", "stroke-width": 2, opacity: 0 }, svg));
  const tip = el("g", { opacity: 0 }, svg);
  const tipBg = el("rect", { rx: 2, fill: "var(--ink)" }, tip);
  const tipT = el("text", { fill: "var(--paper)", style: "font:11px var(--mono)" }, tip);
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (ev) => {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    let i = 0, best = Infinity;
    x.forEach((xv, j) => { const d = Math.abs(sx(xv) - p.x); if (d < best) { best = d; i = j; } });
    cross.setAttribute("x1", sx(x[i])); cross.setAttribute("x2", sx(x[i])); cross.setAttribute("opacity", 0.5);
    series.forEach((s, j) => { dots[j].setAttribute("cx", sx(x[i])); dots[j].setAttribute("cy", sy(s.values[i])); dots[j].setAttribute("opacity", 1); });
    tipT.innerHTML = "";
    const lines = [xFmt(x[i]), ...series.map((s) => `${s.name}: ${yFmt(s.values[i])}`)];
    lines.forEach((ln, j) => { const ts = el("tspan", { x: 8, dy: j ? 14 : 0 }, tipT); ts.textContent = ln; });
    const tx = Math.min(sx(x[i]) + 10, W - m.r - 150);
    tipT.setAttribute("y", 16);
    tip.setAttribute("transform", `translate(${tx},${m.t + 4})`);
    tipBg.setAttribute("width", 150); tipBg.setAttribute("height", 10 + lines.length * 14);
    tip.setAttribute("opacity", 1);
  });
  hit.addEventListener("pointerleave", () => {
    cross.setAttribute("opacity", 0); tip.setAttribute("opacity", 0); dots.forEach((d) => d.setAttribute("opacity", 0));
  });
}

/**
 * Direct end labels in a right-hand column that never overlap.
 * items: [{name, color, dash, x, y}] where (x, y) is the series end point.
 */
export function endLabels(svg, items, { x, top, bottom, gap = 14, size = 11 }) {
  const labs = items.map((it) => ({ ...it, ly: it.y })).sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < labs.length; i++) labs[i].ly = Math.max(labs[i].ly, labs[i - 1].ly + gap);
  const over = labs.length ? labs[labs.length - 1].ly - bottom : 0;
  if (over > 0) labs.forEach((l) => (l.ly -= over));
  if (labs.length && labs[0].ly < top) { labs[0].ly = top; for (let i = 1; i < labs.length; i++) labs[i].ly = Math.max(labs[i].ly, labs[i - 1].ly + gap); }
  for (const l of labs) {
    if (l.x !== undefined && Math.abs(l.x - x) > 2 || Math.abs(l.ly - l.y) > 1) el("path", { d: `M${l.x + 3},${l.y}L${x - 3},${l.ly}`, stroke: l.color, "stroke-width": 0.75, fill: "none", opacity: 0.45 }, svg);
    if (l.swatch !== false) el("line", { x1: x, x2: x + 14, y1: l.ly, y2: l.ly, stroke: l.color, "stroke-width": 2, "stroke-dasharray": l.dash }, svg);
    el("text", { x: x + (l.swatch === false ? 0 : 19), y: l.ly + 4, class: l.cls || "lab strong", style: `font-size:${size}px` }, svg).textContent = l.name;
  }
}
