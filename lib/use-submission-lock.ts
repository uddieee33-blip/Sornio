'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Guard one deliberate submission gesture without changing the business command.
 *
 * The ref is synchronous: a second click or Enter key can arrive before React
 * has repainted the disabled button. A successful command deliberately keeps
 * the lock until the next edit or new basket; a failed command releases it so
 * the owner can correct the form and retry. This is UI gesture protection, not
 * a replacement for the store's operation-level idempotency and stock checks.
 */
export function useSubmissionLock() {
  const lockedRef = useRef(false);
  const operationRef = useRef<string | null>(null);
  const [locked, setLocked] = useState(false);

  const getOperationId = useCallback(() => {
    if (!operationRef.current) operationRef.current = `operation-${crypto.randomUUID()}`;
    return operationRef.current;
  }, []);
  const resetOperationId = useCallback(() => {
    operationRef.current = null;
  }, []);

  const acquire = useCallback(() => {
    if (lockedRef.current) return false;
    lockedRef.current = true;
    setLocked(true);
    return true;
  }, []);

  const release = useCallback(() => {
    if (!lockedRef.current) return;
    lockedRef.current = false;
    setLocked(false);
  }, []);

  return { acquire, release, locked, getOperationId, resetOperationId };
}
