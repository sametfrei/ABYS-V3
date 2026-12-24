"use client";

import { useState } from "react";
import { clearSessionCache } from "@/lib/use-session";

/**
 * Zorunlu parola değişikliği ekranının alt eylemleri. "Devam et" tam sayfa
 * gezinmesi yapar: parola değişmediyse sunucu kapısı tekrar buraya döndürür.
 */
export function ForcedChangeActions({
  continueLabel,
  logoutLabel,
}: {
  continueLabel: string;
  logoutLabel: string;
}) {
  const [busy, setBusy] = useState(false);

  async function logout() {
    if (busy) return;
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    clearSessionCache();
    window.location.assign("/login");
  }

  return (
    <div className="flex flex-wrap items-center gap-4 px-4 sm:px-6 lg:px-10">
      <a
        href="/dashboard"
        onClick={() => clearSessionCache()}
        className="rounded-full bg-abys-navy px-5 py-2.5 text-sm font-medium text-white hover:bg-abys-ink dark:hover:bg-abys-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-abys-accent/40"
      >
        {continueLabel}
      </a>
      <button
        type="button"
        onClick={logout}
        disabled={busy}
        className="text-sm text-abys-muted underline-offset-2 hover:text-abys-accent hover:underline disabled:opacity-50"
      >
        {logoutLabel}
      </button>
    </div>
  );
}
