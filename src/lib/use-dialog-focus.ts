"use client";

import { useEffect, useRef, type RefObject } from "react";
import { dialogKeyAction, FOCUSABLE_SELECTOR, focusRestoreTarget } from "./dialog-focus";

/**
 * Modal diyalog odak yönetimi: açılışta açan öğeyi saklar ve odağı ilk
 * kontrole taşır; Tab/Shift+Tab'ı diyalog içinde tutar; Escape ile kapatır;
 * kapanışta (bileşen kaldırılınca) odağı hâlâ belgede olan açan öğeye verir.
 * Diyalog kabı `tabIndex={-1}` taşımalıdır (odaklanabilir öğe yoksa yedek hedef).
 */
export function useDialogFocus(dialogRef: RefObject<HTMLElement | null>, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => !el.hasAttribute("inert"));

    (focusables()[0] ?? dialog).focus();

    function onKeyDown(e: KeyboardEvent) {
      if (!dialog) return;
      const items = focusables();
      const active = document.activeElement instanceof HTMLElement ? items.indexOf(document.activeElement) : -1;
      const inside = document.activeElement instanceof Node && dialog.contains(document.activeElement);
      const action = dialogKeyAction(e.key, e.shiftKey, inside ? active : -1, items.length);
      if (!action) return;
      e.preventDefault();
      if (action.type === "close") onCloseRef.current();
      else (items[action.index] ?? dialog).focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      focusRestoreTarget(opener)?.focus();
    };
  }, [dialogRef]);
}
