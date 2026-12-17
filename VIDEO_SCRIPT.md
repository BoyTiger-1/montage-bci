# Demo video script (target 2:30, video optional but encouraged)

Setup: run `python3 -m http.server 5104 -d app`, open http://localhost:5104/ in a clean browser window at 1440x900, zoom 100%. Default person is S072 (a strong decoder), task left vs right hand. Do one rehearsal run first so every subject file is cached.

| Time | Screen | Say |
|---|---|---|
| 0:00-0:12 | Hero. Slowly scroll down a little. | "Brain-computer interfaces for stroke rehab read a rhythm over your motor cortex. Clinical ones use up to 64 electrodes. Every electrode you drop makes it cheaper and faster to put on. So how few do you actually need, and where do they go?" |
| 0:12-0:30 | Click **Workbench** in the nav. Point at the 91%. | "This is real EEG from a volunteer imagining moving their left or right hand. With all 64 electrodes, a decoder retrained right here in the browser gets 91% on trials it didn't train on." |
| 0:30-0:55 | Click **Muse-style**, then **Fp1, Fp2, C3, C4**, then **C3, Cz, C4**. Pause on each number. | "A forehead-and-ear headband: 73%. A common hobby setup with two forehead electrodes: 78%. Three electrodes right over the motor strip: 93%, a bit better than all sixty-four for this person." |
| 0:55-1:10 | Click a few electrodes by hand (add C1, remove Cz). Point at the trial dots. | "Every click retrains the whole decoder, common spatial patterns plus LDA, in under a second. Each dot is one trial; hollow ones are the mistakes." |
| 1:10-1:30 | Scroll to **The signal**. Press play. | "This is why it works. When this person imagines their right hand, the mu rhythm over the left motor cortex drops. Left hand, the right side. That blue patch is what the decoder is looking for." |
| 1:30-1:55 | Scroll to **106 people**. Hover the Cyton and Muse diamonds. | "Across 106 people: eight well-placed electrodes come within a point of the full cap. Eight random ones lose six points. And the placement was chosen on half the people and tested on the other half." |
| 1:55-2:15 | Scroll to **Finding 2**. Then back to workbench, tick **Only sensorimotor sites**, run fitting. | "One catch. The best montage keeps picking visual cortex, because the cue appears on the left or right of the screen. The AI found a shortcut. Restricting it to motor sites gives you the honest number, and the fitting tool shows which electrodes this person needs." |
| 2:15-2:30 | Back to hero. | "Montage: real data, a real decoder, all in the browser. If you're building a cheap BCI, start here before you buy electrodes." |
