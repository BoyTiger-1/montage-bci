// node pipeline/check_js.mjs
// Re-scores every person's full cap with the browser decoder (app/js/decoder.js) and
// compares it with the Python reference numbers stored in app/data/<ds>/summary.json.
// EEGMMIDB per-person files ship in app/data/eegmmidb/subjects. BCI IV 2a per-person files are
// not redistributed; export.py writes them to app/data/bnci2a/subjects, and you can keep a local
// copy in data/bnci2a_app_subjects/ (git-ignored). If neither exists, 2a is skipped.
import fs from "node:fs";
import { parse } from "../app/js/data.js";
import { cvAccuracy } from "../app/js/decoder.js";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url));
let worst = 0, n = 0;
const SUBJ_DIRS = { eegmmidb: ["../app/data/eegmmidb/subjects"], bnci2a: ["../data/bnci2a_app_subjects", "../app/data/bnci2a/subjects"] };
for (const ds of ["eegmmidb", "bnci2a"]) {
  const dir = SUBJ_DIRS[ds].find((d) => fs.existsSync(new URL(d, import.meta.url)));
  if (!dir) { console.log(`${ds}: SKIPPED, per-person files not found (looked in ${SUBJ_DIRS[ds].join(", ")})`); continue; }
  const m = JSON.parse(read(`../app/data/${ds}/manifest.json`));
  const S = JSON.parse(read(`../app/data/${ds}/summary.json`));
  const nch = m.channels.length;
  const t0 = performance.now();
  m.subjects.forEach((s, i) => {
    const b = read(`${dir}/s${String(s).padStart(3, "0")}.bin`);
    const d = parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), m.trials[s], nch);
    for (const t of ["lr", "hf"]) {
      const js = cvAccuracy(d[t], [...Array(nch).keys()]).acc;
      const py = S.tasks[t].full64_per_subject[i];
      worst = Math.max(worst, Math.abs(js - py)); n++;
    }
  });
  console.log(`${ds}: ${m.subjects.length} people x 2 tasks from ${dir}, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
console.log(`${n} full-cap scores compared, largest |JS - Python| = ${worst.toExponential(2)}`);
process.exit(worst < 1e-9 ? 0 : 1);
