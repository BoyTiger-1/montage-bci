// Saved projects live in this browser only (IndexedDB). Nothing leaves the device.
const DB = "montage", VER = 1;
let dbP = null;

function open() {
  return (dbP ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error("IndexedDB unavailable (private browsing?)"));
  }));
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && "result" in out ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error("transaction aborted"));
  }));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export async function listProjects() {
  const all = await tx("projects", "readonly", (s) => s.getAll());
  return all.sort((a, b) => b.updated - a.updated);
}
export const getProject = (id) => tx("projects", "readonly", (s) => s.get(id));
export async function saveProject(p) {
  const now = Date.now();
  const rec = { created: now, ...p, id: p.id ?? uid(), updated: now };
  await tx("projects", "readwrite", (s) => s.put(rec));
  return rec;
}
export async function deleteProject(id) {
  await tx("projects", "readwrite", (s) => s.delete(id));
  await tx("blobs", "readwrite", (s) => s.delete(id));
}
export const putBlob = (id, value) => tx("blobs", "readwrite", (s) => s.put(value, id));
export const getBlob = (id) => tx("blobs", "readonly", (s) => s.get(id));
export async function clearAll() {
  await tx("projects", "readwrite", (s) => s.clear());
  await tx("blobs", "readwrite", (s) => s.clear());
}

// Settings (small, synchronous)
const SKEY = "montage.settings";
export const DEFAULT_SETTINGS = { window: [0.5, 3.0], bands: [[8, 13], [13, 30]], kmax: 8, seenIntro: false };
export function getSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SKEY) || "{}") }; } catch { return { ...DEFAULT_SETTINGS }; }
}
export function setSettings(patch) {
  const s = { ...getSettings(), ...patch };
  localStorage.setItem(SKEY, JSON.stringify(s));
  return s;
}

// Typed arrays <-> plain for JSON export
export function taskToJSON(task) {
  return { ...task, labels: [...task.labels], runs: [...task.runs], folds: [...task.folds], cov: b64(new Float32Array(task.cov)), erd: b64(task.erd), psd: b64(task.psd), _enc: "f32b64" };
}
export function taskFromJSON(j) {
  if (j._enc !== "f32b64") return j;
  return { ...j, labels: Uint8Array.from(j.labels), runs: Uint8Array.from(j.runs), folds: Uint8Array.from(j.folds), cov: Float64Array.from(unb64(j.cov)), erd: unb64(j.erd), psd: unb64(j.psd) };
}
function b64(f32) {
  const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const bin = atob(s), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Float32Array(u8.buffer);
}
