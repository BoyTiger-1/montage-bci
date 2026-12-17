# Montage

How few EEG electrodes does a motor-imagery brain-computer interface need, and where should they go?

Montage is a browser workbench built on EEG from 106 people. Click electrodes on a 64-channel cap to add or remove them, and a real decoder (filter-bank CSP + shrinkage LDA) retrains from scratch on that person's trials and reports its cross-validated accuracy in under a second. Everything runs client-side. There is no server and no model download.

![Hero](docs/01-hero.png)

## Why

Motor-imagery BCIs read the drop in the 8-13 Hz mu rhythm over the motor cortex when someone imagines moving a hand or foot. They are used in stroke rehabilitation and for control and communication after paralysis. Clinical systems use 16 to 64 gel electrodes and a technician to set them up. Every electrode you can drop makes a headset cheaper and quicker to put on, which matters a lot if the goal is daily use at home.

People building low-cost BCIs mostly guess at electrode placement. A lot of hobby projects end up on the forehead (Fp1/Fp2) because that is where a headband sits, and the forehead mostly records eye blinks. I wanted a straight, measured answer to "I can afford 4 or 8 electrodes, where do they go and what do I lose?"

## What you can do

### Workbench

Pick one of 106 people and a task (left vs right hand, or both hands vs both feet). Start from a layout (full cap, C3/Cz/C4, OpenBCI Cyton default 8, Muse-style 4, Emotiv EPOC-style 14, the population's best 4 or 8) or click your own. You see:
- 5-fold cross-validated accuracy, with the binomial threshold for "better than guessing" at that trial count
- every trial's out-of-fold decoder output, so you can see which trials it gets wrong
- a scalp map of the person's mu-rhythm change, or the CSP spatial pattern the decoder actually learned over your chosen sites
- a running lab notebook of everything you tried

![Workbench](docs/02-workbench.png)

### Electrode fitting

Give it a budget (2-12) and it runs greedy forward selection for that person, scoring candidates only on their first two runs and reporting accuracy on the third run, which it never saw. You can restrict it to sensorimotor sites.

![Fitting](docs/03-fitting.png)

### The signal

An animated scalp map of band power from 1 s before the cue to 4 s after, for each imagined movement, plus the time course and spectrum at any electrode. For most good decoders you can watch the mu rhythm drop over the left motor cortex for right-hand imagery and over the right for left-hand imagery.

![Signal](docs/04-signal.png)

### 106 people

The population results: accuracy against electrode count for the best montage, random montages and common consumer layouts.

![Population](docs/05-population.png)

## Findings (106 people, left vs right hand imagery)

| Montage | Electrodes | Mean CV accuracy |
|---|---|---|
| Full cap | 64 | 64.6% |
| Best sites, chosen on other people | 8 | 63.8% |
| Best sensorimotor-only sites, chosen on other people | 8 | 61.7% |
| OpenBCI Cyton default layout | 8 | 61.8% |
| Random sites (mean of 20 draws) | 8 | 58.5% |
| C3, Cz, C4 | 3 | 60.8% |
| Fp1, Fp2, C3, C4 | 4 | 59.1% |
| Muse-style (AF7, AF8, T9, T10) | 4 | 53.9% |

1. Placement matters about as much as count. Eight well-placed sites get within 0.8 points of the full cap. The best 3 sites roughly match 9 random ones. The Muse-style headband has no electrode over the motor cortex and is barely above chance. Adding Fp1/Fp2 to C3/C4 does less than adding Cz.
2. The best montage partly cheats. In this dataset the cue appears on the left or right of the screen, and the search keeps picking occipital electrodes (O1, PO4, PO3). They pick up shifts in visual attention, not motor imagery. Restricted to sensorimotor sites, 8 electrodes score 61.7% instead of 63.8%. A decoder will use any signal that separates the classes, and it cannot tell you which one it used. The CSP pattern view in the workbench is how you catch it.
3. Per-person fitting overfits. Choosing 8 sites per person from about 30 calibration trials scored 62.3% on their held-out run. The same 8 sites for everyone scored 64.2%, and all 64 channels scored 63.3%. With this little data, a shared montage beats both.

Hands vs feet follows the same pattern: 69.9% with 64 channels, 69.5% with the best 8, 67.8% with the best 8 sensorimotor sites, 66.0% for the Cyton default.

These are offline, cued trials from mostly untrained volunteers, so absolute accuracy is modest. The comparisons between montages are the point.

## How it works

Data: [PhysioNet EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) (Schalk et al. 2004): 109 volunteers, 64 channels, 160 Hz. Three were recorded at 128 Hz and are dropped, leaving 106. I use the three imagery runs per task, about 45 trials each.

Preprocessing (`pipeline/extract.py`): Zero-phase 4th-order Butterworth band-pass into mu (8-13 Hz) and beta (13-30 Hz). For each trial, the 64x64 covariance of the 0.5-3.0 s window after the cue. Also class-averaged ERD time courses (Hilbert envelope, 0.25 s bins, baseline 1 s before the cue) and Welch spectra.

The trick that makes the whole thing work: the covariance of a subset of electrodes is just a sub-block of the full covariance matrix. Removing an electrode in the browser is an exact operation on precomputed data. No re-recording, no re-filtering. I deliberately skip common-average referencing because it would leak information from removed electrodes into the ones you kept.

Decoder (`pipeline/decoder.py`, `app/js/decoder.js`): Per band: trace-normalized class-mean covariances with 1% diagonal loading, generalized eigendecomposition via Cholesky whitening plus a Jacobi eigensolver, 3 filters from each end of the spectrum, log-variance features. Then LDA with 10% shrinkage toward a scaled identity. The Python and JavaScript versions are written to match step for step. `pipeline/check_js.mjs` confirms they give identical accuracies on the same folds.

Population search (`pipeline/analysis.py`, `analysis_motor.py`): Greedy forward selection maximizing mean 5-fold accuracy over people. To keep the curve honest, montages are chosen on half the people and scored on the other half, then swapped. Random baselines use 20 random montages per size.

Front end: Plain ES modules, no framework. The decoder runs in a Web Worker so the page stays responsive while 64-channel CSP retrains. Scalp maps use biharmonic spline interpolation (the same idea as MATLAB `griddata` v4) on a canvas, with marching-squares contours. Per-subject data is about 750 KB (float16 covariances plus a float32 scale per matrix) and loads only when you pick that person.

## Run it

See [RUN.md](RUN.md). Short version: `python3 -m http.server 5104 -d app`, then open http://localhost:5104/.

## Credits and honesty

- Data: PhysioNet EEGMMIDB, ODC-By license. Goldberger et al. 2000 (PhysioNet); Schalk et al. 2004 (BCI2000).
- Electrode coordinates: MNE-Python `standard_1005` montage. EDF loading and filtering in the pipeline use MNE-Python and SciPy.
- Fonts: Instrument Serif and IBM Plex (SIL OFL), via Fontsource.
- Consumer layouts are approximations placed on a research cap. Muse's TP9/TP10 become T9/T10. These are not the real devices with their dry electrodes.
- I used an AI coding assistant (Claude) while writing the code and text. The analysis design, the checks and the conclusions are described above so they can be verified.
