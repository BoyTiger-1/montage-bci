// Readers for EEG recordings people actually have: EDF/EDF+, BDF/BDF+ (BioSemi), OpenBCI GUI
// text exports and plain CSV. Everything is parsed in the browser; nothing is uploaded.
//
// Output ("recording"):
// { name, format, fs, channels: [{label, data: Float64Array (microvolts)}], events: [{onset (s), code}],
//   duration (s), notes: [] }

const td = new TextDecoder("latin1");
const str = (u8, a, n) => td.decode(u8.subarray(a, a + n)).trim();

export async function readFile(file) {
  const buf = await file.arrayBuffer();
  return readBuffer(buf, file.name);
}

export function readBuffer(buf, name) {
  const ext = name.toLowerCase().split(".").pop();
  const u8 = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
  if (ext === "edf" || ext === "bdf" || u8[0] === 0xff || (u8[0] === 0x30 && u8[1] === 0x20)) return readEDF(buf, name);
  if (["txt", "csv", "tsv"].includes(ext)) return readText(new TextDecoder().decode(new Uint8Array(buf)), name);
  throw new Error(`Unsupported file type ".${ext}". Use EDF, BDF, an OpenBCI GUI .txt export, or CSV.`);
}

// ---------------- EDF / BDF ----------------
export function readEDF(buf, name = "recording.edf") {
  const u8 = new Uint8Array(buf);
  const bdf = u8[0] === 0xff;
  const bps = bdf ? 3 : 2;
  const headerBytes = parseInt(str(u8, 184, 8), 10);
  let nRec = parseInt(str(u8, 236, 8), 10);
  const recDur = parseFloat(str(u8, 244, 8));
  const ns = parseInt(str(u8, 252, 4), 10);
  if (!(ns > 0) || !(headerBytes >= 256 * (ns + 1)) || !(recDur > 0)) {
    throw new Error("This does not look like a valid EDF/BDF file (bad header).");
  }
  let o = 256;
  const field = (len) => {
    const out = [];
    for (let i = 0; i < ns; i++) out.push(str(u8, o + i * len, len));
    o += ns * len;
    return out;
  };
  const labels = field(16);
  field(80); // transducer
  const dims = field(8);
  const pmin = field(8).map(Number), pmax = field(8).map(Number);
  const dmin = field(8).map(Number), dmax = field(8).map(Number);
  field(80); // prefilter
  const spr = field(8).map((v) => parseInt(v, 10));
  const recSamples = spr.reduce((a, b) => a + b, 0);
  const recBytes = recSamples * bps;
  const avail = Math.floor((buf.byteLength - headerBytes) / recBytes);
  const notes = [];
  if (!(nRec > 0) || nRec > avail) {
    if (nRec > avail) notes.push(`Header says ${nRec} records but the file holds ${avail}; using ${avail}.`);
    nRec = avail;
  }
  const isAnnot = labels.map((l) => /^(EDF|BDF) Annotations$/i.test(l));
  const isStatus = labels.map((l, i) => bdf && /^status$/i.test(l) && !isAnnot[i]);
  const dv = new DataView(buf);
  const sig = labels.map((_, i) => (isAnnot[i] ? null : new Float64Array(nRec * spr[i])));
  const annotBytes = [];
  const gain = labels.map((_, i) => (pmax[i] - pmin[i]) / (dmax[i] - dmin[i] || 1));
  const unitScale = dims.map((d) => {
    const u = d.toLowerCase();
    if (u === "v") return 1e6;
    if (u === "mv") return 1e3;
    if (u === "nv") return 1e-3;
    return 1; // uV or unknown
  });
  let p = headerBytes;
  for (let r = 0; r < nRec; r++) {
    for (let i = 0; i < ns; i++) {
      const n = spr[i];
      if (isAnnot[i]) {
        annotBytes.push(u8.subarray(p, p + n * bps));
        p += n * bps;
        continue;
      }
      const out = sig[i], base = r * n, g = gain[i], off = pmin[i], d0 = dmin[i], us = unitScale[i];
      const raw = isStatus[i];
      for (let k = 0; k < n; k++, p += bps) {
        let v;
        if (bdf) {
          v = u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16);
          if (!raw && v & 0x800000) v -= 0x1000000;
        } else v = dv.getInt16(p, true);
        out[base + k] = raw ? v & 0xffff : (off + (v - d0) * g) * us;
      }
    }
  }
  const fsList = labels.map((_, i) => spr[i] / recDur);
  const events = [];
  for (const chunk of annotBytes) events.push(...parseTAL(chunk));
  // BioSemi trigger channel -> events on rising edges of the low 16 bits
  labels.forEach((l, i) => {
    if (!isStatus[i]) return;
    const s = sig[i];
    let prev = s[0];
    for (let k = 1; k < s.length; k++) {
      if (s[k] !== prev && s[k] !== 0) events.push({ onset: k / fsList[i], code: String(s[k]) });
      prev = s[k];
    }
  });
  const channels = [];
  const fsMain = mode(fsList.filter((_, i) => !isAnnot[i] && !isStatus[i]));
  labels.forEach((l, i) => {
    if (isAnnot[i] || isStatus[i]) return;
    if (Math.abs(fsList[i] - fsMain) > 1e-6) { notes.push(`Skipped ${l}: sampled at ${fsList[i]} Hz, not ${fsMain} Hz.`); return; }
    channels.push({ label: l, data: sig[i] });
  });
  events.sort((a, b) => a.onset - b.onset);
  return {
    name, format: bdf ? "BDF" : "EDF", fs: fsMain, channels, duration: nRec * recDur,
    events: events.filter((e) => e.code !== ""), notes,
  };
}

function mode(arr) {
  const m = new Map();
  arr.forEach((v) => m.set(v, (m.get(v) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// EDF+ time-stamped annotation lists: +onset[\x15duration]\x14text\x14[text\x14...]\x00
function parseTAL(bytes) {
  const out = [];
  const s = td.decode(bytes);
  for (const tal of s.split("\x00")) {
    if (!tal) continue;
    const parts = tal.split("\x14");
    const [onsetDur, ...texts] = parts;
    const onset = parseFloat(onsetDur.split("\x15")[0]);
    if (!Number.isFinite(onset)) continue;
    for (const t of texts) if (t.trim()) out.push({ onset, code: t.trim() });
  }
  return out;
}

// ---------------- OpenBCI GUI text / CSV ----------------
// Returns a "table" the UI maps to a recording: { name, format, header, rows (number[][]), fsGuess, notes }
export function readText(text, name) {
  const lines = text.split(/\r?\n/);
  const notes = [];
  let fsGuess = null, format = "CSV";
  const meta = [];
  let i = 0;
  while (i < lines.length && (lines[i].startsWith("%") || lines[i].startsWith("#") || !lines[i].trim())) {
    meta.push(lines[i]);
    const m = lines[i].match(/Sample Rate\s*=\s*([\d.]+)/i);
    if (m) fsGuess = parseFloat(m[1]);
    if (/OpenBCI/i.test(lines[i])) format = "OpenBCI";
    i++;
  }
  if (i >= lines.length) throw new Error("No data rows found in the text file.");
  const sep = lines[i].includes("\t") ? "\t" : lines[i].includes(";") && !lines[i].includes(",") ? ";" : ",";
  let header = lines[i].split(sep).map((h) => h.trim());
  const firstIsHeader = header.some((h) => h && isNaN(Number(h)));
  if (firstIsHeader) i++;
  else header = header.map((_, k) => `col${k + 1}`);
  const rows = [];
  for (; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trim()) continue;
    const parts = ln.split(sep);
    rows.push(parts.map((v) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; }));
  }
  if (rows.length < 10) throw new Error("Too few data rows to analyze.");
  if (!fsGuess) {
    const ti = header.findIndex((h) => /timestamp|time/i.test(h));
    if (ti >= 0) {
      const dt = (rows[Math.min(rows.length - 1, 1000)][ti] - rows[0][ti]) / Math.min(rows.length - 1, 1000);
      if (dt > 0) fsGuess = Math.round(1 / (dt > 1 ? dt / 1000 : dt));
    }
  }
  return { kind: "table", name, format, header, rows, fsGuess, notes, meta };
}

/**
 * Turn a parsed table into a recording.
 * map: { fs, eegCols: number[], markerCol: number|null, scale (multiply to get uV) }
 */
export function tableToRecording(table, map) {
  const n = table.rows.length;
  const channels = map.eegCols.map((ci) => {
    const d = new Float64Array(n);
    let last = 0;
    for (let r = 0; r < n; r++) {
      const v = table.rows[r][ci];
      d[r] = Number.isFinite(v) ? (last = v * (map.scale || 1)) : last;
    }
    return { label: table.header[ci], data: d };
  });
  const events = [];
  if (map.markerCol !== null && map.markerCol !== undefined) {
    let prev = 0;
    for (let r = 0; r < n; r++) {
      const v = table.rows[r][map.markerCol];
      const val = Number.isFinite(v) ? v : 0;
      if (val !== 0 && val !== prev) events.push({ onset: r / map.fs, code: String(val) });
      prev = val;
    }
  }
  return { name: table.name, format: table.format, fs: map.fs, channels, events, duration: n / map.fs, notes: table.notes };
}
