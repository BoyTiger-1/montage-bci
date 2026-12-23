// Signal processing that mirrors scipy.signal exactly where the decoder depends on it:
// butter(4, [lo, hi], 'band', output='sos') + sosfiltfilt (odd padding, steady-state init).
// Everything else (band power, Welch) is for display.

// ---- complex helpers ----
const c = (re, im = 0) => ({ re, im });
const cadd = (a, b) => c(a.re + b.re, a.im + b.im);
const csub = (a, b) => c(a.re - b.re, a.im - b.im);
const cmul = (a, b) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return c((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const csqrt = (a) => { const r = Math.hypot(a.re, a.im); const re = Math.sqrt((r + a.re) / 2); const im = Math.sign(a.im || 1) * Math.sqrt(Math.max(0, (r - a.re) / 2)); return c(re, im); };
const cscale = (a, s) => c(a.re * s, a.im * s);

/** Butterworth band-pass as second-order sections [b0,b1,b2,1,a1,a2], same design as scipy. */
export function butterBandpass(order, lo, hi, fs) {
  // scipy: Wn normalized to Nyquist then pre-warped with fs=2
  const w1 = 4 * Math.tan((Math.PI * (2 * lo / fs)) / 2);
  const w2 = 4 * Math.tan((Math.PI * (2 * hi / fs)) / 2);
  const bw = w2 - w1, wo = Math.sqrt(w1 * w2);
  // analog prototype poles: p = -exp(j*pi*m/(2N)), m = -N+1 .. N-1 step 2
  const pl = [];
  for (let m = -order + 1; m < order; m += 2) {
    const th = (Math.PI * m) / (2 * order);
    pl.push(c(-Math.cos(th), -Math.sin(th)));
  }
  // lp -> bp
  const pb = [];
  for (const p of pl) {
    const ps = cscale(p, bw / 2);
    const d = csqrt(csub(cmul(ps, ps), c(wo * wo)));
    pb.push(cadd(ps, d), csub(ps, d));
  }
  let k = bw ** order;
  // bilinear (fs=2 -> fs2 = 4); zeros: N at s=0 -> z=1, N at infinity -> z=-1
  const fs2 = 4;
  const pz = pb.map((p) => cdiv(cadd(c(fs2), p), csub(c(fs2), p)));
  // k_z = k * real(prod(fs2 - z) / prod(fs2 - p)), z = N zeros at 0
  let num = c(fs2 ** order), den = c(1);
  for (const p of pb) den = cmul(den, csub(c(fs2), p));
  k *= cdiv(num, den).re;
  // pair conjugate poles: keep those with im > 0 and their conjugates
  const upper = pz.filter((p) => p.im > 1e-12);
  const sos = upper.map((p, i) => {
    const a1 = -2 * p.re, a2 = p.re * p.re + p.im * p.im;
    // each section gets one zero at +1 and one at -1: (1 - z^-2)
    const g = i === 0 ? k : 1;
    return [g, 0, -g, 1, a1, a2];
  });
  if (sos.length !== order) throw new Error("pole pairing failed");
  return sos;
}

function lfilterZi2(b, a) {
  // scipy lfilter_zi for a 2nd-order section (a0 = 1)
  const [b0, b1, b2] = b, [, a1, a2] = a;
  const B0 = b1 - a1 * b0, B1 = b2 - a2 * b0;
  // [[1+a1, -1], [a2, 1]] zi = B
  const det = (1 + a1) * 1 - -1 * a2;
  return [(B0 * 1 + 1 * B1) / det, ((1 + a1) * B1 - a2 * B0) / det];
}

function sosfiltZi(sos) {
  let scale = 1;
  return sos.map((s) => {
    const zi = lfilterZi2(s.slice(0, 3), s.slice(3)).map((v) => v * scale);
    scale *= (s[0] + s[1] + s[2]) / (s[3] + s[4] + s[5]);
    return zi;
  });
}

function sosfiltInPlace(sos, x, zi, x0) {
  for (let s = 0; s < sos.length; s++) {
    const [b0, b1, b2, , a1, a2] = sos[s];
    let z0 = zi[s][0] * x0, z1 = zi[s][1] * x0;
    for (let n = 0; n < x.length; n++) {
      const xn = x[n];
      const y = b0 * xn + z0;
      z0 = b1 * xn - a1 * y + z1;
      z1 = b2 * xn - a2 * y;
      x[n] = y;
    }
  }
}

/** Zero-phase filtering identical to scipy.signal.sosfiltfilt(sos, x) (padtype odd, default padlen). */
export function sosfiltfilt(sos, x) {
  const nzB = sos.filter((s) => s[2] === 0).length, nzA = sos.filter((s) => s[5] === 0).length;
  const pad = 3 * (2 * sos.length + 1 - Math.min(nzB, nzA));
  const n = x.length;
  if (n <= pad) throw new Error(`signal too short to filter (${n} samples)`);
  const ext = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) ext[i] = 2 * x[0] - x[pad - i];
  for (let i = 0; i < n; i++) ext[pad + i] = x[i];
  for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  const zi = sosfiltZi(sos);
  sosfiltInPlace(sos, ext, zi, ext[0]);
  ext.reverse();
  sosfiltInPlace(sos, ext, zi, ext[0]);
  ext.reverse();
  return ext.subarray(pad, pad + n);
}

/** Sample covariance (ddof=1) of channels x[ch][s0:s1] -> Float64Array(nch*nch) */
export function covariance(rows, s0, s1) {
  const nch = rows.length, n = s1 - s0;
  const mu = rows.map((r) => { let s = 0; for (let i = s0; i < s1; i++) s += r[i]; return s / n; });
  const C = new Float64Array(nch * nch);
  for (let i = 0; i < nch; i++) {
    const ri = rows[i], mi = mu[i];
    for (let j = i; j < nch; j++) {
      const rj = rows[j], mj = mu[j];
      let s = 0;
      for (let t = s0; t < s1; t++) s += (ri[t] - mi) * (rj[t] - mj);
      C[i * nch + j] = C[j * nch + i] = s / (n - 1);
    }
  }
  return C;
}

/** Welch PSD with Hann window, 50% overlap, nperseg samples; returns {f, p} (density, like scipy). */
export function welch(x, fs, nperseg, fmax = Infinity) {
  const w = Float64Array.from({ length: nperseg }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nperseg));
  const wss = w.reduce((s, v) => s + v * v, 0);
  const step = nperseg >> 1, nf = (nperseg >> 1) + 1;
  const acc = new Float64Array(nf);
  let segs = 0;
  for (let st = 0; st + nperseg <= x.length; st += step) {
    let mean = 0;
    for (let i = 0; i < nperseg; i++) mean += x[st + i];
    mean /= nperseg;
    for (let k = 0; k < nf; k++) {
      if ((k * fs) / nperseg > fmax + 1) break;
      let re = 0, im = 0;
      for (let i = 0; i < nperseg; i++) {
        const v = (x[st + i] - mean) * w[i], ang = (-2 * Math.PI * k * i) / nperseg;
        re += v * Math.cos(ang); im += v * Math.sin(ang);
      }
      let p = (re * re + im * im) / (fs * wss);
      if (k > 0 && k < nf - 1) p *= 2;
      acc[k] += p;
    }
    segs++;
  }
  return { f: Array.from({ length: nf }, (_, k) => (k * fs) / nperseg), p: Array.from(acc, (v) => v / Math.max(segs, 1)) };
}
