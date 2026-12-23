// Scalp/cap drawing shared by every view.
import { el } from "./charts.js";
import { headOutlinePath, divCss } from "./topo.js";

export const VIEWBOX = "-1.42 -1.42 2.84 2.84";

export function drawHeadOutline(svg, { stroke = "var(--ink)", w = 0.012 } = {}) {
  const g = el("g", { fill: "none", stroke, "stroke-width": w, "stroke-linejoin": "round", class: "head" }, svg);
  el("circle", { cx: 0, cy: 0, r: 1.0 }, g);
  const o = headOutlinePath();
  el("path", { d: o.nose }, g); el("path", { d: o.earL }, g); el("path", { d: o.earR }, g);
  return g;
}

/**
 * names: string[], xy: [x,y][] in head units (front = +y). Returns the <g> per electrode.
 * opts: interactive, r, labels, onClick(i), onHover(i|null, g), numbers (map i -> label inside dot)
 */
export function buildCap(svg, names, xy, { interactive = false, r = 0.045, labels = true, onClick, onHover } = {}) {
  svg.innerHTML = "";
  svg.setAttribute("viewBox", VIEWBOX);
  drawHeadOutline(svg);
  const nodes = [];
  names.forEach((name, i) => {
    if (!xy[i]) { nodes.push(null); return; }
    const [x, y] = xy[i];
    const g = el("g", { class: "el", transform: `translate(${x},${-y})`, "data-i": i }, svg);
    if (interactive) el("circle", { class: "hit", r: r * 1.8 }, g);
    el("circle", { class: "dot", r: interactive ? r * 0.78 : r }, g);
    if (labels) el("text", { y: -r - 0.018, class: "nm" }, g).textContent = name;
    if (interactive) {
      g.setAttribute("tabindex", 0);
      g.setAttribute("role", "checkbox");
      g.setAttribute("aria-label", name);
      g.addEventListener("click", () => onClick(i));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(i); } });
      g.addEventListener("pointerenter", () => onHover?.(i, g));
      g.addEventListener("focus", () => onHover?.(i, g));
      g.addEventListener("pointerleave", () => onHover?.(null));
      g.addEventListener("blur", () => onHover?.(null));
    }
    nodes.push(g);
  });
  return nodes;
}

export function markSelection(nodes, sel) {
  nodes.forEach((g, i) => {
    if (!g) return;
    const on = sel.has(i);
    g.classList.toggle("on", on);
    if (g.hasAttribute("role")) g.setAttribute("aria-checked", on);
  });
}

export function rampLegend(host, lo, hi, text) {
  host.innerHTML = "";
  const stops = Array.from({ length: 11 }, (_, i) => divCss(-1 + i / 5)).join(",");
  const span = (t) => Object.assign(document.createElement("span"), { textContent: t });
  host.append(span(lo));
  const r = document.createElement("span");
  r.className = "ramp";
  r.style.background = `linear-gradient(90deg, ${stops})`;
  host.append(r, span(hi));
  if (text) host.append(Object.assign(span(text), { className: "ramp-text" }));
}

// small dot-only overlay for topomaps
export function overlayDots(svg, xy, { mark = -1 } = {}) {
  svg.innerHTML = "";
  svg.setAttribute("viewBox", VIEWBOX);
  drawHeadOutline(svg, { w: 0.014 });
  xy.forEach(([x, y], i) => el("circle", {
    cx: x, cy: -y, r: i === mark ? 0.04 : 0.014,
    fill: i === mark ? "none" : "rgba(236,238,237,.4)", stroke: i === mark ? "var(--ink)" : "none", "stroke-width": 0.014,
  }, svg));
}
