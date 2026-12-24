/**
 * Görünüm teması (açık/koyu). Seçim çerezde durur: kök düzen onu sunucuda okuyup
 * <html data-theme> yazar; sayfa yanlış temayla açılıp sonradan değişmez ve satır
 * içi script gerekmez (CSP). Renkler yalnızca globals.css'te tanımlıdır.
 */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "light";
export const THEME_COOKIE = "abys_theme";
const THEME_EVENT = "abys-theme-change";

export function parseTheme(value: string | null | undefined): Theme {
  return value === "dark" ? "dark" : DEFAULT_THEME;
}

export function readTheme(): Theme {
  return parseTheme(document.documentElement.dataset.theme);
}

export function persistTheme(theme: Theme): void {
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** useSyncExternalStore aboneliği: menüdeki ve Ayarlar'daki düğmeler aynı anda güncellenir. */
export function subscribeTheme(onChange: () => void): () => void {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}
