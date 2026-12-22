// Turns a user's own recording(s) into the same per-trial covariance "task" the atlas uses,
// with exactly the preprocessing of pipeline/extract.py (verified in pipeline/check_upload.mjs).
import { butterBandpass, sosfiltfilt, covariance, welch } from "./dsp.js";

export const DEFAULTS = { window: [0.5, 3.0], bands: [[8, 13], [13, 30]], erdRange: [-1, 4] };
const ERD_BINS = 20;

// Common EEG channel naming -> 10-05 site name (case-insensitive match against sites.json)
export function guessSite(label, sites) {
  const lut = guessSite._lut ??= new Map();
  if (!lut.size || guessSite._src !== sites) {
    lut.clear();
    for (const n of Object.keys(sites)) lut.set(n.toLowerCase(), n);
    // old 10-20 names
    for (const [a, b] of [["t3", "T7"], ["t4", "T8"], ["t5", "P7"], ["t6", "P8"]]) lut.set(a, b);
    guessSite._src = sites;
  }
  let s = String(label).trim();
  s = s.replace(/^(EEG|EXG)[\s_-]*/i, "").replace(/[-_ ](REF|Ref|LE|AVG|A1|A2|M1|M2)$/i, "").replace(/\.+$/g, "").replace(/\s+/g, "");
  return lut.get(s.toLowerCase()) ?? null;
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function makeFolds(labels, seed = 1, k = 5) {
  const rnd = mulberry32(seed);
  const folds = new Uint8Array(labels.length);
  for (const c of [0, 1]) {
    const idx = [];
    labels.forEach((l, i) => l === c && idx.push(i));
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    idx.forEach((t, i) => (folds[t] = i % k));
  }
  return folds;
}

/**
 * runs: recordings (same fs). chans: indices into each run's channels (by position, matched by label upstream).
 * classMap: { code: 0|1 }. Returns { task, info } or throws a readable Error.
 */
export function buildTask(runs, { chans, classMap, window = DEFAULTS.window, bands = DEFAULTS.bands, onProgress } = {}) {
  if (!runs.length) throw new Error("No recordings loaded.");
  const fs = runs[0].fs;
  if (runs.some((r) => Math.abs(r.fs - fs) > 1e-6)) throw new Error("All files must have the same sampling rate.");
  if (bands.some(([, hi]) => hi >= fs / 2)) throw new Error(`Band edge above Nyquist (${fs / 2} Hz).`);
  const nch = chans.length;
  if (nch < 1) throw new Error("Select at least one EEG channel.");
  const [t0, t1] = window;
  const covs = [], labels = [], runIdx = [];
  const erdAcc = [0, 1].map(() => ({ sum: new Float64Array(bands.length * nch * ERD_BINS), n: 0 }));
  const psdAcc = [0, 1].map(() => ({ sum: new Float64Array(nch * 37), n: 0 }));
  const sosB = bands.map(([lo, hi]) => butterBandpass(4, lo, hi, fs));
  const sosBB = butterBandpass(4, 2, Math.min(45, fs / 2 - 1), fs);
  const nper = Math.round(fs);
  let skipped = 0;
  runs.forEach((run, ri) => {
    const x = chans.map((c) => run.channels[c].data);
    const filt = sosB.map((sos, bi) => {
      onProgress?.(`Filtering ${run.name}: ${bands[bi][0]}-${bands[bi][1]} Hz`, (ri + bi / bands.length) / runs.length);
      return x.map((row) => sosfiltfilt(sos, row));
    });
    const bb = x.map((row) => sosfiltfilt(sosBB, row));
    const n = x[0].length;
    for (const ev of run.events) {
      if (!(ev.code in classMap)) continue;
      const c = classMap[ev.code];
      const s0 = Math.round((ev.onset + t0) * fs), s1 = s0 + Math.round((t1 - t0) * fs);
      const edges = Array.from({ length: ERD_BINS + 1 }, (_, k) => Math.round((ev.onset + DEFAULTS.erdRange[0] + 0.25 * k) * fs));
      if (edges[0] < 0 || edges[ERD_BINS] > n || s1 > n) { skipped++; continue; }
      covs.push(filt.map((rows) => covariance(rows, s0, s1)));
      labels.push(c);
      runIdx.push(ri);
      const E = erdAcc[c];
      filt.forEach((rows, b) => rows.forEach((row, ch) => {
        for (let k = 0; k < ERD_BINS; k++) {
          let s = 0;
          for (let t = edges[k]; t < edges[k + 1]; t++) s += row[t] * row[t];
          E.sum[(b * nch + ch) * ERD_BINS + k] += s / (edges[k + 1] - edges[k]);
        }
      }));
      E.n++;
      const P = psdAcc[c];
      bb.forEach((row, ch) => {
        const seg = row.subarray(s0, s1);
        const np_ = Math.min(nper, seg.length);
        const { p } = welch(seg, fs, np_, 40);
        for (let k = 4; k <= 40; k++) P.sum[ch * 37 + (k - 4)] += p[Math.round((k * np_) / fs)] || 0;
      });
      P.n++;
    }
  });
  const ntr = labels.length;
  const cnt = [labels.filter((l) => l === 0).length, labels.filter((l) => l === 1).length];
  if (cnt[0] < 5 || cnt[1] < 5) {
    throw new Error(`Need at least 5 trials of each class; found ${cnt[0]} and ${cnt[1]}${skipped ? ` (${skipped} skipped: too close to the start or end of a recording)` : ""}.`);
  }
  const NB = bands.length;
  const cov = new Float64Array(ntr * NB * nch * nch);
  covs.forEach((perBand, t) => perBand.forEach((C, b) => cov.set(C, (t * NB + b) * nch * nch)));
  // ERD: % change vs the 4 bins before the cue, laid out [class][band][ch][bin] like the atlas
  const erd = new Float32Array(2 * NB * nch * ERD_BINS);
  for (const c of [0, 1]) {
    const E = erdAcc[c];
    for (let b = 0; b < NB; b++)
      for (let ch = 0; ch < nch; ch++) {
        const o = (b * nch + ch) * ERD_BINS;
        let base = 0;
        for (let k = 0; k < 4; k++) base += E.sum[o + k];
        base /= 4;
        for (let k = 0; k < ERD_BINS; k++) erd[((c * NB + b) * nch + ch) * ERD_BINS + k] = (100 * (E.sum[o + k] - base)) / (base || 1);
      }
  }
  const psd = new Float32Array(2 * nch * 37);
  for (const c of [0, 1]) for (let i = 0; i < nch * 37; i++) psd[c * nch * 37 + i] = 10 * Math.log10(psdAcc[c].sum[i] / psdAcc[c].n || 1e-12);
  // held-out split: last run is the test run; one run -> last third of trials
  const R = runs.length;
  const runs8 = new Uint8Array(ntr);
  if (R >= 2) runIdx.forEach((r, i) => (runs8[i] = r === R - 1 ? 2 : 0));
  else labels.forEach((_, i) => (runs8[i] = i >= Math.floor((2 * ntr) / 3) ? 2 : 0));
  const labels8 = Uint8Array.from(labels);
  const task = { n: ntr, nch, nb: NB, labels: labels8, runs: runs8, folds: makeFolds(labels, 7), cov, erd, psd };
  return {
    task,
    info: { fs, ntr, perClass: cnt, skipped, nRuns: R, split: R >= 2 ? `runs 1-${R - 1} → run ${R}` : "first 2/3 → last 1/3 of trials" },
  };
}
