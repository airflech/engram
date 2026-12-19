/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { preferredLocale, saveLocale, setLocale, type Locale } from ".";

interface LocaleState {
  locale: Locale;
  change: (next: Locale) => void;
}

const LocaleContext = createContext<LocaleState | null>(null);

/** Holds the language; on a change everything below renders again in it. */
export function LocaleProvider({ initial, children }: { initial?: Locale; children: ReactNode }) {
  const [locale, set] = useState<Locale>(() => {
    const first = initial ?? preferredLocale();
    setLocale(first);
    return first;
  });
  const value = useMemo(
    () => ({
      locale,
      change: (next: Locale) => {
        setLocale(next);
        saveLocale(next);
        set(next);
      },
    }),
    [locale],
  );
  return (
    <LocaleContext value={value}>
      <LocaleKey key={locale}>{children}</LocaleKey>
    </LocaleContext>
  );
}

function LocaleKey({ children }: { children: ReactNode }) {
  return children;
}

export function useLocale(): LocaleState {
  const value = use(LocaleContext);
  if (!value) throw new Error("useLocale outside LocaleProvider");
  return value;
}
