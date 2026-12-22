"""BCI Competition IV 2a (BNCI 2014-001): 9 subjects, 22 EEG channels, 250 Hz, two sessions
(T = training, E = evaluation), 4 imagery classes. Same artifacts as extract.py so the browser
and analysis code treat both datasets identically.

Task "lr": left hand (1) vs right hand (2)
Task "hf": right hand (2) vs feet (3)
runs: session T -> 0, session E -> 2 (so "train runs <2, test run 2" = the official T->E split)
"""
import os
import numpy as np
from scipy.io import loadmat
from scipy.signal import butter, sosfiltfilt, hilbert, welch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data_raw", "bnci2a")
OUT = os.path.join(ROOT, "data", "bnci2a")
os.makedirs(OUT, exist_ok=True)
CH = ["Fz", "FC3", "FC1", "FCz", "FC2", "FC4", "C5", "C3", "C1", "Cz", "C2", "C4", "C6",
      "CP3", "CP1", "CPz", "CP2", "CP4", "P1", "Pz", "P2", "POz"]
SF = 250.0
BANDS = [(8.0, 13.0), (13.0, 30.0)]
T0, T1 = 0.5, 3.0
CUE = 2.0  # cue appears 2 s after trial start
ERD_T = np.arange(-1.0, 4.0 + 1e-9, 0.25)
PSD_F = np.arange(4, 41)
TASKS = {"lr": (1, 2), "hf": (2, 3)}


def runs_of(subj):
    for sess, ridx in (("T", 0), ("E", 2)):
        m = loadmat(os.path.join(RAW, f"A{subj:02d}{sess}.mat"), squeeze_me=True, struct_as_record=False)
        for r in m["data"]:
            if np.size(r.trial) == 0:
                continue
            yield ridx, r.X[:, :22].T.astype(np.float64), np.atleast_1d(r.trial) - 1, np.atleast_1d(r.y)


def main():
    for s in range(1, 10):
        acc = {t: dict(covs=[], labels=[], runs=[], erd={0: [], 1: []}, psd={0: [], 1: []}) for t in TASKS}
        for ridx, x, trial, y in runs_of(s):
            n = x.shape[1]
            filt, env = [], []
            for lo, hi in BANDS:
                sos = butter(4, [lo, hi], btype="band", fs=SF, output="sos")
                xf = sosfiltfilt(sos, x, axis=1)
                filt.append(xf)
                env.append(np.abs(hilbert(xf, axis=1)) ** 2)
            xbb = sosfiltfilt(butter(4, [2, 45], btype="band", fs=SF, output="sos"), x, axis=1)
            for tr, lab in zip(trial, y):
                cue = tr / SF + CUE
                for t, (ca, cb) in TASKS.items():
                    if lab not in (ca, cb):
                        continue
                    c = 0 if lab == ca else 1
                    s0 = int(round((cue + T0) * SF)); s1 = s0 + int(round((T1 - T0) * SF))
                    edges = [int(round((cue + e) * SF)) for e in ERD_T]
                    if edges[0] < 0 or edges[-1] > n or s1 > n:
                        continue
                    A = acc[t]
                    A["covs"].append(np.stack([np.cov(f[:, s0:s1]) for f in filt]))
                    A["labels"].append(c); A["runs"].append(ridx)
                    A["erd"][c].append(np.stack([np.stack([e[:, edges[k]:edges[k + 1]].mean(1) for k in range(len(edges) - 1)], 1) for e in env]))
                    f, p = welch(xbb[:, s0:s1], fs=SF, nperseg=int(SF), noverlap=int(SF) // 2, axis=1)
                    A["psd"][c].append(p[:, np.isin(f, PSD_F)])
        d = {}
        for t, A in acc.items():
            erd_out, psd_out = [], []
            for c in (0, 1):
                e = np.mean(A["erd"][c], axis=0)
                base = e[:, :, :4].mean(axis=2, keepdims=True)
                erd_out.append(100.0 * (e - base) / base)
                psd_out.append(10 * np.log10(np.mean(A["psd"][c], axis=0)))
            d[f"{t}_covs"] = np.array(A["covs"], dtype=np.float32)
            d[f"{t}_labels"] = np.array(A["labels"], dtype=np.int8)
            d[f"{t}_runs"] = np.array(A["runs"], dtype=np.int8)
            d[f"{t}_erd"] = np.array(erd_out, dtype=np.float32)
            d[f"{t}_psd"] = np.array(psd_out, dtype=np.float32)
            d[f"{t}_ch_names"] = np.array(CH)
        np.savez_compressed(os.path.join(OUT, f"s{s:03d}.npz"), **d)
        print(s, d["lr_covs"].shape, d["hf_covs"].shape, flush=True)


if __name__ == "__main__":
    main()
