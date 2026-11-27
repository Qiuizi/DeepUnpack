import { useCallback, useEffect, useState } from "react";
import { demoTheme, isDemo } from "./env";

export type ThemeMode = "system" | "light" | "dark";
const KEY = "deepunpack-theme";

function readMode(): ThemeMode {
  if (demoTheme === "light" || demoTheme === "dark") return demoTheme;
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* ignore */
  }
  return "system";
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readMode);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", mode === "dark" || (mode === "system" && mq.matches));
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [mode]);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    if (!isDemo) {
      try {
        localStorage.setItem(KEY, m);
      } catch {
        /* ignore */
      }
    }
  }, []);

  return [mode, setMode] as const;
}
