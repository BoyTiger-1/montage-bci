"""Population-level electrode-budget analysis on EEGMMIDB motor imagery.

Answers: for a k-electrode headset, where should the electrodes go, how much
accuracy do you lose vs. 64 channels, and how do consumer layouts compare?
All accuracies are 5-fold CV within subject, averaged over subjects.
Montages are chosen on one half of the subjects and scored on the other half
(and vice versa), so the population curve is not tuned on the people it is scored on.
"""
import glob
import json
import os
import sys
import time
import numpy as np
from decoder import cv_accuracy, make_folds, fit_predict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DS = os.environ.get("DS", "eegmmidb")
KMAX = 12
N_RAND = 20

LAYOUTS = [
    ("c3c4", "C3 + C4", ["C3", "C4"]),
    ("c3czc4", "C3, Cz, C4", ["C3", "Cz", "C4"]),
    ("frontal4", "Fp1, Fp2, C3, C4 (common hobby 4-ch)", ["Fp1", "Fp2", "C3", "C4"]),
    ("muse", "Muse-style (AF7, AF8, T9, T10)", ["AF7", "AF8", "T9", "T10"]),
    ("cyton8", "OpenBCI Cyton default 8", ["Fp1", "Fp2", "C3", "C4", "P7", "P8", "O1", "O2"]),
    ("epoc14", "Emotiv EPOC-style 14",
     ["AF3", "F7", "F3", "FC5", "T7", "P7", "O1", "O2", "P8", "T8", "FC6", "F4", "F8", "AF4"]),
]


def quantize(C):
    sc = C.diagonal(axis1=-2, axis2=-1).mean(-1)[..., None, None]
    return np.float16(C / sc).astype(np.float64) * sc


def load():
    subs = []
    for p in sorted(glob.glob(os.path.join(ROOT, "data", DS, "s*.npz"))):
        s = int(os.path.basename(p)[1:4])
        d = np.load(p)
        rec = {"id": s, "names": list(d["lr_ch_names"])}
        for t in ("lr", "hf"):
            y = d[t + "_labels"].astype(int)
            rec[t] = dict(C=quantize(d[t + "_covs"].astype(np.float64)), y=y,
                          runs=d[t + "_runs"].astype(int), folds=make_folds(y, s))
        subs.append(rec)
    return subs


def mean_acc(subs, task, chans):
    return float(np.mean([cv_accuracy(s[task]["C"], s[task]["y"], s[task]["folds"], chans) for s in subs]))


def greedy(subs, task, kmax=KMAX, start=()):
    chosen, curve = list(start), []
    while len(chosen) < kmax:
        best, best_a = None, -1
        for c in range(len(subs[0]["names"])):
            if c in chosen:
                continue
            a = mean_acc(subs, task, chosen + [c])
            if a > best_a:
                best, best_a = c, a
        chosen.append(best)
        curve.append(best_a)
        print(f"  {task} k={len(chosen)} +{subs[0]['names'][best]} {best_a:.3f}", flush=True)
    return chosen, curve


def run_split_acc(s, task, chans):
    """train on runs 0,1 -> test on run 2"""
    d = s[task]
    ix = np.asarray(chans)
    C = d["C"][:, :, ix][:, :, :, ix]
    tr, te = d["runs"] < 2, d["runs"] == 2
    return float(np.mean((fit_predict(C, d["y"], tr, te) > 0) == (d["y"][te] == 1)))


def personal_greedy(s, task, kmax=8):
    """Select electrodes with CV inside runs 0-1 only, then test on run 2."""
    d = s[task]
    m = d["runs"] < 2
    C, y = d["C"][m], d["y"][m]
    f = make_folds(y, s["id"] + 1000)
    chosen = []
    while len(chosen) < kmax:
        scores = [(cv_accuracy(C, y, f, chosen + [c]), c) for c in range(C.shape[2]) if c not in chosen]
        chosen.append(max(scores)[1])
    return chosen


def main():
    t0 = time.time()
    subs = load()
    names = subs[0]["names"]
    for s in subs:
        assert s["names"] == names
    print(len(subs), "subjects", flush=True)
    rng = np.random.RandomState(0)
    out = {"channels": names, "subjects": [s["id"] for s in subs], "tasks": {}}
    for task in ("lr", "hf"):
        T = {}
        full = [cv_accuracy(s[task]["C"], s[task]["y"], s[task]["folds"]) for s in subs]
        T["full64_per_subject"] = full
        T["full64"] = float(np.mean(full))
        T["layouts"] = []
        for key, label, chs in LAYOUTS:
            if not all(c in names for c in chs):
                continue
            ix = [names.index(c) for c in chs]
            per = [cv_accuracy(s[task]["C"], s[task]["y"], s[task]["folds"], ix) for s in subs]
            T["layouts"].append(dict(key=key, label=label, channels=chs, mean=float(np.mean(per)), per_subject=per))
            print(task, label, round(np.mean(per), 3), flush=True)
        # random montages
        rand = []
        for k in range(1, KMAX + 1):
            vals = []
            for _ in range(N_RAND):
                ix = list(rng.choice(len(names), k, replace=False))
                vals.append(mean_acc(subs, task, ix))
            rand.append(dict(k=k, mean=float(np.mean(vals)), p10=float(np.percentile(vals, 10)),
                             p90=float(np.percentile(vals, 90))))
        T["random"] = rand
        print(task, "random done", time.time() - t0, flush=True)
        # held-out population curve: select on half A, score on half B and vice versa
        A, B = subs[0::2], subs[1::2]
        kmax = min(KMAX, len(names))
        held = np.zeros(KMAX)
        splits = []
        for sel, ev in ((A, B), (B, A)):
            order, _ = greedy(sel, task)
            sc = [mean_acc(ev, task, order[:k]) for k in range(1, KMAX + 1)]
            held += np.array(sc) * len(ev) / len(subs)
            splits.append([names[i] for i in order])
        T["heldout_curve"] = held.tolist()
        T["split_orders"] = splits
        # final recommended montage from everyone (what the app shows)
        order, curve = greedy(subs, task)
        T["greedy_order"] = [names[i] for i in order]
        T["greedy_curve_insample"] = curve
        print(task, "greedy done", time.time() - t0, flush=True)
        # personal vs population, 8 electrodes, train runs 1-2 test run 3
        pop8 = order[:8]
        pers, popv, fullv, counts = [], [], [], np.zeros(len(names))
        for s in subs:
            p = personal_greedy(s, task)
            counts[p] += 1
            pers.append(run_split_acc(s, task, p))
            popv.append(run_split_acc(s, task, pop8))
            fullv.append(run_split_acc(s, task, list(range(len(names)))))
        T["personal8"] = dict(personal=pers, population=popv, full64=fullv,
                              personal_mean=float(np.mean(pers)), population_mean=float(np.mean(popv)),
                              full64_mean=float(np.mean(fullv)), pick_counts=counts.tolist())
        print(task, "personal", np.mean(pers), np.mean(popv), np.mean(fullv), time.time() - t0, flush=True)
        out["tasks"][task] = T
        with open(os.path.join(ROOT, "data", DS, "summary.json"), "w") as fh:
            json.dump(out, fh)
    print("done", time.time() - t0)


if __name__ == "__main__":
    main()
