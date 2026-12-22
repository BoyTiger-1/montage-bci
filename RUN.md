# Run Montage locally

Static site, no build step. From this folder:

```
python3 -m http.server 5104 -d app
```

Open http://localhost:5104/

Any static host works (GitHub Pages: publish the `app/` folder).

## Routes

`#/` live decoder · `#/explore` atlas workbench, EEGMMIDB (`?s=7&task=lr|hf&ch=C3,Cz,C4`) · `#/findings` · `#/analyze` · `#/report/<id>` · `#/design` (`?hw=cyton&sites=C3,Cz,C4&ref=A1&gnd=A2`) · `#/projects` · `#/method`. Old links of the form `?s=7&task=hf` redirect to the workbench.

## Try the upload path

On `#/analyze`, press "Try it with a sample recording" (EEGMMIDB S007, 3 EDF runs), or drop your own EDF/BDF/OpenBCI files.

## Checks

```
node pipeline/check_js.mjs        # JS decoder vs Python on every person-task pair; 2a only if a local copy exists (data/bnci2a_app_subjects or app/data/bnci2a/subjects), else it prints SKIPPED
PARITY_DIR=/tmp/montage node pipeline/check_upload.mjs && .venv/bin/python pipeline/check_upload.py
                                  # browser EDF reader + filters vs the Python pipeline (needs data_raw/S007)
```

## Rebuilding the data (optional, about 30 min on 1 thread)

```
python3 -m venv .venv && .venv/bin/pip install numpy scipy mne scikit-learn
# EEGMMIDB imagery runs 4,6,8,10,12,14 for S001-S109 into data_raw/SNNN/
# BCI IV 2a A01T..A09E .mat files (BNCI Horizon 2020) into data_raw/bnci2a/
.venv/bin/python pipeline/extract.py && .venv/bin/python pipeline/extract_bnci.py
cd pipeline
for ds in eegmmidb bnci2a; do DS=$ds ../.venv/bin/python analysis.py; DS=$ds ../.venv/bin/python analysis_motor.py; ../.venv/bin/python export.py $ds; done
../.venv/bin/python export_sites.py && ../.venv/bin/python compare.py
node check_js.mjs
```
