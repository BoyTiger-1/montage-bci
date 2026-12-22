// Scalp topography: 2D biharmonic-spline interpolation (Sandwell 1987, same idea as
// MATLAB griddata 'v4') of channel values, drawn to a canvas inside the head outline.

const cacheSolve = new Map();

function green(r2) {
  return r2 <= 0 ? 0 : r2 * (0.5 * Math.log(r2) - 1); // r^2 (ln r - 1)
}

function solveWeights(xy, vals) {
  const n = xy.length;
  const A = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const dx = xy[i][0] - xy[j][0], dy = xy[i][1] - xy[j][1];
      A[i * n + j] = green(dx * dx + dy * dy);
    }
  // Gaussian elimination with partial pivoting
  const M = A, b = Float64Array.from(vals);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (p !== c) {
      for (let k = 0; k < n; k++) [M[c * n + k], M[p * n + k]] = [M[p * n + k], M[c * n + k]];
      [b[c], b[p]] = [b[p], b[c]];
    }
    const d = M[c * n + c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = M[r * n + c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k];
      b[r] -= f * b[c];
    }
  }
  const w = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let k = i + 1; k < n; k++) s -= M[i * n + k] * w[k];
    w[i] = s / (M[i * n + i] || 1e-12);
  }
  return w;
}

// Diverging ramp: indigo (negative) -> warm grey -> crimson (positive)
const NEG = [64, 140, 240], MID = [52, 55, 58], POS = [240, 84, 76]; // blue <-> red, grey midpoint for a dark ground (dataviz diverging pair)
export function divColor(t) {
  // t in [-1, 1]
  const a = Math.max(-1, Math.min(1, t));
  const e = Math.abs(a) ** 0.85;
  const [p, q] = a < 0 ? [MID, NEG] : [MID, POS];
  return [0, 1, 2].map((i) => Math.round(p[i] + (q[i] - p[i]) * e));
}
export function seqColor(t) {
  const a = Math.max(0, Math.min(1, t)) ** 0.9;
  return [0, 1, 2].map((i) => Math.round(MID[i] + (POS[i] - MID[i]) * a));
}
export function divCss(t) {
  const [r, g, b] = divColor(t);
  return `rgb(${r},${g},${b})`;
}

/**
 * Draw an interpolated map.
 * xy: [[x,y]] in head units (r=1 at ear ring), vals: number[], opts.range: symmetric max abs.
 * Canvas maps head units [-R, R] to its pixel square.
 */
export function drawTopo(canvas, xy, vals, { range, R = 1.42, clip = 1.04, contours = 6, seq = false, maskDist = 0 } = {}) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!xy.length) return;
  const mean = seq ? 0 : vals.reduce((a, b) => a + b, 0) / vals.length;
  const v0 = vals.map((v) => v - mean);
  const w = xy.length > 1 ? solveWeights(xy, v0) : null;
  const max = range ?? Math.max(...vals.map(Math.abs), 1e-9);
  const step = 2; // render at half resolution then let the browser smooth
  const gw = Math.ceil(W / step), gh = Math.ceil(H / step);
  const img = ctx.createImageData(gw, gh);
  const field = new Float32Array(gw * gh).fill(NaN);
  for (let py = 0; py < gh; py++) {
    const y = R - ((py + 0.5) / gh) * 2 * R;
    for (let px = 0; px < gw; px++) {
      const x = -R + ((px + 0.5) / gw) * 2 * R;
      if (x * x + y * y > clip * clip) continue;
      if (maskDist) {
        let near = false;
        for (let i = 0; i < xy.length && !near; i++) {
          const dx = x - xy[i][0], dy = y - xy[i][1];
          near = dx * dx + dy * dy < maskDist * maskDist;
        }
        if (!near) continue;
      }
      let v;
      if (!w) v = vals[0];
      else {
        v = mean;
        for (let i = 0; i < xy.length; i++) {
          const dx = x - xy[i][0], dy = y - xy[i][1];
          v += w[i] * green(dx * dx + dy * dy);
        }
      }
      field[py * gw + px] = v;
      const [r, g, b] = seq ? seqColor(v / max) : divColor(v / max);
      const o = (py * gw + px) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  const off = new OffscreenCanvas(gw, gh);
  off.getContext("2d").putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(off, 0, 0, W, H);
  // contour lines (marching squares, light)
  if (contours) {
    ctx.strokeStyle = "rgba(8,9,10,0.32)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c <= contours; c++)
      for (const sgn of [-1, 1]) {
        const lvl = (sgn * c * max) / (contours + 1);
        for (let py = 0; py < gh - 1; py++)
          for (let px = 0; px < gw - 1; px++) {
            const a = field[py * gw + px], b = field[py * gw + px + 1],
              d = field[(py + 1) * gw + px], e = field[(py + 1) * gw + px + 1];
            if ([a, b, d, e].some(Number.isNaN)) continue;
            const pts = [];
            const edge = (v1, v2, x1, y1, x2, y2) => {
              if ((v1 - lvl) * (v2 - lvl) < 0) {
                const t = (lvl - v1) / (v2 - v1);
                pts.push([(x1 + t * (x2 - x1)) * step, (y1 + t * (y2 - y1)) * step]);
              }
            };
            edge(a, b, px, py, px + 1, py);
            edge(b, e, px + 1, py, px + 1, py + 1);
            edge(d, e, px, py + 1, px + 1, py + 1);
            edge(a, d, px, py, px, py + 1);
            if (pts.length >= 2) {
              ctx.moveTo(pts[0][0] + step / 2, pts[0][1] + step / 2);
              ctx.lineTo(pts[1][0] + step / 2, pts[1][1] + step / 2);
            }
          }
      }
    ctx.stroke();
  }
}

// Head outline (nose + ears) as an SVG path string in head units, to overlay.
export function headOutlinePath(r = 1.0) {
  const nose = `M ${-0.12 * r} ${-0.99 * r} L 0 ${-1.13 * r} L ${0.12 * r} ${-0.99 * r}`;
  const ear = (s) =>
    `M ${s * 0.985 * r} ${-0.12 * r} C ${s * 1.1 * r} ${-0.16 * r}, ${s * 1.11 * r} ${0.16 * r}, ${s * 0.985 * r} ${0.12 * r}`;
  return { nose, earL: ear(-1), earR: ear(1) };
}
