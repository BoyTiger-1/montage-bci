# Run Montage locally

Static site, no build step. From this folder:

```
python3 -m http.server 5104 -d app
```

Open http://localhost:5104/

Any static host works (GitHub Pages: publish the `app/` folder). Optional URL params: `?s=7&task=hf` opens subject 7 on the hands-vs-feet task.

## Rebuilding the data (optional, ~25 min on 1 thread)

```
python3 -m venv .venv && .venv/bin/pip install numpy scipy mne scikit-learn
# download EEGMMIDB imagery runs 4,6,8,10,12,14 for S001-S109 into data_raw/SNNN/ (see pipeline/README in README.md)
.venv/bin/python pipeline/extract.py          # EDF -> data/sNNN.npz
.venv/bin/python pipeline/export.py           # -> app/data/subjects/*.bin + manifest.json
cd pipeline && ../.venv/bin/python analysis.py && ../.venv/bin/python analysis_motor.py
cp ../data/summary.json ../app/data/
node pipeline/check_js.mjs                    # JS decoder vs Python, should match exactly
```
