// node pipeline/check_js.mjs  -> prints JS CV accuracies to compare against decoder.py
import fs from "node:fs";
import { parse } from "../app/js/data.js";
import { cvAccuracy } from "../app/js/decoder.js";
const m = JSON.parse(fs.readFileSync(new URL("../app/data/manifest.json", import.meta.url)));
const ch = (n) => m.channels.indexOf(n);
for (const s of [1, 2, 7, 42]) {
  const b = fs.readFileSync(new URL(`../app/data/subjects/s${String(s).padStart(3, "0")}.bin`, import.meta.url));
  const d = parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), m.trials[s]);
  for (const t of ["lr", "hf"]) {
    const t0 = performance.now();
    const a64 = cvAccuracy(d[t], [...Array(64).keys()]).acc;
    const ms = performance.now() - t0;
    const a3 = cvAccuracy(d[t], ["C3", "Cz", "C4"].map(ch)).acc;
    console.log(s, t, a64.toFixed(4), a3.toFixed(4), ms.toFixed(0) + "ms");
  }
}
