/**
 * Modal diyaloglar için klavye kararları (saf, DOM'suz test edilebilir).
 *
 * - Escape: diyaloğu kapat.
 * - Tab / Shift+Tab: odak diyalog içindeki odaklanabilir öğeler arasında döner;
 *   odak diyalog dışındaysa (activeIndex -1) içeri çekilir.
 * - Odaklanabilir öğe yoksa Tab diyalog kabının kendisinde kalır (index -1).
 */
export type DialogKeyAction = { type: "close" } | { type: "focus"; index: number } | null;

export function dialogKeyAction(key: string, shiftKey: boolean, activeIndex: number, count: number): DialogKeyAction {
  if (key === "Escape") return { type: "close" };
  if (key !== "Tab") return null;
  if (count <= 0) return { type: "focus", index: -1 };
  if (activeIndex < 0 || activeIndex >= count) return { type: "focus", index: shiftKey ? count - 1 : 0 };
  if (shiftKey) return activeIndex === 0 ? { type: "focus", index: count - 1 } : null;
  return activeIndex === count - 1 ? { type: "focus", index: 0 } : null;
}

/** Kapanışta odak yalnız hâlâ belgede olan açan öğeye geri verilir. */
export function focusRestoreTarget<T extends { isConnected: boolean; focus: () => void }>(opener: T | null | undefined): T | null {
  return opener && opener.isConnected && typeof opener.focus === "function" ? opener : null;
}

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");
