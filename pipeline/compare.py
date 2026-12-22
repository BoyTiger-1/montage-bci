"""Cross-dataset transfer: does a montage chosen on one lab's data hold up on another's?
Writes app/data/compare.json."""
import json, os
import numpy as np
import analysis

ROOT = analysis.ROOT
OUT = {}


def load(ds):
    analysis.DS = ds
    return analysis.load()


subs = {ds: load(ds) for ds in ("eegmmidb", "bnci2a")}
summ = {ds: json.load(open(os.path.join(ROOT, "data", ds, "summary.json"))) for ds in subs}
names = {ds: subs[ds][0]["names"] for ds in subs}
shared = [n for n in names["eegmmidb"] if n in names["bnci2a"]]
OUT["shared_channels"] = shared
for task in ("lr", "hf"):
    T = {}
    for src, dst in (("eegmmidb", "bnci2a"), ("bnci2a", "eegmmidb")):
        for kind in ("greedy_order", "motor_order"):
            order = [n for n in summ[src]["tasks"][task][kind] if n in names[dst]]
            curve = []
            for k in range(1, min(12, len(order)) + 1):
                ix = [names[dst].index(n) for n in order[:k]]
                curve.append(analysis.mean_acc(subs[dst], task, ix))
            T[f"{src}_{kind}_on_{dst}"] = dict(order=order[:12], curve=curve)
            print(task, src, kind, "->", dst, np.round(curve, 3).tolist(), flush=True)
    ix = [names["eegmmidb"].index(n) for n in shared]
    T["eegmmidb_on_shared22"] = analysis.mean_acc(subs["eegmmidb"], task, ix)
    print(task, "eegmmidb on 2a's 22 sites", round(T["eegmmidb_on_shared22"], 3))
    OUT[task] = T
json.dump(OUT, open(os.path.join(ROOT, "app", "data", "compare.json"), "w"))
