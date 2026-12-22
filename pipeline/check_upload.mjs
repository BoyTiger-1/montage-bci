// Parity check for the in-browser upload path: read real EDF files with app/js/readers.js,
// preprocess with app/js/pipeline.js, and compare to the Python artifacts from extract.py.
// usage: node pipeline/check_upload.mjs 7
import fs from "node:fs";
import { readBuffer } from "../app/js/readers.js";
import { buildTask, guessSite } from "../app/js/pipeline.js";
import { cvAccuracy } from "../app/js/decoder.js";
const R = new URL("../", import.meta.url).pathname;
const s = +(process.argv[2] || 7), S = String(s).padStart(3, "0");
const sites = JSON.parse(fs.readFileSync(R + "app/data/sites.json"));
for (const [task, runs, out] of [["lr", [4, 8, 12]], ["hf", [6, 10, 14]]]) {
  const recs = runs.map((r) => {
    const b = fs.readFileSync(`${R}data_raw/S${S}/S${S}R${String(r).padStart(2, "0")}.edf`);
    return readBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), `S${S}R${r}.edf`);
  });
  const names = recs[0].channels.map((c) => guessSite(c.label, sites));
  const t0 = performance.now();
  const { task: T, info } = buildTask(recs, { chans: names.map((_, i) => i), classMap: { T1: 0, T2: 1 } });
  const ms = performance.now() - t0;
  const OUT = process.env.PARITY_DIR || "/tmp";
  fs.writeFileSync(`${OUT}/parity_${task}_cov.bin`, Buffer.from(T.cov.buffer));
  fs.writeFileSync(`${OUT}/parity_${task}.json`, JSON.stringify({ names, n: T.n, labels: [...T.labels] }));
  console.log(task, "trials", info.ntr, info.perClass, "unmatched names", names.filter((n) => !n).length, "ms", ms.toFixed(0));
}
