# Montage

How few EEG electrodes does a brain-computer interface need, and where should they go?

Montage runs a motor-imagery decoder in your browser on real EEG from 106 people (PhysioNet EEGMMIDB), or on your own recording. A second lab's data (BCI Competition IV 2a, 9 people) serves as an offline cross-dataset check. Unplug electrodes from a real brain and watch decoding fail, analyze your own recording, or wire an OpenBCI headset and see how it scores before you buy gel.

Live: https://boytiger-1.github.io/montage-bci/

![Front page: one volunteer's scalp field and a live decoder](docs/01-hero.png)

## Why

Rehab BCIs for stroke and paralysis decode a drop in the 8-13 Hz mu rhythm over the motor cortex when someone imagines moving a hand. Clinical systems use 16-64 gel electrodes and a technician. Home and hobby headsets have 4-16 channels, and their placement is often whatever the headband covers. Every electrode you can drop makes a headset cheaper and faster to put on. Montage gives a measured answer to "I can afford N electrodes: where do they go, and what do I give up?"

## What you can do

**Read a brain** (`#/learn`). The place to start if EEG is new to you. Ten real single trials from one volunteer: you see the scalp map of mu-rhythm power, guess which hand they imagined (buttons or the arrow keys), and then see the truth and the decoder's answer. The four volunteers offered were chosen because their pattern is unusually clear (a C3-against-C4 rule reads 78% to 89% of their trials, against 56% for the median person). On the default, S072, the decoder gets nine of the ten and 91% of 45 trials. The closing screen explains what you were looking at and why decoders learn a pattern per person.

![Read a brain: guess the imagined hand from one real trial](docs/07-learn.png)

**Unplug a brain.** The front page shows volunteer S007's mu-rhythm map under a 64-electrode cap: at each site, how much more the 8-13 Hz rhythm fell for one imagined hand than the other, compared with the rest of the cap. The decoder reads it at 98%. Click electrodes to remove them; it retrains each time. A 4-sensor headband gets 51%. Unplug the whole motor strip and it stays at 98%, because this dataset's target appears on the left or right of a screen and sites over the back of the head can pick up gaze. The page says so.

![A headband-style layout: the field collapses and accuracy falls to chance](docs/02-headband.png)

**Analyze your own recording** (`#/analyze`). EDF, EDF+, BDF/BDF+ and OpenBCI GUI/CSV. A four-step wizard maps channels to 10-05 sites, picks the two cue events, and runs the electrode-budget search. Selection uses only the training part of the session. The held-out part and three population orders from the atlas are the checks. You get a report to print, or export as JSON or CSV. Nothing is uploaded.

![Report for the sample recording](docs/03-report.png)

**Design a headset** (`#/design`). Ganglion, Cyton or Cyton + Daisy. Click sites to assign channels, choose reference and bias, and score the exact montage live on EEGMMIDB people. A BCI IV 2a number appears only when that exact set of sites was scored offline (a published layout, a prefix of a transferred order, or the full 22-site cap). Exports: placement sheet (print to PDF), OpenBCI channel map CSV, a BrainFlow + MNE Python script, layout JSON and an SVG diagram.

![Headset designer](docs/04-designer.png)

Below the cap are two planning tools:

- **How many electrodes to buy.** Held-out accuracy against electrode count for the best placement, sensorimotor-only and random sites, with the Ganglion, Cyton and Cyton + Daisy marked and your design as a live dot. One sentence states the trade, e.g. for left vs right hand: 4 to 8 well-placed electrodes adds 3.0 points, 8 to 12 adds 2.0, all 64 is 0.8 above the best 8.
- **Measured to one head.** Enter nasion-to-inion and ear-to-ear in centimetres and every electrode gets a distance from Cz along the midline and sideways. The table is also on the printed sheet. It uses the 10-20 proportions (the ring through Fpz, T7, Oz and T8 is 40% of each measurement from Cz), so it is accurate to about a centimetre near the top of the head and less near the ears.

![Electrode-count planner and measured placement guide](docs/08-design-plan.png)

**Atlas** (`#/explore`). Any of the 106 EEGMMIDB people. Toggle electrodes, compare layouts (Cyton default, Muse-style, EPOC-style, C3/Cz/C4), run a per-person search, and play the mu-rhythm movie with time courses and spectra.

**Findings** (`#/findings`). The answer is the headline: eight electrodes in the right places score 64%, all 64 score 65%, eight at random 59%. Below it: population curves scored on held-out people, per-person vs shared montages, cross-dataset transfer, and a small scalp beside each finding showing the sites it is about.

**Method** (`#/method`). One real S007 trial followed through the pipeline: scalp map, the two frequency bands, the 64x64 electrode-pair table, and the decoder's single number. Then the full method, verification, limits and credits.

![Method: one trial through the pipeline](docs/09-method.png)

Technical terms (mu rhythm, montage, CSP, LDA, cross-validation, chance threshold and others) are underlined the first time they appear on a page; hover or focus them for a one-line definition.

![Findings](docs/05-findings.png)

**Projects** (`#/projects`). Analyses and designs saved in IndexedDB, each with a small scalp of its electrodes, with export and import of single projects or everything, plus default analysis settings.

## Findings

| | EEGMMIDB (106 people, 64 ch) | BCI IV 2a (9 people, 22 ch) |
|---|---|---|
| Full cap, left vs right hand | 64.6% | 80.7% |
| Best 8, scored on held-out people | 63.8% | 78.6% |
| Best 8, sensorimotor sites only | 61.7% | (all sensorimotor) |
| 8 random sites | 58.5% | |
| Muse-style headband (AF7, AF8, T9, T10) | 53.9% | |
| 8 sites fitted per person vs one shared montage (held-out) | 62.3% vs 64.2% | 75.8% vs 77.8% |

1. Placement matters about as much as count.
2. On EEGMMIDB the best montage partly reads visual cortex (O1, PO4) because of the on-screen cue. BCI IV 2a, with a centred arrow cue, picks only sensorimotor sites.
3. Fitting electrodes per person from a short calibration overfits in both labs. Start new users from a population montage.
4. The EEGMMIDB sensorimotor order transfers unchanged to BCI IV 2a: 77.8% with 6 electrodes, against 77.3% for 2a's own held-out best 6.

## How it works

1. Filter each channel into mu (8-13 Hz) and beta (13-30 Hz) with a 4th-order Butterworth, zero-phase.
2. Cut 0.5-3.0 s after each cue and store one covariance matrix per trial and band. Removing an electrode is exact: drop its row and column. No common-average reference, so removed electrodes can't leak into kept ones.
3. Decode with filter-bank CSP (6 filters per band, Cholesky whitening, Jacobi eigensolver) and shrinkage LDA, scored with stratified 5-fold cross-validation.
4. Search with greedy forward selection. Population orders are chosen on half the people and scored on the other half, then swapped.

The JavaScript decoder and filters are checked against the Python pipeline:

- `node pipeline/check_js.mjs` re-scores every person-task pair in JS: 212 for EEGMMIDB, plus 18 for BCI IV 2a when a local copy of its per-person files exists (otherwise it says it skipped them). The largest |JS - Python| difference is 0.
- `pipeline/check_upload.mjs` + `check_upload.py` run the browser's EDF reader and filters on raw S007 files. Covariances match Python to 3e-8 relative error, and accuracies are identical.

## Layout

```
app/            static site (GitHub Pages serves this folder)
  js/views/     home, learn, explore, findings, analyze, report, design, projects, method
  js/terms.js   plain-word definitions
  js/           decoder, dsp (Butterworth + sosfiltfilt), readers (EDF/BDF/CSV), pipeline, store (IndexedDB), worker
  data/         eegmmidb/ (per-person binaries + summary), bnci2a/ (manifest + aggregate summary only), sites.json, compare.json
  samples/      S007 runs 4/8/12 for the one-click sample
pipeline/       Python extraction, analysis, export, and JS-vs-Python parity checks
```

## BCI IV 2a data is not redistributed

The app ships only aggregate BCI IV 2a results (`app/data/bnci2a/manifest.json`, `summary.json` and `compare.json`: accuracies and electrode orders, no per-person signals or features). In-browser decoding covers EEGMMIDB and your own files. To reproduce the 2a numbers, download the BNCI 2014-001 files (A01T.mat to A09E.mat) from BNCI Horizon 2020 (http://bnci-horizon-2020.eu/database/data-sets) or fetch them with MOABB (`moabb.datasets.BNCI2014_001`), put them in `data_raw/bnci2a/`, and follow RUN.md. `export.py` writes the 2a per-person files to `app/data/bnci2a/subjects/`, which is git-ignored.

## Run it

See [RUN.md](RUN.md). Short version: `python3 -m http.server 5104 -d app`, then open http://localhost:5104/.

## Credits and honesty

- Data: PhysioNet EEGMMIDB, ODC-By (Goldberger et al. 2000; Schalk et al. 2004). BCI Competition IV 2a (Brunner et al. 2008), via BNCI Horizon 2020, used offline only and not redistributed.
- Electrode coordinates: MNE-Python `standard_1005`. EDF loading in the offline pipeline uses MNE-Python. Filter design follows SciPy.
- Fonts: Geist (Vercel) and IBM Plex Mono, SIL OFL, self-hosted.
- Consumer layouts are approximations placed on a research cap (Muse's TP9/TP10 become T9/T10). They are not the real devices with their dry electrodes.
- Accuracy is offline, cross-validated decoding of imagined movement. It is not a clinical measure.
- I used an AI coding assistant (Claude) while writing the code and text. The analysis, the checks and the conclusions are described here so they can be verified.
