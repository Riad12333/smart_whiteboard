import React, { createContext, useContext, useEffect, useState } from "react";
import { Lang, translate, TranslationKey } from "@/i18n/translations";

export type ThemeMode = "light" | "dark" | "system";
export type DensityMode = "projection" | "bureau";
export type AccentMode = "emerald" | "blue";

interface AppContextValue {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  setTheme: (t: ThemeMode) => void;
  density: DensityMode;
  setDensity: (d: DensityMode) => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TranslationKey) => string;
  accent: AccentMode;
  setAccent: (a: AccentMode) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function readStorage<T extends string>(key: string, fallback: T): T {
  try {
    const val = localStorage.getItem(key);
    return (val as T) || fallback;
  } catch {
    return fallback;
  }
}

export const AppProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStorage("sc_theme", "light"));
  const [density, setDensityState] = useState<DensityMode>(() => readStorage("sc_density", "projection"));
  const [lang, setLangState] = useState<Lang>("en");
  const [accent, setAccentState] = useState<AccentMode>(() => readStorage("sc_accent", "emerald"));

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
  );

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const resolvedTheme: "light" | "dark" = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    try { localStorage.setItem("sc_theme", theme); } catch {}
  }, [theme, resolvedTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("hand-mode", density === "projection");
    try { localStorage.setItem("sc_density", density); } catch {}
  }, [density]);

  useEffect(() => {
    // This project is shipped in English; overwrite any older French preference.
    try { localStorage.setItem("sc_lang", "en"); } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-accent", accent);
    try { localStorage.setItem("sc_accent", accent); } catch {}
  }, [accent]);

  const value: AppContextValue = {
    theme,
    resolvedTheme,
    setTheme: setThemeState,
    density,
    setDensity: setDensityState,
    lang,
    setLang: (_language) => setLangState("en"),
    t: (key) => translate(lang, key),
    accent,
    setAccent: setAccentState,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useAppConfig() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppConfig must be used inside AppProviders");
  return ctx;
}
