"""Turn PhysioNet EEGMMIDB motor-imagery runs into small per-subject artifacts.

For every subject and both imagery tasks we keep:
  * per-trial band covariance matrices (mu 8-13 Hz, beta 13-30 Hz), 64x64 upper triangle
  * class-averaged ERD/ERS time courses for every channel (band power vs. pre-cue baseline)
  * class-averaged log power spectra 4-40 Hz for every channel

Task "lr": runs 4, 8, 12   T1 = imagine left fist,  T2 = imagine right fist
Task "hf": runs 6, 10, 14  T1 = imagine both fists, T2 = imagine both feet

Output: data/sNNN.npz (float32) used by analysis.py and export.py.
"""
import os
import sys
import numpy as np
import mne
from scipy.signal import butter, sosfiltfilt, hilbert, welch

mne.set_log_level("ERROR")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data_raw")
OUT = os.path.join(ROOT, "data", "eegmmidb")
os.makedirs(OUT, exist_ok=True)

TASKS = {"lr": [4, 8, 12], "hf": [6, 10, 14]}
BANDS = [(8.0, 13.0), (13.0, 30.0)]
SF = 160.0
T0, T1 = 0.5, 3.0          # analysis window after cue (s)
ERD_T = np.arange(-1.0, 4.0 + 1e-9, 0.25)  # ERD bin edges (s)
PSD_F = np.arange(4, 41)  # Hz


def load_run(subj, run):
    path = os.path.join(RAW, f"S{subj:03d}", f"S{subj:03d}R{run:02d}.edf")
    raw = mne.io.read_raw_edf(path, preload=True)
    mne.datasets.eegbci.standardize(raw)
    return raw


def process_task(subj, runs):
    covs, labels, runidx = [], [], []
    erd_acc = {c: [] for c in (0, 1)}
    psd_acc = {c: [] for c in (0, 1)}
    ch_names = None
    for ri, run in enumerate(runs):
        raw = load_run(subj, run)
        if abs(raw.info["sfreq"] - SF) > 1e-6:
            raise ValueError(f"sfreq {raw.info['sfreq']}")
        if ch_names is None:
            ch_names = raw.ch_names
        x = raw.get_data() * 1e6  # microvolts, (64, n)
        n = x.shape[1]
        filt = []
        env = []
        for lo, hi in BANDS:
            sos = butter(4, [lo, hi], btype="band", fs=SF, output="sos")
            xf = sosfiltfilt(sos, x, axis=1)
            filt.append(xf)
            env.append(np.abs(hilbert(xf, axis=1)) ** 2)
        sos_bb = butter(4, [2, 45], btype="band", fs=SF, output="sos")
        xbb = sosfiltfilt(sos_bb, x, axis=1)
        for onset, desc in zip(raw.annotations.onset, raw.annotations.description):
            if desc not in ("T1", "T2"):
                continue
            c = 0 if desc == "T1" else 1
            s0 = int(round((onset + T0) * SF))
            s1 = s0 + int(round((T1 - T0) * SF))
            b0 = int(round((onset + ERD_T[0]) * SF))
            b1 = int(round((onset + ERD_T[-1]) * SF))
            if b0 < 0 or b1 > n or s1 > n:
                continue
            covs.append(np.stack([np.cov(f[:, s0:s1]) for f in filt]))
            labels.append(c)
            runidx.append(ri)
            # ERD: mean band power in 0.25 s bins, relative to [-1, 0) baseline
            erd = []
            for e in env:
                seg = e[:, b0:b1]
                nb = len(ERD_T) - 1
                binned = seg[:, : nb * 40].reshape(64, nb, 40).mean(axis=2)
                erd.append(binned)
            erd_acc[c].append(np.stack(erd))  # (bands, 64, nb)
            f, p = welch(xbb[:, s0:s1], fs=SF, nperseg=160, noverlap=80, axis=1)
            psd_acc[c].append(p[:, np.isin(f, PSD_F)])
    erd_out, psd_out = [], []
    for c in (0, 1):
        e = np.mean(erd_acc[c], axis=0)  # (bands, 64, nb)
        base = e[:, :, :4].mean(axis=2, keepdims=True)  # [-1, 0) s
        erd_out.append(100.0 * (e - base) / base)
        psd_out.append(10 * np.log10(np.mean(psd_acc[c], axis=0)))
    return dict(
        covs=np.array(covs, dtype=np.float32),
        labels=np.array(labels, dtype=np.int8),
        runs=np.array(runidx, dtype=np.int8),
        erd=np.array(erd_out, dtype=np.float32),  # (class, band, ch, bins)
        psd=np.array(psd_out, dtype=np.float32),  # (class, ch, freqs)
        ch_names=np.array(ch_names),
    )


def main(subjects):
    bad = []
    for s in subjects:
        out = os.path.join(OUT, f"s{s:03d}.npz")
        if os.path.exists(out):
            continue
        try:
            d = {}
            for t, runs in TASKS.items():
                r = process_task(s, runs)
                for k, v in r.items():
                    d[f"{t}_{k}"] = v
            np.savez_compressed(out, **d)
            print(s, d["lr_covs"].shape, d["hf_covs"].shape, flush=True)
        except Exception as e:  # noqa
            bad.append((s, str(e)))
            print("skip", s, e, flush=True)
    print("skipped:", bad)


if __name__ == "__main__":
    a = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    b = int(sys.argv[2]) if len(sys.argv) > 2 else 109
    main(range(a, b + 1))
