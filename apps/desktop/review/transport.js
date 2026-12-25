// --- R29 browser transport ------------------------------------------------------
// Injected by generate-bridge.mjs in place of the stdio readline loop.
const OPEN_COMMANDS = new Set(['workspace_access_status', 'read_local_session', 'setup_local_access', 'unlock_workspace', 'lock_workspace']);

function reviewError(error) {
  return { code: error?.code ?? 'workspace_error', message: String(error?.message ?? error) };
}

async function invokeReview(command, args = {}) {
  loadState();
  // Snapshot BEFORE the call so a read-only command is recognised as one and
  // does not rewrite durable state, exactly as the native stand-in does.
  const before = JSON.stringify({ ...state, prepared: undefined });
  try {
    if (!OPEN_COMMANDS.has(command)) requireUnlocked();
    const handler = handlers[command];
    if (!handler) throw fail('invalid_invoice');
    const value = await handler(args ?? {});
    if (JSON.stringify({ ...state, prepared: undefined }) !== before) saveState();
    return value;
  } catch (error) {
    // A refused command changes nothing, exactly as a rolled-back transaction.
    loadState();
    throw reviewError(error);
  }
}

globalThis.__SORNIO_REVIEW__ = { invoke: invokeReview, loadState, saveState, REVIEW_STORAGE_KEY };
