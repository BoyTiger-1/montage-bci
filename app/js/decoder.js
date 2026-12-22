// Filter-bank CSP + shrinkage LDA. Mirrors pipeline/decoder.py line for line so the
// browser reproduces the offline numbers.
import { cholesky, invLower, eigSym, solveSPD, inverse } from "./linalg.js";

export const N_FILT = 6, CSP_REG = 0.01, LDA_SHRINK = 0.1, N_FOLDS = 5;

export function filterOrder(k, n = N_FILT) {
  const out = [];
  let lo = 0, hi = k - 1;
  const m = Math.min(n, k);
  while (out.length < m) {
    out.push(lo++);
    if (out.length < m) out.push(hi--);
  }
  return out;
}

// Extract k x k sub-covariances for the chosen channels: returns [band][trial] -> Float64Array(k*k)
export function subCovs(task, chans) {
  const k = chans.length, n = task.n, res = [], NCH = task.nch, NB = task.nb ?? 2;
  for (let b = 0; b < NB; b++) {
    const arr = [];
    for (let t = 0; t < n; t++) {
      const base = (t * NB + b) * NCH * NCH, M = new Float64Array(k * k);
      for (let i = 0; i < k; i++) {
        const row = base + chans[i] * NCH;
        for (let j = 0; j < k; j++) M[i * k + j] = task.cov[row + chans[j]];
      }
      arr.push(M);
    }
    res.push(arr);
  }
  return res;
}

function trace(M, k) {
  let s = 0;
  for (let i = 0; i < k; i++) s += M[i * k + i];
  return s;
}

// Full CSP decomposition: returns all k filters (columns, eigen order) and the picked subset.
export function cspFit(covs, labels, idx, k) {
  const M = [new Float64Array(k * k), new Float64Array(k * k)], cnt = [0, 0];
  for (const t of idx) {
    const c = labels[t], C = covs[t], tr = trace(C, k);
    for (let i = 0; i < k * k; i++) M[c][i] += C[i] / tr;
    cnt[c]++;
  }
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < k * k; i++) M[c][i] /= cnt[c];
    const r = (CSP_REG * trace(M[c], k)) / k;
    for (let i = 0; i < k; i++) M[c][i * k + i] += r;
  }
  const S = new Float64Array(k * k);
  for (let i = 0; i < k * k; i++) S[i] = M[0][i] + M[1][i];
  const Li = invLower(cholesky(S, k), k);
  // A = Li M0 Li^T
  const T = new Float64Array(k * k), A = new Float64Array(k * k);
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let l = 0; l <= i; l++) s += Li[i * k + l] * M[0][l * k + j];
      T[i * k + j] = s;
    }
  for (let i = 0; i < k; i++)
    for (let j = 0; j <= i; j++) {
      let s = 0;
      for (let l = 0; l <= j; l++) s += T[i * k + l] * Li[j * k + l];
      A[i * k + j] = A[j * k + i] = s;
    }
  const { vals, vecs } = eigSym(A, k);
  // W = Li^T U
  const W = new Float64Array(k * k);
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let l = i; l < k; l++) s += Li[l * k + i] * vecs[l * k + j];
      W[i * k + j] = s;
    }
  return { W, vals, pick: filterOrder(k) };
}

function cspFeat(C, W, pick, k) {
  const f = new Float64Array(pick.length);
  pick.forEach((col, o) => {
    let v = 0;
    for (let i = 0; i < k; i++) {
      const wi = W[i * k + col];
      if (!wi) continue;
      let s = 0;
      for (let j = 0; j < k; j++) s += C[i * k + j] * W[j * k + col];
      v += wi * s;
    }
    f[o] = Math.log(Math.max(v, 1e-12));
  });
  return f;
}

function ldaFit(X, y) {
  const d = X[0].length, m = [new Float64Array(d), new Float64Array(d)], cnt = [0, 0];
  X.forEach((x, i) => { cnt[y[i]]++; for (let j = 0; j < d; j++) m[y[i]][j] += x[j]; });
  for (let c = 0; c < 2; c++) for (let j = 0; j < d; j++) m[c][j] /= cnt[c];
  const S = new Float64Array(d * d);
  X.forEach((x, i) => {
    const mu = m[y[i]];
    for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) S[a * d + b] += (x[a] - mu[a]) * (x[b] - mu[b]);
  });
  const den = Math.max(X.length - 2, 1);
  let tr = 0;
  for (let a = 0; a < d; a++) tr += S[a * d + a] / den;
  for (let i = 0; i < d * d; i++) S[i] = ((1 - LDA_SHRINK) * S[i]) / den;
  for (let a = 0; a < d; a++) S[a * d + a] += (LDA_SHRINK * tr) / d;
  const diff = new Float64Array(d);
  for (let j = 0; j < d; j++) diff[j] = m[1][j] - m[0][j];
  const w = solveSPD(S, diff, d);
  let b = 0;
  for (let j = 0; j < d; j++) b -= (w[j] * (m[0][j] + m[1][j])) / 2;
  return { w, b };
}

export function fitPredict(sub, labels, tr, te, k) {
  const Ftr = tr.map(() => []), Fte = te.map(() => []);
  for (let b = 0; b < sub.length; b++) {
    const { W, pick } = cspFit(sub[b], labels, tr, k);
    tr.forEach((t, i) => Ftr[i].push(...cspFeat(sub[b][t], W, pick, k)));
    te.forEach((t, i) => Fte[i].push(...cspFeat(sub[b][t], W, pick, k)));
  }
  const { w, b } = ldaFit(Ftr, tr.map((t) => labels[t]));
  return Fte.map((f) => f.reduce((s, v, j) => s + v * w[j], b));
}

// 5-fold CV with the exported fold ids. Returns accuracy and out-of-fold decision values.
export function cvAccuracy(task, chans, folds = task.folds, mask = null) {
  const k = chans.length;
  if (!k) return null;
  const sub = subCovs(task, chans);
  const n = task.n, dec = new Float64Array(n).fill(NaN);
  let correct = 0, total = 0;
  for (let f = 0; f < N_FOLDS; f++) {
    const tr = [], te = [];
    for (let t = 0; t < n; t++) {
      if (mask && !mask[t]) continue;
      (folds[t] === f ? te : tr).push(t);
    }
    if (!te.length) continue;
    const d = fitPredict(sub, task.labels, tr, te, k);
    te.forEach((t, i) => {
      dec[t] = d[i];
      correct += (d[i] > 0) === (task.labels[t] === 1) ? 1 : 0;
      total++;
    });
  }
  return { acc: correct / total, dec, correct, total };
}

// Train on runs 1-2, test on run 3 (held-out session block).
export function runSplitAccuracy(task, chans) {
  const k = chans.length, sub = subCovs(task, chans);
  const tr = [], te = [];
  for (let t = 0; t < task.n; t++) (task.runs[t] < 2 ? tr : te).push(t);
  const d = fitPredict(sub, task.labels, tr, te, k);
  let c = 0;
  te.forEach((t, i) => (c += (d[i] > 0) === (task.labels[t] === 1) ? 1 : 0));
  return c / te.length;
}

// Spatial patterns (forward model) of the two most discriminative mu-band filters, all trials.
export function cspPatterns(task, chans, band = 0) {
  const k = chans.length;
  if (k < 2) return null;
  const sub = subCovs(task, chans);
  const all = [...Array(task.n).keys()];
  const { W, vals } = cspFit(sub[band], task.labels, all, k);
  const A = inverse(W, k); // rows of inv(W) = patterns
  const pat = (col) => Array.from({ length: k }, (_, i) => A[col * k + i]);
  return { first: pat(0), last: pat(k - 1), vals: [vals[0], vals[k - 1]] };
}

// Binomial significance threshold for n trials at p < .05 (one-sided), chance 0.5
export function chanceThreshold(n, alpha = 0.05) {
  const logC = (n, k) => lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);
  for (let k = Math.ceil(n / 2); k <= n; k++) {
    let p = 0;
    for (let j = k; j <= n; j++) p += Math.exp(logC(n, j) - n * Math.LN2);
    if (p < alpha) return k / n;
  }
  return 1;
}
function lgamma(x) {
  // Stirling with corrections; fine for x >= 1
  if (x < 7) { let p = 1; while (x < 7) { p *= x; x++; } return lgamma(x) - Math.log(p); }
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * x) - 1 / (360 * x ** 3);
}
