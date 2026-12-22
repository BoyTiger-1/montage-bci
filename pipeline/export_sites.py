"""All standard_1005 positions, projected the same way as export.positions(), for user uploads."""
import json, os
import numpy as np
import mne
from export import positions, OUT

names = mne.channels.make_standard_montage("standard_1005").ch_names
names = [n for n in names if not n.startswith(("LPA", "RPA", "Nz"))]
xy, _ = positions(names)
os.makedirs(OUT, exist_ok=True)
json.dump({n: [round(float(a), 4), round(float(b), 4)] for n, (a, b) in zip(names, xy)},
          open(os.path.join(OUT, "sites.json"), "w"))
print(len(names), "sites")
