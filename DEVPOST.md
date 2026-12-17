# Devpost submission: Montage

**Project name:** Montage

**Tagline (≤200 chars):** How few EEG electrodes does a brain-computer interface need? Drop electrodes on 106 real people's EEG and watch a motor-imagery decoder retrain in your browser.

**Links:** GitHub repo: _(main session fills in)_ · Live app: _(GitHub Pages URL, main session fills in)_ · Demo video: _(Ronit records; see VIDEO_SCRIPT.md)_

---

## Inspiration

I'd worked on EEG motor-imagery decoding before, always with the full research cap: 64 electrodes, everything available. Then I looked at what people actually build. Stroke-rehab BCIs work in clinical trials, but the systems need a technician and half an hour of gel. Home and hobby BCIs use 4 to 8 electrodes, and the placement is usually decided by whatever the headband covers. I found hackathon projects putting two of their four electrodes on the forehead, which mostly records eye blinks.

Every electrode you can drop makes a headset cheaper and faster to put on. Nobody gives builders a measured answer to "I can afford 8 electrodes, where do they go, and what do I give up?" Research papers on channel selection exist, but they're MATLAB code and tables. I wanted something you could poke at.

## What it does

Montage is a workbench on real EEG from 106 people imagining hand and foot movements (PhysioNet EEGMMIDB).

- Click electrodes on and off a 64-channel cap. Each change retrains a filter-bank CSP + LDA decoder from scratch on that person's trials and reports 5-fold cross-validated accuracy in under a second, plus the threshold for beating chance, every trial's decoder output, and the spatial pattern the decoder learned.
- Compare real layouts: OpenBCI Cyton default, a Muse-style headband, an Emotiv EPOC-style layout, C3/Cz/C4, and the montages that tested best across people.
- Fit electrodes to one person. A greedy search picks sites using only their first two runs and tests on the third, optionally limited to sensorimotor sites.
- Watch the neuroscience: an animated scalp map of the mu rhythm dropping over the motor cortex on the opposite side to the imagined hand, with time courses and spectra at any electrode.
- Population results: accuracy against electrode count for the best, random and consumer montages, scored on held-out people.

What the data says:
1. Placement matters about as much as count. Eight well-placed electrodes reach 63.8% against 64.6% for all 64. Eight random ones reach 58.5%. A Muse-style headband with nothing over the motor cortex gets 53.9%, close to a coin flip.
2. The best montage partly cheats. The search keeps choosing visual-cortex electrodes, because in this dataset the cue appears on the left or right of the screen. Limited to motor sites, 8 electrodes score 61.7%. That gap is what a lab-tuned headset could lose with a real patient.
3. Fitting electrodes per person from about 30 calibration trials overfits. The shared 8-site montage (64.2% on a held-out run) beat both per-person fitting (62.3%) and the full cap (63.3%).

## How we built it

- Pipeline (Python, MNE, SciPy): read 636 EDF recordings, band-pass into mu (8-13 Hz) and beta (13-30 Hz), and store each trial's 64x64 covariance matrix. A covariance over a subset of electrodes is just a sub-block of the full one, so removing an electrode in the browser is exact. I skipped common-average referencing on purpose, since it would leak signal from removed electrodes into the kept ones.
- The decoder is written twice. CSP via Cholesky whitening and a Jacobi eigensolver, log-variance features, shrinkage LDA. Once in NumPy for the population analysis, once in plain JavaScript for the browser. A test script confirms both give identical accuracies on identical folds.
- Population search: greedy forward selection over 106 people, chosen on one half and scored on the other, then swapped, about 30 minutes on one CPU thread. Also random-montage baselines and per-person fitting with a held-out run.
- Front end: vanilla ES modules, no framework. The decoder runs in a Web Worker. Scalp maps use biharmonic spline interpolation on a canvas with marching-squares contour lines. Per-person data is about 750 KB (float16 covariances with float32 scales) and loads on demand. The whole site is static.

## Challenges we ran into

- Making the browser match Python exactly. Eigenvector order and sign, trace normalization and float16 storage can all shift results slightly. Storing a per-matrix scale in float32 next to float16 values fixed a real accuracy loss I'd first missed. In an early version I normalized each trial and wiped out the power information the features depend on.
- Not fooling myself. The first population curve was chosen and scored on the same people. Splitting people in half for selection and scoring dropped the numbers a bit but made them honest. Then the search started picking occipital electrodes, and it took a while to work out why: the cue position on screen. I kept that in as a finding instead of hiding it.
- Speed. Retraining 64-channel CSP five times per click in JavaScript took about a second. Moving it into a Web Worker and dropping superseded requests kept the page usable.

## Accomplishments that we're proud of

- A decoder that really retrains in the browser on real data from 106 people, verified against a Python reference.
- Population claims scored on people the search never saw.
- Finding the visual-cue confound in a dataset hundreds of papers use, and making it visible in the UI rather than a footnote.

## What we learned

- Motor imagery shows up clearly in the data: for good subjects you can watch the mu rhythm drop over C3 for the right hand and C4 for the left.
- A decoder optimizes whatever separates the classes, not what you meant it to learn. Inspecting spatial patterns is how you catch that.
- With small calibration sets, fewer parameters (fewer channels) can beat more information. Picking electrodes per person sounds smart and overfits.

## What's next

- Run the same analysis on more motor-imagery datasets (BCI Competition IV 2a, Cho 2017, Lee 2019 via MOABB) to see which montages transfer across labs and hardware.
- A cost-aware mode: weight each electrode by setup difficulty (hair vs no hair, dry vs gel) and search for the best montage under a setup-time budget.
- Let people load their own OpenBCI recordings and get a recommended montage for their next session.

## Built with

javascript, web-workers, canvas, svg, python, numpy, scipy, mne-python, physionet, eeg, brain-computer-interface, machine-learning, common-spatial-patterns, linear-discriminant-analysis, github-pages

## Hackathon questions

- **Connection between neuroscience and AI:** the decoder (CSP spatial filters + LDA, greedy feature selection) learns from the physiology of motor imagery, event-related desynchronization of the mu and beta rhythms over sensorimotor cortex. The app shows both side by side: the brain signal and what the model learned from it.
- **Third-party resources:** PhysioNet EEGMMIDB (ODC-By), MNE-Python electrode positions and EDF reader, SciPy filters, Fontsource fonts (OFL). No pretrained models or paid APIs.
- **AI tools:** I used an AI coding assistant (Claude) to help write code and documentation. The analysis is fully described and reproducible from the pipeline scripts.
- **New or previous project:** new, built during the hackathon.
