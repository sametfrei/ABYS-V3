"use client";

import { useSyncExternalStore } from "react";
import { t, type Locale } from "@/lib/i18n";
import { DEFAULT_THEME, persistTheme, readTheme, subscribeTheme, THEMES, type Theme } from "@/lib/theme";

function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, readTheme, () => DEFAULT_THEME);
}

/** Menüdeki küçük aç/kapa düğmesi. */
export function ThemeToggle({ locale }: { locale: Locale }) {
  const dark = useTheme() === "dark";
  const label = t(locale, "shell.darkTheme");
  return (
    <button
      type="button"
      aria-pressed={dark}
      aria-label={label}
      title={label}
      onClick={() => persistTheme(dark ? "light" : "dark")}
      className="rounded p-1 text-abys-muted hover:bg-abys-ink/5 hover:text-abys-ink"
    >
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-3.5 w-3.5">
        <path
          d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3Z"
          fill={dark ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** Ayarlar ekranındaki seçim; menünün görünmediği dar ekranlarda da erişilir. */
export function ThemeChoice({ locale }: { locale: Locale }) {
  const theme = useTheme();
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t(locale, "settings.theme")}>
      <span className="text-abys-muted">{t(locale, "settings.theme")}</span>
      {THEMES.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onClick={() => persistTheme(value)}
          className={`rounded-full border px-3 py-1 text-xs ${
            theme === value ? "border-abys-navy bg-abys-navy text-white" : "border-abys-ink/15 hover:bg-white/60"
          }`}
        >
          {t(locale, value === "dark" ? "settings.themeDark" : "settings.themeLight")}
        </button>
      ))}
    </div>
  );
}
