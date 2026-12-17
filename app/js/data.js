// Loads the precomputed artifacts written by pipeline/export.py.

const BASE = new URL("../data/", import.meta.url);
const NCH = 64, NUT = (NCH * (NCH + 1)) / 2, NBAND = 2, NBIN = 20, NF = 37;

let manifestP = null, summaryP = null;
const cache = new Map();

export function loadManifest() {
  return (manifestP ??= fetch(new URL("manifest.json", BASE)).then((r) => r.json()));
}
export function loadSummary() {
  return (summaryP ??= fetch(new URL("summary.json", BASE)).then((r) => r.json()));
}

const f16 = new Float32Array(1), u32 = new Uint32Array(f16.buffer);
function half(h) {
  const s = (h & 0x8000) << 16, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return (s ? -1 : 1) * m * 2 ** -24;
  if (e === 31) return m ? NaN : s ? -Infinity : Infinity;
  u32[0] = s | ((e + 112) << 23) | (m << 13);
  return f16[0];
}

export function parse(buf, counts) {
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
    // full symmetric matrices, [trial][band][64*64]
    const cov = new Float64Array(n * NBAND * NCH * NCH);
    for (let t = 0; t < n * NBAND; t++) {
      const sc = scale[t], base = t * NCH * NCH;
      for (let i = 0; i < NCH; i++)
        for (let j = i; j < NCH; j++, off += 2) {
          const v = half(dv.getUint16(off, true)) * sc;
          cov[base + i * NCH + j] = v;
          cov[base + j * NCH + i] = v;
        }
    }
    const erd = new Float32Array(2 * NBAND * NCH * NBIN);
    for (let i = 0; i < erd.length; i++, off += 2) erd[i] = half(dv.getUint16(off, true));
    const psd = new Float32Array(2 * NCH * NF);
    for (let i = 0; i < psd.length; i++, off += 2) psd[i] = half(dv.getUint16(off, true));
    out[task] = { n, labels, runs, folds, cov, erd, psd };
  }
  if (off !== buf.byteLength) console.warn("subject parse length mismatch", off, buf.byteLength);
  return out;
}

export async function loadSubject(id) {
  if (cache.has(id)) return cache.get(id);
  const p = (async () => {
    const m = await loadManifest();
    const name = `subjects/s${String(id).padStart(3, "0")}.bin`;
    const buf = await fetch(new URL(name, BASE)).then((r) => {
      if (!r.ok) throw new Error(`missing ${name}`);
      return r.arrayBuffer();
    });
    return parse(buf, m.trials[id]);
  })();
  cache.set(id, p);
  return p;
}

// ERD value for class c, band b, channel ch, time bin t
export const erdAt = (task, c, b, ch, t) => task.erd[((c * NBAND + b) * NCH + ch) * NBIN + t];
export const psdAt = (task, c, ch, f) => task.psd[(c * NCH + ch) * NF + f];
export const DIMS = { NCH, NBAND, NBIN, NF, NUT };
