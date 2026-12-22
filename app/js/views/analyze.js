// Analyze your own recording: import -> map channels and events -> run -> saved report.
import { loadSites, loadSummary } from "../data.js";
import { guessSite } from "../pipeline.js";
import { call, $, $$, esc, toast, go, getSettings } from "../app.js";
import { saveProject, putBlob, uid, taskToJSON } from "../store.js";
import { drawHeadOutline, VIEWBOX } from "../cap.js";
import { el } from "../charts.js";
import { term } from "../terms.js";

export const title = "Analyze a recording";
const SAMPLE = ["S007R04.edf", "S007R08.edf", "S007R12.edf"];
// well-known event codes -> [class, name]
const KNOWN = {
  T1: [0, "Left hand"], T2: [1, "Right hand"], T0: [null],
  769: [0, "Left hand"], 770: [1, "Right hand"], 771: [null, "Feet"], 772: [null, "Tongue"],
  left: [0, "Left hand"], right: [1, "Right hand"], "left hand": [0, "Left hand"], "right hand": [1, "Right hand"],
};

export async function mount(root) {
  const settings = getSettings();
  const sites = await loadSites();
  const S = { files: [], parsed: null, chanRows: [], events: {}, classNames: ["Left hand", "Right hand"], sample: false, busy: false };

  root.innerHTML = `
  <section class="tool-head">
    <h1>Analyze a recording</h1>
    <p>Load a cued ${term("motor imagery")} session. Montage cuts it into trials, trains a ${term("decoder")}, and finds the smallest set of electrodes that keeps its accuracy: your ${term("electrode budget")}. Files stay in this browser.</p>
  </section>
  <div class="analyze-grid">
  <aside class="analyze-head scalp-main" aria-live="polite">
    <svg id="ahead" aria-label="Your recording's electrodes on the head"></svg>
    <p class="analyze-cap" id="acap">Your channels will light up here once a file is loaded.</p>
  </aside>
  <section class="wizard">
    <ol class="steps" id="steps">
      <li data-step="1" class="on">Import</li><li data-step="2">Channels</li><li data-step="3">Events</li><li data-step="4">Run</li>
    </ol>

    <div class="panel" id="p-import">
      <div class="drop" id="drop" tabindex="0" role="button" aria-label="Choose EEG files">
        <input type="file" id="file" multiple accept=".edf,.bdf,.txt,.csv,.tsv" hidden>
        <p class="drop-big">Drop recordings here</p>
        <p>or <u>choose files</u>. Several runs of the same session can go in together; the last one becomes the held-out test run.</p>
        <p class="formats">EDF / EDF+ &middot; BDF / BDF+ (BioSemi) &middot; OpenBCI GUI .txt &middot; CSV with a marker column</p>
      </div>
      <div class="sample-row">
        <button class="primary" id="sample">Try it with a sample recording</button>
        <span class="ctl-note">3 runs of imagined left/right fist from PhysioNet EEGMMIDB volunteer S007, 64 channels, 7.8 MB.</span>
      </div>
      <div class="err" id="import-err" role="alert" hidden></div>
    </div>

    <div class="panel" id="p-table" hidden></div>
    <div class="panel" id="p-channels" hidden></div>
    <div class="panel" id="p-events" hidden></div>
    <div class="panel" id="p-run" hidden></div>
  </section>
  </div>`;
  const SHOWN = Object.keys(sites).filter((n) => /^(Fp|AF|F|FT|FC|T|C|TP|CP|P|PO|O|Iz)[0-9z]*$/.test(n) && sites[n] && Math.hypot(...sites[n]) < 1.12);
  function drawHead() {
    const svg = $("#ahead", root);
    svg.innerHTML = ""; svg.setAttribute("viewBox", VIEWBOX);
    drawHeadOutline(svg, { w: 0.012 });
    const used = new Map(S.chanRows.filter((r) => r.site).map((r) => [r.site, r.use]));
    for (const n of SHOWN) if (!used.has(n)) el("circle", { cx: sites[n][0], cy: -sites[n][1], r: 0.016, fill: "rgba(236,238,237,.22)" }, svg);
    for (const [n, on] of used) {
      const [x, y] = sites[n];
      el("circle", { cx: x, cy: -y, r: 0.045, fill: on ? "var(--sig)" : "transparent", stroke: on ? "var(--paper)" : "rgba(236,238,237,.5)", "stroke-width": 0.012 }, svg);
      el("text", { x, y: -y - 0.065, "text-anchor": "middle", style: `font:500 .05px var(--mono);fill:${on ? "var(--ink)" : "var(--ink-3)"}` }, svg).textContent = n;
    }
    const nUse = S.chanRows.filter((r) => r.use).length, nSite = S.chanRows.filter((r) => r.site && r.use).length;
    $("#acap", root).textContent = S.chanRows.length ? `${nUse} channels in use, ${nSite} placed on the head. Lit electrodes go into the search.` : "Your channels will light up here once a file is loaded.";
  }
  drawHead();

  const step = (n) => $$("#steps li", root).forEach((li) => { li.classList.toggle("on", +li.dataset.step <= n); li.classList.toggle("now", +li.dataset.step === n); });
  const showErr = (msg) => { const e = $("#import-err", root); e.hidden = !msg; e.textContent = msg || ""; };

  // ---------- import ----------
  const drop = $("#drop", root), input = $("#file", root);
  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); ingest([...e.dataTransfer.files]); });
  input.addEventListener("change", () => ingest([...input.files]));
  $("#sample", root).addEventListener("click", async () => {
    const btn = $("#sample", root);
    btn.disabled = true; btn.textContent = "Downloading sample\u2026";
    try {
      const files = await Promise.all(SAMPLE.map(async (n) => {
        const r = await fetch(new URL(`../../samples/${n}`, import.meta.url));
        if (!r.ok) throw new Error(`Could not fetch the sample (${r.status}).`);
        return { name: n, buffer: await r.arrayBuffer() };
      }));
      S.sample = true;
      await ingest(files);
    } catch (e) { showErr(e.message); }
    finally { btn.disabled = false; btn.textContent = "Try it with a sample recording"; }
  });

  async function ingest(files) {
    if (!files.length) return;
    showErr("");
    S.files = files.map((f) => f.name);
    drop.classList.add("busy");
    try {
      const r = await call("parse", { files }, { final: ["parsed"] });
      handleParsed(r.files);
    } catch (e) {
      showErr(`Couldn't read that file: ${e.message}`);
    } finally { drop.classList.remove("busy"); }
  }

  function handleParsed(list) {
    const tables = list.filter((f) => f.kind === "table");
    if (tables.length) { renderTableMap(tables); return; }
    const fsSet = new Set(list.map((f) => f.fs));
    if (fsSet.size > 1) { showErr(`These files have different sampling rates (${[...fsSet].join(", ")} Hz). Load runs from one session.`); return; }
    const labels0 = list[0].labels.join("|");
    if (list.some((f) => f.labels.join("|") !== labels0)) { showErr("These files have different channel lists. Load runs recorded with the same montage."); return; }
    S.parsed = list;
    renderChannels();
    renderEvents();
    renderRun();
    step(4);
    $("#p-channels", root).scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- CSV / OpenBCI column mapping ----------
  function renderTableMap(tables) {
    const t = tables[0], p = $("#p-table", root);
    p.hidden = false;
    const isEEG = (h) => /exg|eeg|channel|^ch\s?\d|^[A-Z]{1,3}[0-9z]{1,2}$/i.test(h) && !/accel|aux|time|sample|marker|index|other|analog|digital/i.test(h);
    const isMark = (h) => /marker|event|trigger|stim|label/i.test(h);
    p.innerHTML = `
      <h2 class="panel-title">Map the columns of ${esc(t.name)}${tables.length > 1 ? ` (+${tables.length - 1} more, same mapping)` : ""}</h2>
      <p class="ctl-note">${t.format === "OpenBCI" ? "OpenBCI GUI export detected." : "Text table detected."} ${t.nRows.toLocaleString()} rows. Tick the EEG columns and pick the column that marks cue onsets (non-zero values become events).</p>
      <div class="form-row"><label>Sampling rate (Hz) <input type="number" id="t-fs" min="20" max="10000" step="any" value="${t.fsGuess || 250}"></label>
      <label>Scale to microvolts &times; <input type="number" id="t-scale" step="any" value="1"></label>
      <label>Marker column <select id="t-mark"><option value="">none</option>${t.header.map((h, i) => `<option value="${i}" ${isMark(h) ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></label></div>
      <div class="col-grid">${t.header.map((h, i) => `<label class="check"><input type="checkbox" data-col="${i}" ${isEEG(h) ? "checked" : ""}> ${esc(h)}</label>`).join("")}</div>
      <div class="preview"><table><tr>${t.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${t.preview.map((r) => `<tr>${r.map((v) => `<td>${Number.isFinite(v) ? +v.toFixed(3) : ""}</td>`).join("")}</tr>`).join("")}</table></div>
      <button class="primary" id="t-apply">Use these columns</button>`;
    $("#t-apply", p).addEventListener("click", async () => {
      const eegCols = $$("[data-col]", p).filter((c) => c.checked).map((c) => +c.dataset.col);
      const fs = +$("#t-fs", p).value, mk = $("#t-mark", p).value;
      if (!eegCols.length) { toast("Tick at least one EEG column.", "error"); return; }
      if (!(fs > 0)) { toast("Enter the sampling rate.", "error"); return; }
      try {
        const r = await call("map-tables", { map: { fs, eegCols, markerCol: mk === "" ? null : +mk, scale: +$("#t-scale", p).value || 1 } }, { final: ["parsed"] });
        p.hidden = true;
        handleParsed(r.files);
      } catch (e) { toast(e.message, "error"); }
    });
    step(2);
  }

  // ---------- channels ----------
  function renderChannels() {
    const f = S.parsed[0], p = $("#p-channels", root);
    p.hidden = false;
    S.chanRows = f.labels.map((label, i) => {
      const site = guessSite(label, sites);
      return { i, label, site, use: !!site || /^(eeg|exg)/i.test(label) };
    });
    const nMatched = S.chanRows.filter((r) => r.site).length;
    const dur = S.parsed.reduce((a, b) => a + b.duration, 0);
    p.innerHTML = `
      <h2 class="panel-title">${S.parsed.length} file${S.parsed.length > 1 ? "s" : ""} &middot; ${f.format} &middot; ${f.fs} Hz &middot; ${(dur / 60).toFixed(1)} min</h2>
      <p class="ctl-note">${nMatched} of ${f.labels.length} channel names matched a 10-05 electrode position. Unmatched channels can still be decoded but can't be drawn on the head or exported to a layout. Fix names below if your amplifier uses its own labels (e.g. OpenBCI "EXG Channel 0").</p>
      ${S.parsed.flatMap((x) => x.notes || []).map((n) => `<p class="warn">${esc(n)}</p>`).join("")}
      <div class="chan-tools"><button class="ghost" id="c-all">Use all</button><button class="ghost" id="c-matched">Only matched</button><span class="ctl-note" id="c-count"></span></div>
      <div class="chan-table" id="c-table">${S.chanRows.map((r) => `
        <div class="chan-row ${r.site ? "" : "unmatched"}">
          <label class="check"><input type="checkbox" data-use="${r.i}" ${r.use ? "checked" : ""}> <span class="mono">${esc(r.label)}</span></label>
          <input list="site-list" data-site="${r.i}" value="${esc(r.site || "")}" placeholder="site, e.g. C3" aria-label="Electrode site for ${esc(r.label)}">
        </div>`).join("")}</div>
      <datalist id="site-list">${Object.keys(sites).map((n) => `<option value="${n}">`).join("")}</datalist>`;
    const count = () => { $("#c-count", p).textContent = `${S.chanRows.filter((r) => r.use).length} channels selected`; drawHead(); };
    $$("[data-use]", p).forEach((c) => c.addEventListener("change", () => { S.chanRows[+c.dataset.use].use = c.checked; count(); }));
    $$("[data-site]", p).forEach((inp) => inp.addEventListener("change", () => {
      const r = S.chanRows[+inp.dataset.site];
      const v = inp.value.trim();
      r.site = v ? guessSite(v, sites) : null;
      inp.value = r.site || v;
      inp.closest(".chan-row").classList.toggle("unmatched", !r.site);
      drawHead();
      if (v && !r.site) toast(`"${v}" is not a 10-05 site name`, "error");
    }));
    $("#c-all", p).onclick = () => { S.chanRows.forEach((r) => (r.use = true)); $$("[data-use]", p).forEach((c) => (c.checked = true)); count(); };
    $("#c-matched", p).onclick = () => { S.chanRows.forEach((r) => (r.use = !!r.site)); $$("[data-use]", p).forEach((c) => (c.checked = !!S.chanRows[+c.dataset.use].site)); count(); };
    count();
  }

  // ---------- events ----------
  function renderEvents() {
    const p = $("#p-events", root);
    p.hidden = false;
    const counts = {};
    S.parsed.forEach((f) => Object.entries(f.events).forEach(([k, v]) => (counts[k] = (counts[k] || 0) + v)));
    const codes = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    S.events = {};
    const names = [null, null];
    codes.forEach((c) => {
      const k = KNOWN[c] ?? KNOWN[c.toLowerCase()];
      S.events[c] = k ? k[0] : null;
      if (k && k[0] !== null && !names[k[0]]) names[k[0]] = k[1];
    });
    if (!codes.some((c) => S.events[c] !== null) && codes.length >= 2) { S.events[codes[0]] = 0; S.events[codes[1]] = 1; }
    S.classNames = [names[0] || "Class A", names[1] || "Class B"];
    if (!codes.length) {
      p.innerHTML = `<h2 class="panel-title">No events found</h2><p class="warn">Montage needs cue markers to know when each imagined movement started. EDF+/BDF+ annotations, a BioSemi Status channel, or a marker column in CSV all work.</p>`;
      return;
    }
    p.innerHTML = `
      <h2 class="panel-title">Which events are the two imagined movements?</h2>
      <p class="ctl-note">Each event marks a cue. Trials run ${settings.window[0]}&ndash;${settings.window[1]} s after it (change this under Settings below).</p>
      <div class="class-names">
        <label><i class="sw" style="background:var(--a)"></i> Class A name <input id="n-a" value="${esc(S.classNames[0])}"></label>
        <label><i class="sw" style="background:var(--b)"></i> Class B name <input id="n-b" value="${esc(S.classNames[1])}"></label>
        <label>Closest atlas task <select id="ref-task"><option value="lr">left vs right hand</option><option value="hf">hands vs feet</option></select></label>
      </div>
      <table class="ev-table"><tr><th>Event</th><th>Count</th><th>Use as</th></tr>
      ${codes.map((c) => `<tr><td class="mono">${esc(c)}</td><td>${counts[c]}</td><td><div class="seg small" data-code="${esc(c)}">
        <button data-v="0" aria-checked="${S.events[c] === 0}">A</button><button data-v="1" aria-checked="${S.events[c] === 1}">B</button><button data-v="" aria-checked="${S.events[c] === null}">ignore</button></div></td></tr>`).join("")}
      </table>`;
    $$("[data-code]", p).forEach((seg) => $$("button", seg).forEach((b) => b.addEventListener("click", () => {
      S.events[seg.dataset.code] = b.dataset.v === "" ? null : +b.dataset.v;
      $$("button", seg).forEach((x) => x.setAttribute("aria-checked", x === b));
    })));
    if (/feet|foot/i.test(S.classNames.join(" "))) $("#ref-task", p).value = "hf";
  }

  // ---------- run ----------
  function renderRun() {
    const p = $("#p-run", root);
    p.hidden = false;
    const base = S.sample ? "Sample: EEGMMIDB S007 left vs right" : S.files[0].replace(/\.[^.]+$/, "");
    p.innerHTML = `
      <details class="settings-box"><summary>Settings</summary>
        <div class="form-row">
          <label>Trial window (s after cue) <input type="number" id="w0" step="0.1" value="${settings.window[0]}"> to <input type="number" id="w1" step="0.1" value="${settings.window[1]}"></label>
          <label>Mu band (Hz) <input type="number" id="b0l" value="${settings.bands[0][0]}"> &ndash; <input type="number" id="b0h" value="${settings.bands[0][1]}"></label>
          <label>Beta band (Hz) <input type="number" id="b1l" value="${settings.bands[1][0]}"> &ndash; <input type="number" id="b1h" value="${settings.bands[1][1]}"></label>
          <label>Largest budget to search <input type="number" id="kmax" min="2" max="16" value="${settings.kmax}"></label>
        </div>
        <p class="ctl-note">Defaults match the atlas preprocessing exactly. Saved defaults live under <a href="#/projects">Projects &rarr; Settings</a>.</p>
      </details>
      <div class="form-row"><label class="grow">Project name <input id="pname" value="${esc(base)}"></label></div>
      <button class="primary big" id="run">Analyze recording</button>
      <div class="progress" id="prog" hidden><div class="bar"><span></span></div><p class="ctl-note" id="prog-label"></p></div>`;
    $("#run", p).addEventListener("click", run);
  }

  async function run() {
    if (S.busy) return;
    const use = S.chanRows.filter((r) => r.use);
    const classMap = {};
    Object.entries(S.events).forEach(([c, v]) => { if (v !== null && v !== undefined) classMap[c] = v; });
    if (use.length < 2) { toast("Select at least 2 channels.", "error"); return; }
    if (!Object.values(classMap).includes(0) || !Object.values(classMap).includes(1)) { toast("Assign at least one event to class A and one to class B.", "error"); return; }
    const num = (id) => +$("#" + id, root).value;
    const window = [num("w0"), num("w1")];
    const bands = [[num("b0l"), num("b0h")], [num("b1l"), num("b1h")]];
    if (!(window[1] > window[0])) { toast("The trial window must end after it starts.", "error"); return; }
    const names = use.map((r) => r.site || r.label);
    const refTask = $("#ref-task", root)?.value || "lr";
    const [Se, Sb] = await Promise.all([loadSummary("eegmmidb"), loadSummary("bnci2a")]);
    const refOrders = {
      eegmmidb_motor: Se.tasks[refTask].motor_order,
      eegmmidb_all: Se.tasks[refTask].greedy_order,
      bnci2a: Sb.tasks[refTask].motor_order,
    };
    const key = uid();
    const classNames = [$("#n-a", root).value.trim() || "Class A", $("#n-b", root).value.trim() || "Class B"];
    S.busy = true;
    const btn = $("#run", root), prog = $("#prog", root);
    btn.disabled = true; prog.hidden = false;
    try {
      const r = await call("analyze", { config: { chanIdx: use.map((u) => u.i), names, classMap, window, bands, kmax: Math.max(2, Math.min(16, num("kmax") || 8)), refOrders, key } }, {
        final: ["analyzed"],
        onStep: (m) => { if (m.type === "progress") { $(".bar span", prog).style.width = `${Math.round(100 * m.frac)}%`; $("#prog-label", prog).textContent = m.label; } },
      });
      const xy = names.map((n) => sites[n] || null);
      const proj = await saveProject({
        id: key, type: "analysis", name: $("#pname", root).value.trim() || "Untitled recording",
        data: {
          fileNames: S.files, format: S.parsed[0].format, fs: S.parsed[0].fs, names, xy, classNames, classMap, refTask,
          settings: { window, bands }, info: r.info, results: r.results, sample: S.sample,
        },
      });
      await putBlob(proj.id, { task: taskToJSON(r.task) });
      toast("Analysis saved to Projects");
      go(`report/${proj.id}`);
    } catch (e) {
      toast(e.message, "error");
      $("#prog-label", prog).textContent = e.message;
    } finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
  }
  return {};
}
