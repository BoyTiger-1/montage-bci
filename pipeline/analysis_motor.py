"""Same held-out greedy search, but candidates restricted to the sensorimotor strip
(FC*, C*, CP* rows), so the montage cannot lean on visual/eye signals from the cue."""
import json, os, re
import numpy as np
from analysis import load, mean_acc, KMAX, ROOT, DS

MOTOR = re.compile(r"^(FC|C|CP)[0-9z]+$")


def greedy_pool(subs, task, pool, kmax=KMAX):
    chosen = []
    while len(chosen) < kmax:
        best = max((mean_acc(subs, task, chosen + [c]), c) for c in pool if c not in chosen)
        chosen.append(best[1])
        print(f"  {task} k={len(chosen)} +{subs[0]['names'][best[1]]} {best[0]:.3f}", flush=True)
    return chosen


def main():
    subs = load()
    names = subs[0]["names"]
    pool = [i for i, n in enumerate(names) if MOTOR.match(n)]
    print(len(pool), "motor sites", flush=True)
    path = os.path.join(ROOT, "data", DS, "summary.json")
    out = json.load(open(path))
    for task in ("lr", "hf"):
        A, B = subs[0::2], subs[1::2]
        held = np.zeros(KMAX)
        for sel, ev in ((A, B), (B, A)):
            order = greedy_pool(sel, task, pool)
            held += np.array([mean_acc(ev, task, order[:k]) for k in range(1, KMAX + 1)]) * len(ev) / len(subs)
        order = greedy_pool(subs, task, pool)
        out["tasks"][task]["motor_heldout_curve"] = held.tolist()
        out["tasks"][task]["motor_order"] = [names[i] for i in order]
        json.dump(out, open(path, "w"))
        print(task, "motor held", held.round(3).tolist(), flush=True)


if __name__ == "__main__":
    main()
