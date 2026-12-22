// App shell: hash router, shared worker client, toasts.
import { getSettings, setSettings } from "./store.js";

const routes = {
  "": () => import("./views/home.js"),
  learn: () => import("./views/learn.js"),
  explore: () => import("./views/explore.js"),
  findings: () => import("./views/findings.js"),
  analyze: () => import("./views/analyze.js"),
  report: () => import("./views/report.js"),
  design: () => import("./views/design.js"),
  projects: () => import("./views/projects.js"),
  method: () => import("./views/method.js"),
};

// ---------- worker client ----------
let worker, seq = 0;
const pending = new Map();
const listeners = new Set();
export function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (ev) => {
      const m = ev.data;
      listeners.forEach((fn) => fn(m));
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === "error") { pending.delete(m.id); p.reject(new Error(m.message)); return; }
      if (p.final.includes(m.type)) { pending.delete(m.id); p.resolve(m); } else p.onStep?.(m);
    };
    worker.onerror = (e) => toast(`Worker error: ${e.message}`, "error");
  }
  return worker;
}
/** call(type, payload, {final: [types], onStep}) -> Promise of the final message */
export function call(type, payload = {}, { final, onStep } = {}) {
  const id = ++seq;
  getWorker();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onStep, final: final ?? [type] });
    worker.postMessage({ ...payload, type, id });
  });
}
export function post(type, payload = {}) {
  const id = ++seq;
  getWorker().postMessage({ ...payload, type, id });
  return id;
}
export function onWorker(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ---------- helpers ----------
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const pct = (v, d = 0) => (Number.isFinite(v) ? (100 * v).toFixed(d) : "–");
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function toast(text, kind = "info") {
  const host = $("#toasts");
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.setAttribute("role", kind === "error" ? "alert" : "status");
  t.textContent = text;
  host.append(t);
  setTimeout(() => t.classList.add("out"), 3800);
  setTimeout(() => t.remove(), 4400);
}
export function download(name, data, type = "text/plain") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Link copied"); }
  catch { prompt("Copy this link:", text); }
}

// ---------- router ----------
export function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, q = ""] = h.split("?");
  const [name, ...rest] = path.split("/");
  return { name: name || "", args: rest, params: new URLSearchParams(q) };
}
export function setParams(params, { replace = true } = {}) {
  const { name, args } = parseHash();
  const q = new URLSearchParams(params).toString();
  const h = `#/${[name, ...args].filter(Boolean).join("/")}${q ? "?" + q : ""}`;
  if (replace) history.replaceState(null, "", h); else location.hash = h;
}
export function go(path) { location.hash = path.startsWith("#") ? path : `#/${path.replace(/^\//, "")}`; }

let current = null;
async function render() {
  const { name, args, params } = parseHash();
  const loader = routes[name];
  const view = $("#view");
  $$(".nav a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.route === name || (name === "report" && a.dataset.route === "projects")));
  document.body.classList.remove("nav-open");
  if (current?.unmount) { try { current.unmount(); } catch (e) { console.warn(e); } }
  current = null;
  if (!loader) {
    view.innerHTML = `<section class="empty-state"><h1>Nothing at this address.</h1><p><a href="#/">Go to the start page</a></p></section>`;
    return;
  }
  view.setAttribute("aria-busy", "true");
  const slow = setTimeout(() => { view.innerHTML = `<div class="loading-view"><span class="spinner"></span> Loading</div>`; }, 250);
  try {
    const mod = await loader();
    clearTimeout(slow);
    const swap = async () => { view.innerHTML = ""; current = (await mod.mount(view, { args, params })) || mod; };
    const vt = document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (vt) { const t = document.startViewTransition(swap); t.ready.catch(() => {}); await t.updateCallbackDone; } else await swap();
    document.title = `${mod.title ?? "Montage"} · Montage`;
  } catch (e) {
    clearTimeout(slow);
    console.error(e);
    view.innerHTML = `<section class="empty-state"><h1>Something broke loading this page.</h1><p>${esc(e.message)}</p><p><a href="#/">Back to the start</a></p></section>`;
  } finally {
    view.removeAttribute("aria-busy");
    if (!location.hash.includes("#") || !params.get("keep")) window.scrollTo(0, 0);
    view.focus({ preventScroll: true });
  }
}

window.addEventListener("hashchange", render);
$("#nav-toggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
// legacy links from the first version (?s=7&task=hf) -> explore
const legacy = new URLSearchParams(location.search);
if (!location.hash && legacy.get("s")) location.hash = `#/explore?ds=eegmmidb&s=${legacy.get("s")}&task=${legacy.get("task") || "lr"}`;
render();
export { getSettings, setSettings };

// Keep plain-word definitions on screen: open them leftwards near the right edge.
for (const ev of ["mouseover", "focusin"]) document.addEventListener(ev, (e) => {
  const t = e.target.closest?.(".term");
  if (t) t.classList.toggle("flip", t.getBoundingClientRect().left + 330 > innerWidth);
});
