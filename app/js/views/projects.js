// Saved analyses and headset designs, import/export, and settings.
import { listProjects, deleteProject, saveProject, putBlob, clearAll, getBlob, getSettings, setSettings, DEFAULT_SETTINGS, uid } from "../store.js";
import { $, $$, esc, toast, go, download, pct } from "../app.js";
import { BOARDS } from "./design.js";
import { loadSites } from "../data.js";
import { drawHeadOutline, VIEWBOX } from "../cap.js";
import { el } from "../charts.js";

// Small scalp for each project: every recorded or available site as a faint dot, the chosen ones lit.
function thumb(svg, all, chosen) {
  svg.setAttribute("viewBox", VIEWBOX);
  drawHeadOutline(svg, { w: 0.02 });
  all.forEach(([x, y]) => el("circle", { cx: x, cy: -y, r: 0.028, fill: "rgba(236,238,237,.28)" }, svg));
  chosen.forEach(([x, y]) => el("circle", { cx: x, cy: -y, r: 0.075, fill: "var(--sig)", stroke: "var(--paper)", "stroke-width": 0.02 }, svg));
}

export const title = "Projects";

export async function mount(root) {
  const sites = await loadSites();
  const SHOW = new Set(["Fp1","Fpz","Fp2","AF7","AF3","AFz","AF4","AF8","F7","F5","F3","F1","Fz","F2","F4","F6","F8","FT7","FC5","FC3","FC1","FCz","FC2","FC4","FC6","FT8","T7","C5","C3","C1","Cz","C2","C4","C6","T8","TP7","CP5","CP3","CP1","CPz","CP2","CP4","CP6","TP8","P7","P5","P3","P1","Pz","P2","P4","P6","P8","PO7","PO3","POz","PO4","PO8","O1","Oz","O2","Iz","T9","T10"]);
  root.innerHTML = `
  <section class="page-head stack">
    <h1>Your work</h1>
    <p class="lede">Recordings you analyzed and headsets you designed. They live in this browser only. Export a project file to move it to another computer or send it to a collaborator, who can import it here.</p>
    <div class="actions">
      <a class="primary" href="#/analyze">Analyze a recording</a>
      <a class="ghost" href="#/design">New headset design</a>
      <button class="ghost" id="imp">Import project file</button><input type="file" id="imp-file" accept=".json" hidden>
      <button class="ghost" id="exp-all">Export everything</button>
    </div>
  </section>
  <section class="proj-section"><div id="list" class="proj-list"></div></section>
  <section class="settings" id="settings">
    <div class="section-head"><span class="sec-no">&#9881;</span><h2>Settings</h2><p>Defaults used when you analyze a new recording. The atlas always uses the published defaults so its numbers stay comparable.</p></div>
    <form id="sform" class="form-row">
      <fieldset class="range"><legend>Trial window after cue (s)</legend><span><input type="number" step="0.1" name="w0" aria-label="Window start"> to <input type="number" step="0.1" name="w1" aria-label="Window end"></span></fieldset>
      <fieldset class="range"><legend>Mu band (Hz)</legend><span><input type="number" name="b0l" aria-label="Mu low"> to <input type="number" name="b0h" aria-label="Mu high"></span></fieldset>
      <fieldset class="range"><legend>Beta band (Hz)</legend><span><input type="number" name="b1l" aria-label="Beta low"> to <input type="number" name="b1h" aria-label="Beta high"></span></fieldset>
      <label>Largest electrode budget <input type="number" min="2" max="16" name="kmax"></label>
      <div class="btn-row"><button class="primary" type="submit">Save settings</button><button class="ghost" type="button" id="sreset">Restore defaults</button></div>
    </form>
    <div class="storage"><p class="ctl-note" id="usage"></p><button class="ghost danger" id="wipe">Delete all projects</button></div>
  </section>`;

  async function renderList() {
    const items = await listProjects();
    const host = $("#list", root);
    if (!items.length) {
      host.innerHTML = `<div class="proj-empty"><svg id="empty-head" aria-hidden="true"></svg><div><h2>Nothing saved yet</h2><p>Analyze a recording, or wire a headset in the designer and press Save. It will appear here with its electrodes lit up. The sample recording takes about ten seconds.</p><div class="learn-row"><a class="primary" href="#/analyze">Analyze the sample recording</a><a class="ghost" href="#/design">Design a headset</a></div></div></div>`;
      thumb($("#empty-head", host), Object.entries(sites).filter(([n]) => SHOW.has(n)).map(([, p]) => p), []);
      return;
    }
    host.innerHTML = items.map((p) => {
      const d = p.data, when = new Date(p.updated).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      const body = p.type === "analysis"
        ? `<p>${esc(d.fileNames.join(", "))}</p><p class="mono">${d.results.n} trials &middot; ${d.names.length} ch &middot; full ${pct(d.results.full.cv)}% &middot; recommended ${d.results.recommendation.k}: ${esc(d.results.recommendation.chans.map((c) => d.names[c]).join(", "))}</p>`
        : `<p>${esc(BOARDS[d.hw]?.name || d.hw)}</p><p class="mono">${esc(d.sites.join(", "))}</p>`;
      const open = p.type === "analysis" ? `#/report/${p.id}` : `#/design?id=${p.id}`;
      return `<article class="proj-card">
        <a class="proj-main" href="${open}"><svg class="proj-thumb" data-thumb="${p.id}" aria-hidden="true"></svg><div><span class="badge ${p.type}">${p.type === "analysis" ? "Recording" : "Headset"}</span><h3>${esc(p.name)}</h3>${body}<p class="ctl-note">Updated ${when}</p></div></a>
        <div class="proj-actions"><button class="mini-btn" data-act="export" data-id="${p.id}">Export</button><button class="mini-btn" data-act="dup" data-id="${p.id}">Duplicate</button><button class="mini-btn danger" data-act="del" data-id="${p.id}">Delete</button></div>
      </article>`;
    }).join("");
    items.forEach((p) => {
      const svg = host.querySelector(`[data-thumb="${p.id}"]`), d = p.data;
      if (!svg) return;
      if (p.type === "analysis") thumb(svg, d.xy.filter(Boolean), d.results.recommendation.chans.map((c) => d.xy[c]).filter(Boolean));
      else thumb(svg, Object.entries(sites).filter(([n]) => SHOW.has(n)).map(([, q]) => q), d.sites.map((n) => sites[n]).filter(Boolean));
    });
    $$("[data-act]", host).forEach((b) => b.addEventListener("click", async () => {
      const p = items.find((x) => x.id === b.dataset.id);
      if (b.dataset.act === "del") {
        if (!confirm(`Delete "${p.name}"?`)) return;
        await deleteProject(p.id); toast("Deleted"); renderList(); usage();
      } else if (b.dataset.act === "export") {
        const blob = await getBlob(p.id);
        download(`${p.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.montage.json`, JSON.stringify({ montage: 1, projects: [{ project: p, blob }] }), "application/json");
      } else if (b.dataset.act === "dup") {
        const blob = await getBlob(p.id);
        const n = await saveProject({ ...p, id: uid(), name: `${p.name} (copy)`, created: Date.now() });
        if (blob) await putBlob(n.id, blob);
        toast("Duplicated"); renderList();
      }
    }));
  }

  async function usage() {
    const el = $("#usage", root);
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      el.textContent = `This site is using ${(e.usage / 1e6).toFixed(1)} MB of browser storage.`;
    }
  }

  $("#imp", root).onclick = () => $("#imp-file", root).click();
  $("#imp-file", root).addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const list = j.projects ?? (j.project ? [{ project: j.project, blob: j.task ? { task: j.task } : null }] : []);
      if (!list.length) throw new Error("No Montage projects in that file.");
      for (const { project, blob } of list) {
        if (!project?.type || !project.data) throw new Error("Unrecognised project format.");
        const p = await saveProject({ ...project, id: uid() });
        if (blob) await putBlob(p.id, blob);
      }
      toast(`Imported ${list.length} project${list.length > 1 ? "s" : ""}`);
      renderList(); usage();
    } catch (err) { toast(`Import failed: ${err.message}`, "error"); }
    e.target.value = "";
  });
  $("#exp-all", root).onclick = async () => {
    const items = await listProjects();
    if (!items.length) { toast("Nothing to export yet."); return; }
    const projects = await Promise.all(items.map(async (p) => ({ project: p, blob: await getBlob(p.id) })));
    download("montage-projects.json", JSON.stringify({ montage: 1, projects }), "application/json");
  };
  // settings
  const form = $("#sform", root);
  const fill = (s) => {
    form.w0.value = s.window[0]; form.w1.value = s.window[1];
    form.b0l.value = s.bands[0][0]; form.b0h.value = s.bands[0][1]; form.b1l.value = s.bands[1][0]; form.b1h.value = s.bands[1][1];
    form.kmax.value = s.kmax;
  };
  fill(getSettings());
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = (n) => +form[n].value;
    if (!(v("w1") > v("w0")) || !(v("b0h") > v("b0l")) || !(v("b1h") > v("b1l"))) { toast("Each range must end after it starts.", "error"); return; }
    setSettings({ window: [v("w0"), v("w1")], bands: [[v("b0l"), v("b0h")], [v("b1l"), v("b1h")]], kmax: Math.max(2, Math.min(16, v("kmax"))) });
    toast("Settings saved");
  });
  $("#sreset", root).onclick = () => { setSettings({ ...DEFAULT_SETTINGS, seenIntro: true }); fill(getSettings()); toast("Defaults restored"); };
  $("#wipe", root).onclick = async () => {
    if (!confirm("Delete every saved project in this browser? This can't be undone.")) return;
    await clearAll(); toast("All projects deleted"); renderList(); usage();
  };
  if (location.hash.includes("settings")) setTimeout(() => $("#settings", root).scrollIntoView(), 50);
  await renderList();
  usage();
  return {};
}
