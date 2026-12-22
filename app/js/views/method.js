// Method, verification, limits, credits.
export const title = "Method";

export function mount(root) {
  root.innerHTML = `
  <section class="page-head"><p class="kicker">Method</p><h1>How Montage gets its numbers, and what they don't show</h1></section>
  <section class="method">
    <div class="method-cols">
      <div>
        <h3>Datasets</h3>
        <p><b>PhysioNet EEG Motor Movement/Imagery (EEGMMIDB)</b>, Schalk et al. 2004; Goldberger et al. 2000. 109 volunteers, 64 electrodes, 160 Hz, BCI2000. Three recorded at 128 Hz are dropped, leaving 106. Three imagery runs per task (about 45 cued trials): left vs right fist, and both fists vs both feet. The target appears on the left/right (or top/bottom) of the screen.</p>
        <p><b>BCI Competition IV 2a</b> (BNCI 2014-001), Tangermann et al. 2012. 9 people, 22 electrodes, 250 Hz, two sessions on different days, 72 trials per class per session. The cue is an arrow at the centre of the screen. Tasks here: left vs right hand, and right hand vs feet. The held-out split is the official one: train on session T, test on session E. This dataset is an offline cross-dataset check. Its per-person files are not redistributed with Montage, so the app shows only its aggregate results; in-browser decoding covers EEGMMIDB&rsquo;s 106 people and your own recordings.</p>
        <h3>Preprocessing</h3>
        <p>Zero-phase 4th-order Butterworth band-pass into mu 8&ndash;13 Hz and beta 13&ndash;30 Hz (SciPy <code>sosfiltfilt</code>, reimplemented exactly in JavaScript). Each trial is the 0.5&ndash;3.0 s window after the cue; we keep its covariance per band. A covariance over some electrodes is a sub-block of the full matrix, so removing an electrode in the browser is exact. No common-average reference: it would leak signal from removed electrodes into the ones you kept.</p>
        <h3>Decoder</h3>
        <p>Per band: trace-normalised class means with 1% diagonal loading, generalized eigendecomposition (Cholesky whitening + Jacobi), 3 filters from each end, log-variance features. Then LDA with 10% shrinkage. 5-fold stratified cross-validation with fixed folds.</p>
        <h3>Search and scoring</h3>
        <p>Greedy forward selection maximising mean CV accuracy. Population curves: chosen on half the people, scored on the other half, then swapped. Personal fitting and own-recording recommendations: chosen only on the training part (earlier runs) and scored once on the held-out run. The recommendation is the smallest set whose training-only accuracy is within 2 points of the full montage; held-out accuracy is reported but never used to choose.</p>
      </div>
      <div>
        <h3>Verification</h3>
        <ul>
          <li><code>pipeline/check_js.mjs</code>: the JavaScript decoder reproduces the Python decoder's cross-validated accuracies exactly on the same folds.</li>
          <li><code>pipeline/check_upload.mjs</code> + <code>check_upload.py</code>: raw EDF files read and preprocessed in JavaScript give covariances within 5&times;10<sup>&minus;8</sup> (relative) of the Python pipeline and identical accuracies.</li>
          <li>Butterworth design and zero-phase filtering match SciPy to about 10<sup>&minus;14</sup>.</li>
        </ul>
        <h3>Limits</h3>
        <ul>
          <li>Offline, cued imagery from mostly untrained volunteers. Online use with feedback usually improves over sessions.</li>
          <li>Consumer layouts are approximations on a research cap (Muse's TP9/TP10 become T9/T10). Real dry electrodes are noisier.</li>
          <li>No artifact rejection. Frontal sites are dominated by eye activity, occipital sites by visual attention in cued tasks.</li>
          <li>Own-recording reports with fewer than ~40 trials per class have wide uncertainty; the report shows the chance threshold for your trial count.</li>
          <li>BCI IV 2a has 9 people, so its population curve is noisier than EEGMMIDB's.</li>
        </ul>
        <h3>Privacy</h3>
        <p>Everything runs in your browser. Uploaded recordings are parsed in a Web Worker and never sent anywhere; projects are stored in this browser's IndexedDB until you delete them.</p>
        <h3>Credits</h3>
        <p>Data: PhysioNet EEGMMIDB (ODC-By); BNCI Horizon 2020 / BCI Competition IV 2a. Electrode coordinates: MNE-Python standard_1005. Fonts: Geist and IBM Plex Mono (SIL OFL), self-hosted. Code written with help from an AI coding assistant (Claude); every analysis choice is described above and checked by the scripts listed.</p>
      </div>
    </div>
  </section>`;
}
