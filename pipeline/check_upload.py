"""Compare check_upload.mjs output (JS preprocessing of raw EDF) with extract.py artifacts."""
import json, os, sys
import numpy as np
from decoder import cv_accuracy, make_folds

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s = int(sys.argv[1]) if len(sys.argv) > 1 else 7
D = os.environ.get("PARITY_DIR", "/tmp")
d = np.load(os.path.join(ROOT, "data", "eegmmidb", f"s{s:03d}.npz"))
for t in ("lr", "hf"):
    meta = json.load(open(f"{D}/parity_{t}.json"))
    js = np.fromfile(f"{D}/parity_{t}_cov.bin", dtype=np.float64).reshape(meta["n"], 2, 64, 64)
    py = d[f"{t}_covs"].astype(np.float64)
    y = d[f"{t}_labels"].astype(int)
    assert list(y) == meta["labels"], "label order differs"
    rel = np.abs(js - py).max() / np.abs(py).max()
    f = make_folds(y, s)
    print(t, "max rel cov diff %.2e" % rel, "acc py %.4f js %.4f" % (cv_accuracy(py, y, f), cv_accuracy(js, y, f)),
          "C3,Cz,C4 py %.4f js %.4f" % (cv_accuracy(py, y, f, [8, 10, 12]), cv_accuracy(js, y, f, [8, 10, 12])))
