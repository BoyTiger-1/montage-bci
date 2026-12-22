// Loads the precomputed artifacts written by pipeline/export.py (one folder per dataset).

const BASE = new URL("../data/", import.meta.url);
const NBAND = 2, NBIN = 20, NF = 37;
export const DATASETS = ["eegmmidb", "bnci2a"];

const manifests = new Map(), summaries = new Map(), cache = new Map();
let sitesP = null;

export function loadManifest(ds = "eegmmidb") {
  if (!manifests.has(ds)) manifests.set(ds, fetch(new URL(`${ds}/manifest.json`, BASE)).then(ok).then((r) => r.json()));
  return manifests.get(ds);
}
export function loadSummary(ds = "eegmmidb") {
  if (!summaries.has(ds)) summaries.set(ds, fetch(new URL(`${ds}/summary.json`, BASE)).then(ok).then((r) => r.json()));
  return summaries.get(ds);
}
export function loadSites() {
  return (sitesP ??= fetch(new URL("sites.json", BASE)).then(ok).then((r) => r.json()));
}
function ok(r) {
  if (!r.ok) throw new Error(`Could not load ${r.url} (${r.status})`);
  return r;
}

const f16 = new Float32Array(1), u32 = new Uint32Array(f16.buffer);
export function half(h) {
  const s = (h & 0x8000) << 16, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return (s ? -1 : 1) * m * 2 ** -24;
  if (e === 31) return m ? NaN : s ? -Infinity : Infinity;
  u32[0] = s | ((e + 112) << 23) | (m << 13);
  return f16[0];
}

export function parse(buf, counts, nch = 64) {
  const dv = new DataView(buf);
  let off = 0;
  const out = {};
  for (const task of ["lr", "hf"]) {
    const n = counts[task];
    const u8 = new Uint8Array(buf, off, 3 * n);
    const labels = u8.slice(0, n), runs = u8.slice(n, 2 * n), folds = u8.slice(2 * n, 3 * n);
    off += 3 * n;
    off += (4 - (off % 4)) % 4;
    const scale = new Float32Array(n * NBAND);
    for (let i = 0; i < n * NBAND; i++, off += 4) scale[i] = dv.getFloat32(off, true);
    const cov = new Float64Array(n * NBAND * nch * nch);
    for (let t = 0; t < n * NBAND; t++) {
      const sc = scale[t], base = t * nch * nch;
      for (let i = 0; i < nch; i++)
        for (let j = i; j < nch; j++, off += 2) {
          const v = half(dv.getUint16(off, true)) * sc;
          cov[base + i * nch + j] = v;
          cov[base + j * nch + i] = v;
        }
    }
    const erd = new Float32Array(2 * NBAND * nch * NBIN);
    for (let i = 0; i < erd.length; i++, off += 2) erd[i] = half(dv.getUint16(off, true));
    const psd = new Float32Array(2 * nch * NF);
    for (let i = 0; i < psd.length; i++, off += 2) psd[i] = half(dv.getUint16(off, true));
    out[task] = { n, nch, nb: NBAND, labels, runs, folds, cov, erd, psd };
  }
  if (off !== buf.byteLength) console.warn("subject parse length mismatch", off, buf.byteLength);
  return out;
}

export async function loadSubject(ds, id) {
  const key = `${ds}/${id}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const m = await loadManifest(ds);
    const name = `${ds}/subjects/s${String(id).padStart(3, "0")}.bin`;
    const buf = await fetch(new URL(name, BASE)).then(ok).then((r) => r.arrayBuffer());
    return parse(buf, m.trials[id], m.channels.length);
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

// ERD value for class c, band b, channel ch, time bin t
export const erdAt = (task, c, b, ch, t) => task.erd[((c * NBAND + b) * task.nch + ch) * NBIN + t];
export const psdAt = (task, c, ch, f) => task.psd[(c * task.nch + ch) * NF + f];
export const ERD_T = Array.from({ length: NBIN }, (_, i) => -1 + 0.25 * i);
export const PSD_F = Array.from({ length: NF }, (_, i) => 4 + i);
export const DIMS = { NBAND, NBIN, NF };
