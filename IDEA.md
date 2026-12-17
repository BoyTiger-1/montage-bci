# IDEA.md: NeuroAI Hackathon (deadline Dec 27, 2026)

Judging: creativity, relevance to neuroscience + AI, scientific/technical understanding, potential impact, presentation.
Constraints: static web app, small local compute, open data only.

## Candidates

| # | Idea | Data | Impact | Novelty | Buildable | Verdict |
|---|------|------|--------|---------|-----------|---------|
| 1 | **Montage**: how few electrodes does a motor-imagery BCI need, and where should they go? Retrain a real decoder in the browser as you add or remove electrodes on 106 real people's EEG; population-optimal and personal montages; consumer headset layouts scored head-to-head. | PhysioNet EEGMMIDB (109 subjects, 64 ch) | High: electrode count drives the cost and setup time of rehab BCIs | No interactive tool found (see below) | Yes: precomputed covariances, CSP+LDA in JS | **Picked** |
| 2 | Seizure early warning from scalp EEG (CHB-MIT) | CHB-MIT | High, but crowded | Very common hackathon/Kaggle topic | Yes | Rejected: trope |
| 3 | Single-channel sleep staging in the browser | Sleep-EDF | Medium | Many existing apps and repos | Yes | Rejected: exists |
| 4 | Mouse V1 vs. CNN representational similarity explorer | Allen Brain Observatory | Low (research curiosity) | Medium | Data is heavy (NWB, GBs) | Rejected: low impact |
| 5 | Head-direction ring-attractor sandbox (spiking net) | Simulation only | Low (educational) | Low | Yes | Rejected: no real data |
| 6 | EEG "focus/stress" meter | Muse datasets | Low, pseudo-science risk | Trope | Yes | Rejected: trope |

## Why Montage

**The problem.** Motor-imagery BCIs (imagine moving a hand, a decoder reads the mu/beta rhythm change over motor cortex) are used in stroke rehabilitation with randomized-trial evidence (e.g. Biasiucci et al., Nat. Commun. 2018; Ang et al. 2015), and for communication and control in ALS and spinal cord injury. Clinical systems use 16-64 gel electrodes, take 20-45 minutes to set up and need a technician. Every electrode you remove makes a headset cheaper, faster to put on, and more likely to be used at home. But nobody hands builders a straight answer to "if I can only afford 4 or 8 electrodes, where do they go, and what do I lose?" Hobby and student BCI projects routinely put electrodes on Fp1/Fp2 (forehead, where the signal is mostly eye blinks) because that is where a cheap headband sits.

**What's new.** Channel selection is studied in papers (review: Alotaiby et al.; PMC9774545) and in MATLAB/Python research code (e.g. github.com/anthonyesp/channel_selection, GUIDER in MATLAB). The web searches below found no interactive tool that (a) lets anyone add/remove electrodes and see a real decoder retrain on real people instantly, (b) scores consumer layouts head-to-head on the same 106 people, and (c) runs a personal "electrode fitting" search for an individual. The closest Devpost entries (NeuroMotion, Nexus, AXL, LeBrain) build one BCI on one fixed layout. None measure the layout itself.

**Who benefits.**
- Builders of low-cost BCIs: the OpenBCI community, university BCI clubs, NeurotechX hackathon teams (thousands of people), who pick layouts by guesswork today.
- Rehab researchers and clinicians in low-resource settings deciding how many channels a home-use stroke rehab system needs. Stroke affects about 12 million people a year worldwide (World Stroke Organization); most survivors never get access to a BCI.
- Students learning what a BCI decoder actually reads: the ERD animation and CSP spatial patterns show the motor-cortex physiology directly.

**Why judges haven't seen it.** Most neuro hackathon entries either claim to decode emotions from a headband or train a black-box classifier. This one asks a measurable engineering question, answers it with held-out data from 106 people, and puts the neuroscience (contralateral mu desynchronization) and the AI (CSP spatial filters + LDA, greedy feature selection) on screen at the same time.

## Existence-check searches (Dec 16, 2026)
- "interactive tool choose EEG electrode positions low-cost motor imagery BCI channel selection web app": papers, GUIDER (MATLAB), firmware selection paper, a TMS-based placement paper. No web tool.
- "github motor imagery channel selection PhysioNet eegmmidb browser javascript CSP": anthonyesp/channel_selection (Python, single best channel), papers. No browser implementation.
- "devpost EEG motor imagery channel selection electrode browser hackathon": NeuroMotion (fixed Fp1/Fp2/C3/C4), BrewWave, AXL, LeBrain, Nexus. None evaluate layouts.
- The hackathon's own gallery returned 403 to automated fetch. The main session should eyeball it before submitting.
