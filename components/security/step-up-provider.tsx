'use client';

/**
 * Shared account-password confirmation for server-enforced sensitive changes.
 * The first operation is allowed to ask the server whether confirmation is
 * needed; only `step-up-required` opens this prompt, and the operation is then
 * retried once after confirmation. The signed proof is an HttpOnly cookie.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/lib/i18n';
import { CSRF_COOKIE, CSRF_HEADER } from '@/lib/security/csrf';

type StepUpResponse = { ok: boolean; code?: unknown; error?: string };
type PromptState = { message: string; error: string | null; busy: boolean };
type StepUpContextValue = {
  runWithStepUp: <T extends StepUpResponse>(operation: () => Promise<T>) => Promise<T>;
};

const StepUpContext = createContext<StepUpContextValue | null>(null);

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function confirmPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  const send = (token: string | null) => fetch('/api/auth/step-up', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      ...(token ? { [CSRF_HEADER]: token } : {}),
    },
    body: JSON.stringify({ password }),
  });

  try {
    let token = readCookie(CSRF_COOKIE);
    if (!token) {
      await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
      token = readCookie(CSRF_COOKIE);
    }
    let response = await send(token);
    if (response.status === 403) {
      await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
      response = await send(readCookie(CSRF_COOKIE));
    }
    const payload = await response.json().catch(() => ({})) as { ok?: unknown; error?: unknown };
    if (response.ok && payload.ok === true) return { ok: true };
    return {
      ok: false,
      error: typeof payload.error === 'string' ? payload.error : 'That password did not match this account.',
    };
  } catch {
    return { ok: false, error: 'Could not reach the authentication service. Please try again.' };
  }
}

export function StepUpProvider({ children }: { children: ReactNode }) {
  const { translate } = useI18n();
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [password, setPassword] = useState('');
  const resolvePrompt = useRef<((confirmed: boolean) => void) | null>(null);

  const askForConfirmation = useCallback((message: string) => new Promise<boolean>((resolve) => {
    if (resolvePrompt.current) {
      resolve(false);
      return;
    }
    resolvePrompt.current = resolve;
    setPrompt({ message: message || 'Enter your account password to confirm this change.', error: null, busy: false });
  }), []);

  const finishPrompt = useCallback((confirmed: boolean) => {
    const resolve = resolvePrompt.current;
    resolvePrompt.current = null;
    setPassword('');
    setPrompt(null);
    resolve?.(confirmed);
  }, []);

  const runWithStepUp = useCallback(async <T extends StepUpResponse,>(operation: () => Promise<T>): Promise<T> => {
    const first = await operation();
    if (first.ok || first.code !== 'step-up-required') return first;
    const confirmed = await askForConfirmation(first.error ?? 'Enter your account password to confirm this change.');
    if (!confirmed) return first;
    return operation();
  }, [askForConfirmation]);

  const submit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!prompt || prompt.busy) return;
    setPrompt((current) => current ? { ...current, busy: true, error: null } : current);
    const result = await confirmPassword(password);
    if (!result.ok) {
      setPrompt((current) => current ? { ...current, busy: false, error: result.error ?? 'That password did not match this account.' } : current);
      return;
    }
    finishPrompt(true);
  }, [finishPrompt, password, prompt]);

  useEffect(() => {
    if (!prompt) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !prompt.busy) finishPrompt(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [finishPrompt, prompt]);

  const value = useMemo<StepUpContextValue>(() => ({ runWithStepUp }), [runWithStepUp]);

  return (
    <StepUpContext.Provider value={value}>
      {children}
      {prompt ? (
        <div className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto bg-black/70 p-0 backdrop-blur-xs sm:items-center sm:p-6" role="presentation">
          <section
            className="relative w-full max-w-sm overflow-hidden rounded-t-3xl border border-stone-200 bg-panel p-6 shadow-2xl sm:rounded-3xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="step-up-title"
            aria-describedby="step-up-message"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-brand-gradient" />
            <button
              type="button"
              onClick={() => finishPrompt(false)}
              disabled={prompt.busy}
              aria-label={translate('Cancel')}
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-600 transition hover:bg-stone-200 disabled:opacity-50"
            >
              <X size={17} />
            </button>
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/25">
              <Lock size={19} />
            </span>
            <h2 id="step-up-title" className="mt-3 font-display text-lg font-bold text-stone-900">{translate('Confirm it’s you')}</h2>
            <p id="step-up-message" className="mt-1 text-sm leading-relaxed text-stone-600">{translate(prompt.message || 'Enter your account password to confirm this change.')}</p>
            <form onSubmit={(event) => void submit(event)}>
              <label htmlFor="step-up-password" className="mb-2 mt-5 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                {translate('Account password')}
              </label>
              <input
                id="step-up-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
                required
                minLength={10}
                maxLength={512}
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-sm text-stone-900 outline-hidden transition focus:border-portal/50 focus:ring-2 focus:ring-focus"
              />
              {prompt.error ? (
                <p role="alert" className="mt-3 rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-700 ring-1 ring-inset ring-red-500/20">
                  {translate(prompt.error)}
                </p>
              ) : null}
              <div className="mt-4 flex gap-3">
                <Button type="button" variant="secondary" onClick={() => finishPrompt(false)} disabled={prompt.busy} className="flex-1">
                  {translate('Cancel')}
                </Button>
                <Button type="submit" disabled={prompt.busy || password.length < 10} className="flex-1">
                  {prompt.busy ? translate('Checking…') : translate('Unlock this change')}
                </Button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </StepUpContext.Provider>
  );
}

export function useStepUp(): StepUpContextValue {
  const context = useContext(StepUpContext);
  if (!context) throw new Error('useStepUp must be used inside StepUpProvider');
  return context;
}
