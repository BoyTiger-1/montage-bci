// Plain-word definitions, shown on hover or keyboard focus the first time a term appears.
const DEFS = {
  "mu rhythm": "An 8-13 Hz brain rhythm over the motor areas. It is strong at rest and drops when you move, or just imagine moving.",
  "beta rhythm": "A 13-30 Hz rhythm over the motor areas that also drops during movement and imagined movement.",
  "motor imagery": "Imagining a movement without making it. It changes motor-area rhythms almost the way real movement does.",
  "montage": "The set of places on the head where electrodes sit, and how they are wired.",
  "10-20 system": "The standard way to name and place EEG electrodes, measured as 10% and 20% steps between landmarks on the skull.",
  "decoder": "The model that turns brain signals into a guess, here: which hand was imagined.",
  "CSP": "Common spatial patterns: a way of weighting electrodes so the two imagined movements differ as much as possible in signal power.",
  "LDA": "Linear discriminant analysis: a simple classifier that draws the best straight boundary between two groups.",
  "cross-validation": "Testing a model only on trials it did not learn from, by rotating which part of the data is held back.",
  "held-out": "Data kept aside and never used to choose or train anything, so the score on it is honest.",
  "chance threshold": "The accuracy you need before a result is unlikely to be luck, given how many trials there are (binomial test, p < .05).",
  "ERD": "Event-related desynchronization: the drop in a rhythm's power after a cue, the signal motor-imagery BCIs read.",
  "electrode budget": "How many electrodes you can afford to wear, in money, setup time or comfort.",
  "reference": "The electrode every other channel is measured against. Earlobes or mastoids are common because they see little brain activity.",
  "EDF": "European Data Format, the most common file format for EEG recordings. BDF is the 24-bit BioSemi version.",
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function term(word, key = word) {
  const d = DEFS[key] || DEFS[key.toLowerCase()];
  if (!d) return esc(word);
  return `<span class="term" tabindex="0" role="note" aria-label="${esc(word)}: ${esc(d)}" data-def="${esc(d)}">${esc(word)}</span>`;
}
