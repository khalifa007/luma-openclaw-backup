'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { type Locale, type MessageKey, DEFAULT_LOCALE, COOKIE_NAME, getT } from '@/lib/i18n';

interface I18nCtx {
  locale: Locale;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  setLocale: (l: Locale) => void;
}

const I18nContext = createContext<I18nCtx>({
  locale: DEFAULT_LOCALE,
  t: (key) => key,
  setLocale: () => {},
});

export function useT() {
  return useContext(I18nContext).t;
}

export function useLocale() {
  const { locale, setLocale } = useContext(I18nContext);
  return { locale, setLocale };
}

export default function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const t = getT(locale);

  const setLocale = (l: Locale) => {
    document.cookie = `${COOKIE_NAME}=${l};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;
    window.location.reload();
  };

  return (
    <I18nContext.Provider value={{ locale, t, setLocale }}>
      {children}
    </I18nContext.Provider>
  );
}
