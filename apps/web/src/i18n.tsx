// Dashboard language: English or Arabic (right to left). Texts live next to the code as pairs —
// tr('Scans', 'الفحوصات') — like the report's { en, ar } texts, so a screen can never miss its
// translation without it showing in review. The choice is remembered per browser; switching
// re-renders the whole app (see LangProvider), so even labels built outside components follow.

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { browserStorage } from './storage.js';
import { arrival } from './website-handoff.js';

export type Lang = 'en' | 'ar';

const KEY = 'proov.lang';

/** The language a visitor from the website read it in, else the one this browser chose before. */
function stored(): Lang {
  return arrival?.lang ?? (browserStorage()?.getItem(KEY) === 'ar' ? 'ar' : 'en');
}

let current: Lang = stored();

/** The text in the dashboard's language. */
export const tr = (en: string, ar: string): string => (current === 'ar' ? ar : en);

/** The dashboard's language right now (for number and date formatting). */
export const currentLang = (): Lang => current;

const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang: () => undefined });

const apply = (lang: Lang) => {
  current = lang;
  // No document in unit tests (formatting helpers are tested without a browser).
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
};
apply(current);

export function LangProvider({ children }: { children: (lang: Lang) => ReactNode }) {
  const [lang, setLang] = useState<Lang>(current);
  // Set before this render's children run, so every tr() below sees the new language.
  apply(lang);
  useEffect(() => {
    try {
      browserStorage()?.setItem(KEY, lang);
    } catch (e) {
      console.warn('[proov] the language could not be remembered:', e);
    }
  }, [lang]);
  return <LangContext.Provider value={{ lang, setLang }}>{children(lang)}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
