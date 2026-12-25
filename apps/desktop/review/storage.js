// --- R29 browser review storage -------------------------------------------------
// Injected by generate-bridge.mjs in place of the Node stand-in's shared JSON
// file. A browser page has no filesystem, so the same durable bookkeeping lives
// in localStorage. It is still synthetic review state: it proves nothing about
// SQLCipher, native permissions or the real store.
//
// Mirrors packages/local-store/src/ui_preferences.rs, as the Node stand-in does.
const UI_LANGUAGE_CODES = [
  'en', 'as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml', 'mni', 'mr', 'ne',
  'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur',
];
const UI_APPEARANCE_CODES = ['system', 'light', 'dark'];
const REVIEW_STORAGE_KEY = '__sornio_review_state_v1__';
const REVIEW_SIDECAR_KEY = name => `__sornio_review_${name}_v1__`;
const REVIEW_BACKUP_DIR = '';
function requireScope(args) {
  const scope = args?.scope;
  if (!scope || scope.businessId !== state.scope.businessId || scope.workspaceId !== state.scope.workspaceId) {
    throw fail('workspace_mismatch');
  }
}
function readSidecar(fileName, allowed) {
  try {
    const raw = globalThis.localStorage?.getItem(REVIEW_SIDECAR_KEY(fileName));
    if (raw === null || raw.length > 64) return undefined;
    const code = raw.replace(/^\u{feff}/, '').trim();
    return allowed.includes(code) ? code : undefined;
  } catch { return undefined; }
}
function writeSidecar(fileName, allowed, value, invalidCode, args) {
  requireScope(args);
  if (typeof value !== 'string' || !allowed.includes(value)) throw fail(invalidCode);
  try { globalThis.localStorage?.setItem(REVIEW_SIDECAR_KEY(fileName), value); }
  catch { throw fail('unavailable'); }
  return null;
}
function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(REVIEW_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    Object.assign(state, saved);
    state.prepared = new Map();
  } catch { /* unreadable review state: start clean rather than crash the page */ }
}
function saveState() {
  // The prepared requests are per-page; only the durable bookkeeping persists.
  const rest = { ...state };
  delete rest.prepared;
  delete rest.principal;
  try { globalThis.localStorage?.setItem(REVIEW_STORAGE_KEY, JSON.stringify(rest)); }
  catch { /* storage blocked or full: the review session continues in memory */ }
}
