# Devpost submission: Montage

**Project name:** Montage

**Tagline (≤200 chars):** How few EEG electrodes does a brain-computer interface need? Unplug them from a real brain, analyze your own recording, and wire a headset that still works.

**Links:** GitHub repo: https://github.com/BoyTiger-1/montage-bci · Live app: https://boytiger-1.github.io/montage-bci/ · Demo video: optional, to be added

---

## Inspiration

Most motor-imagery research uses a 64-electrode research cap. Most people who want to try a brain-computer interface can afford 4 to 16 electrodes, and the placement is usually whatever a headband happens to cover. Stroke-rehab BCIs work in clinical trials, but the systems need a technician and half an hour of gel. Every electrode a headset can drop makes it cheaper and faster to put on.

So the question a student, a hobbyist or a small rehab lab actually has is: "I can afford 8 electrodes. Where do they go, and what do I give up?" Papers on channel selection exist, but they come as MATLAB code and tables. Montage answers that question with real recordings, in a browser, and lets you check the answer on your own data.

## What it does

Montage is a browser app built on real EEG from 106 people in PhysioNet EEGMMIDB (64 channels), or on your own recording. A second public dataset, BCI Competition IV 2a (9 people, 22 channels), is an offline cross-dataset check: its aggregate results appear in the app, its per-person data does not.

- **Read a brain (start here if you're new).** Ten real single trials from one volunteer. You see the scalp map of mu-rhythm power and guess which hand they imagined, then the decoder's answer is revealed. The volunteers were chosen because their pattern is unusually clear. On the default one, the decoder gets 9 of 10 and 91% over all 45 trials. It teaches what the mu rhythm is and why decoders learn a pattern per person, in about two minutes.
- **The front page is the experiment.** One volunteer's scalp map, recorded while they imagined squeezing their left or right fist. A decoder in the page reads it at 98%. Click electrodes to unplug them and it retrains each time. A 4-sensor headband drops it to 51%, which is guessing. Unplugging the whole motor strip leaves it at 98%, and the page explains why: in this dataset the target appears on the left or right of a screen, so electrodes over the visual cortex can pick up where the person looks.
- **Analyze your own recording.** Drop EDF, EDF+, BDF/BDF+ (BioSemi) or OpenBCI GUI/CSV files. Montage maps channel names to 10-05 sites, finds the cue events (EDF+ annotations, a BioSemi Status channel, or a marker column), filters and cuts trials, then searches for the smallest electrode set that keeps the accuracy. Selection uses only the training part of the session. The held-out part and three population orders from the atlas serve as checks. You get a report you can print or export as JSON or CSV. Files never leave the browser, and there is a one-click sample recording.
- **Design a headset.** Pick an OpenBCI Ganglion, Cyton or Cyton + Daisy, place its electrodes, and see how that exact montage scores live on EEGMMIDB people. A BCI IV 2a number is shown only when that exact set of sites was scored offline. Placement checks flag sites under hair and off the sensorimotor strip. Two things you can take away:
  - **How many electrodes to buy.** A planner draws held-out accuracy against electrode count with the Ganglion (4), Cyton (8) and Cyton + Daisy (16) marked, and states the trade in one sentence. For left vs right hand: going from 4 to 8 well-placed electrodes adds 3.0 points, 8 to 12 adds 2.0, and all 64 is only 0.8 above the best 8.
  - **A placement guide measured to one head.** Enter two tape-measure readings (nasion to inion, ear to ear) and every electrode gets a position in centimetres from Cz, on screen and on the printed sheet.

  Exports: the printable placement sheet, an OpenBCI channel map, a ready-to-run BrainFlow + MNE script, a layout JSON and an SVG cap diagram.
- **Atlas workbench.** Any of the 106 EEGMMIDB people: toggle electrodes, compare consumer and research layouts, run a per-person electrode search, and watch the mu rhythm drop over the motor cortex opposite the imagined hand.
- **Projects and sharing.** Analyses and headset designs are saved in IndexedDB, each shown with a small scalp of its electrodes. They can be exported and imported as files, and every view has a share link.
- **Plain words.** Terms like mu rhythm, montage, CSP, cross-validation and chance threshold are underlined the first time they appear; hover or tab to them for a one-sentence definition. The Method page follows one real trial from the scalp to the decoder's answer.

What the data says:
1. Placement matters about as much as count. On EEGMMIDB, eight well-placed electrodes reach 63.8% on people the search never saw, against 64.6% for all 64. Eight random ones reach 58.5%. A Muse-style headband with nothing over the motor cortex gets 53.9%.
2. The best montage partly cheats. On EEGMMIDB the search keeps choosing visual-cortex electrodes, because of the on-screen cue. Limited to sensorimotor sites, 8 electrodes score 61.7%. In BCI IV 2a, where the cue is a centred arrow, the best order is all sensorimotor.
3. Fitting electrodes to one person from a short calibration overfits, in both labs. On held-out data a shared 8-site montage beats per-person fitting: 64.2% vs 62.3% on EEGMMIDB, and 77.8% vs 75.8% on BCI IV 2a (trained on day 1, tested on day 2).
4. A sensorimotor montage found on one lab's data works on the other's. The EEGMMIDB motor-only order applied unchanged to BCI IV 2a reaches 77.8% with 6 electrodes, against 77.3% for 2a's own held-out best 6 and 80.7% for all 22.

## How we built it

- **Pipeline (Python, MNE, SciPy).** Read 636 EEGMMIDB EDF files and the BCI IV 2a .mat files from BNCI Horizon 2020. Band-pass into mu (8-13 Hz) and beta (13-30 Hz), and store each trial's covariance matrix. A covariance over a subset of electrodes is a sub-block of the full one, so removing an electrode in the browser is exact. I skipped common-average referencing on purpose, since it would leak signal from removed electrodes into the kept ones.
- **The decoder exists twice.** CSP via Cholesky whitening and a Jacobi eigensolver, log-variance features, shrinkage LDA. Once in NumPy, once in plain JavaScript. `pipeline/check_js.mjs` re-scores every person-task pair in JavaScript (212 for EEGMMIDB, plus 18 for BCI IV 2a from a local copy) and compares them with Python: the largest difference is 0.
- **Uploads use the same maths.** I ported SciPy's Butterworth design and `sosfiltfilt` (odd padding, steady-state initial conditions) to JavaScript. On the sample recording the browser's covariances match the Python pipeline to 3e-8 relative error, and accuracies match exactly. EDF/BDF/TAL parsing and OpenBCI/CSV mapping are written from the format specs.
- **Search and statistics.** Greedy forward selection. Population curves are chosen on half the people and scored on the other half, then swapped. Chance thresholds come from the binomial test for the actual trial count.
- **Front end.** Vanilla ES modules, a hash router with view transitions (off when reduced motion is requested), the decoder in a Web Worker, IndexedDB for projects. Scalp maps use biharmonic spline interpolation on canvas with marching-squares contours. The whole site is static files. The design is clinical black with one accent colour that only means "signal".

## Challenges we ran into

- **Making three implementations agree.** Eigenvector order and sign, trace normalization, float16 storage and filter edge handling all shift results slightly. Storing a float32 scale per matrix fixed a real accuracy loss I had first missed. Matching `sosfiltfilt` meant reproducing SciPy's padding and initial conditions exactly.
- **Not fooling myself.** The first population curve was chosen and scored on the same people. Splitting people in half dropped the numbers a bit but made them honest. When the search started picking occipital electrodes, it took a while to work out why. I kept it as a finding and put it on the front page.
- **Messy real files.** Channel labels like `C3..`, `EEG C3-REF` and `T3`, different marker conventions, mixed sampling rates. The import wizard lets people fix the mapping instead of failing.

## Accomplishments that we're proud of

- A decoder that retrains in the browser on real data from 106 people, checked number for number against a Python reference, with an offline check on a second lab's data.
- You can bring your own EEG and get a recommendation compared against population orders from both datasets, without uploading anything.
- Showing a visual-cue confound in a widely used dataset as something a visitor can discover in the first minute, by unplugging the motor strip.

## What we learned

- Motor imagery shows up clearly: for good subjects you can watch the mu rhythm drop over C3 for the right hand and C4 for the left.
- A decoder optimizes whatever separates the classes, not what you meant it to learn. Looking at spatial patterns is how you catch that.
- With small calibration sets, fewer parameters can beat more information. Picking electrodes per person sounds smart and overfits.

## What's next

- More datasets through MOABB (Cho 2017, Lee 2019) to test transfer across more labs and dry-electrode hardware.
- A setup-cost mode: weight each electrode by how hard it is to place (hair, gel, dry) and search under a setup-time budget.
- Live OpenBCI streaming, so a builder can check a placement while wearing it.

## Built with

javascript, web-workers, indexeddb, canvas, svg, python, numpy, scipy, mne-python, physionet, bci-competition-iv, eeg, openbci, brainflow, brain-computer-interface, machine-learning, common-spatial-patterns, linear-discriminant-analysis, github-pages

## Hackathon questions

- **Connection between neuroscience and AI:** the decoder (CSP spatial filters + LDA, greedy feature selection) learns from the physiology of motor imagery, event-related desynchronization of the mu and beta rhythms over sensorimotor cortex. The app shows the brain signal and what the model learned side by side, including where the model takes a shortcut.
- **Third-party resources:** PhysioNet EEGMMIDB (ODC-By), BCI Competition IV 2a (via BNCI Horizon 2020; used offline, only aggregate results are published), MNE-Python electrode positions and readers in the offline pipeline, SciPy filter design (ported to JavaScript), Geist and IBM Plex Mono fonts (SIL OFL). No pretrained models, no paid APIs, no API keys.
- **AI tools:** I used an AI coding assistant (Claude) to help write code and documentation. The analysis is described in full, and the parity checks in `pipeline/` let anyone verify the numbers.
- **New or previous project:** new, built during the hackathon.
