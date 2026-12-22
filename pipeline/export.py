"""Pack per-subject artifacts into small binaries the browser can load lazily.

app/data/<dataset>/subjects/sNNN.bin, per task (lr then hf), with C = number of channels:
  uint8 labels[n], uint8 runs[n], uint8 folds[n], zero pad to 4 bytes
  float32 scale[n*2]                       (mean diagonal of each band covariance)
  float16 covUpper[n*2*C(C+1)/2]           (covariance / scale, upper triangle row-major)
  float16 erd[2 class][2 band][C][20]        (% change vs. -1..0 s baseline)
  float16 psd[2 class][C][37]                (dB, 4..40 Hz)
app/data/<dataset>/manifest.json: channel names, 2D positions, per-subject trial counts.
"""
import glob
import json
import os
import shutil
import sys
import numpy as np
import mne
from decoder import make_folds

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "data")
DATASETS = {
    "eegmmidb": dict(title="PhysioNet EEGMMIDB", tasks={"lr": ["Left hand", "Right hand"], "hf": ["Both fists", "Both feet"]},
                     fs=160, cue="Target on left/right (or top/bottom) of screen", runs=["run 1", "run 2", "run 3"]),
    "bnci2a": dict(title="BCI Competition IV 2a", tasks={"lr": ["Left hand", "Right hand"], "hf": ["Right hand", "Feet"]},
                   fs=250, cue="Arrow at screen centre", runs=["session T", "", "session E"]),
}


def positions(names):
    """Azimuthal equidistant projection of standard_1005 positions (vertex at centre, r=1 on the
    horizontal plane through the nasion/inion ring)."""
    pos = mne.channels.make_standard_montage("standard_1005").get_positions()["ch_pos"]
    lut = {k.lower(): v for k, v in pos.items()}
    P = np.array([lut[n.lower()] for n in names])
    c = np.array([0.0, 0.0, 0.0])
    # fit sphere centre z so the 10-20 ring (Fpz, T7, Oz, T8) sits at r=1
    ring = np.array([lut[n] for n in ("fpz", "t7", "oz", "t8")])
    c[2] = ring[:, 2].mean()
    c[1] = (lut["fpz"][1] + lut["oz"][1]) / 2
    v = P - c
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    th = np.arccos(np.clip(v[:, 2], -1, 1)) / (np.pi / 2)
    ph = np.arctan2(v[:, 1], v[:, 0])
    return np.stack([th * np.cos(ph), th * np.sin(ph)], 1), None


def main(ds):
    out = os.path.join(OUT, ds)
    os.makedirs(os.path.join(out, "subjects"), exist_ok=True)
    manifest = {"dataset": ds, **DATASETS[ds], "subjects": [], "trials": {}}
    names = None
    for p in sorted(glob.glob(os.path.join(ROOT, "data", ds, "s*.npz"))):
        s = int(os.path.basename(p)[1:4])
        d = np.load(p)
        if names is None:
            names = [str(n) for n in d["lr_ch_names"]]
            IU = np.triu_indices(len(names))
        parts = []
        counts = {}
        for t in ("lr", "hf"):
            C = d[t + "_covs"].astype(np.float64)
            y = d[t + "_labels"].astype(np.uint8)
            n = len(y)
            counts[t] = n
            folds = make_folds(y.astype(int), s).astype(np.uint8)
            head = np.concatenate([y, d[t + "_runs"].astype(np.uint8), folds]).tobytes()
            head += b"\0" * ((-len(head)) % 4)
            sc = C.diagonal(axis1=2, axis2=3).mean(-1)  # (n, 2)
            q = (C / sc[..., None, None])[:, :, IU[0], IU[1]]
            parts += [head, sc.astype(np.float32).tobytes(), q.astype(np.float16).tobytes(),
                      d[t + "_erd"].astype(np.float16).tobytes(), d[t + "_psd"].astype(np.float16).tobytes()]
        with open(os.path.join(out, "subjects", f"s{s:03d}.bin"), "wb") as fh:
            fh.write(b"".join(parts))
        manifest["subjects"].append(s)
        manifest["trials"][s] = counts
    xy, _ = positions(names)
    manifest["channels"] = names
    manifest["xy"] = np.round(xy, 5).tolist()
    manifest["erd_t"] = np.arange(-1.0, 4.0, 0.25).round(2).tolist()  # bin starts
    manifest["psd_f"] = list(range(4, 41))
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(manifest, fh)
    summ = os.path.join(ROOT, "data", ds, "summary.json")
    if os.path.exists(summ):
        shutil.copy(summ, os.path.join(out, "summary.json"))
    print(len(manifest["subjects"]), "subjects exported")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "eegmmidb")
