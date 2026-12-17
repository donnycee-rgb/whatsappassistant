'use client';

import { NextIntlClientProvider } from 'next-intl';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Info, XCircle } from 'lucide-react';
import type { MeResponse } from '@george/shared';
import { apiFetch, isApiError } from '@/lib/api';

/* -------------------------------------------------------------------------- */
/* Theme                                                                      */
/* -------------------------------------------------------------------------- */

type ThemePreference = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: 'light' | 'dark';
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const THEME_STORAGE_KEY = 'george-theme';

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(resolved: 'light' | 'dark'): void {
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  document.documentElement.style.colorScheme = resolved;
}

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const initial: ThemePreference = stored === 'light' || stored === 'dark' ? stored : 'system';
    setPreferenceState(initial);
    const next = initial === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : initial;
    setResolved(next);
    applyTheme(next);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const current = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (current !== 'light' && current !== 'dark') {
        const value = media.matches ? 'dark' : 'light';
        setResolved(value);
        applyTheme(value);
      }
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    if (next === 'system') {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    }
    const value = next === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : next;
    setResolved(value);
    applyTheme(value);
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference }), [preference, resolved, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside <Providers>');
  return context;
}

/* -------------------------------------------------------------------------- */
/* Session                                                                    */
/* -------------------------------------------------------------------------- */

interface SessionContextValue {
  status: 'loading' | 'authenticated' | 'anonymous';
  me: MeResponse | null;
  refresh: () => Promise<MeResponse | null>;
  setMe: (me: MeResponse | null) => void;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function SessionProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<SessionContextValue['status']>('loading');
  const [me, setMeState] = useState<MeResponse | null>(null);

  const refresh = useCallback(async (): Promise<MeResponse | null> => {
    try {
      const result = await apiFetch<MeResponse>('/auth/me');
      setMeState(result);
      setStatus('authenticated');
      return result;
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setMeState(null);
        setStatus('anonymous');
        return null;
      }
      // Network hiccup: keep whatever state we had rather than signing the user out locally.
      setStatus((previous) => (previous === 'loading' ? 'anonymous' : previous));
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setMe = useCallback((next: MeResponse | null) => {
    setMeState(next);
    setStatus(next ? 'authenticated' : 'anonymous');
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Even if the request fails (already expired session), clear local state.
    }
    setMeState(null);
    setStatus('anonymous');
  }, []);

  const value = useMemo(
    () => ({ status, me, refresh, setMe, signOut }),
    [status, me, refresh, setMe, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside <Providers>');
  return context;
}

/* -------------------------------------------------------------------------- */
/* Toasts                                                                     */
/* -------------------------------------------------------------------------- */

type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    counter.current += 1;
    const id = counter.current;
    setItems((current) => [...current.slice(-2), { id, tone, message }]);
    window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, 6000);
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={`alert pointer-events-auto flex w-full max-w-md items-start gap-2 shadow-sm ${
              item.tone === 'error'
                ? 'alert-danger'
                : item.tone === 'success'
                  ? 'alert-success'
                  : 'alert-info'
            }`}
          >
            {item.tone === 'error' ? (
              <XCircle aria-hidden size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            ) : item.tone === 'success' ? (
              <CheckCircle2 aria-hidden size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            ) : (
              <Info aria-hidden size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            )}
            <span className="text-ink">{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <Providers>');
  return context;
}

/* -------------------------------------------------------------------------- */
/* Combined providers                                                         */
/* -------------------------------------------------------------------------- */

export function Providers({
  locale,
  messages,
  children,
}: {
  locale: string;
  messages: Record<string, unknown>;
  children: React.ReactNode;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Africa/Nairobi">
      <ThemeProvider>
        <ToastProvider>
          <SessionProvider>{children}</SessionProvider>
        </ToastProvider>
      </ThemeProvider>
    </NextIntlClientProvider>
  );
}
