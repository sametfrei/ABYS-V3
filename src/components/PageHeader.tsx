"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { DASHBOARD_NAV } from "@/lib/navigation";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

/** Sayfa başlığı menüdeki adla aynıdır; yalnızca menüde olmayan alt sayfa `title` verir. */
export function PageHeader({ title, desc }: { title?: string; desc?: string }) {
  const pathname = usePathname();
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const nav = DASHBOARD_NAV.find((item) => item.href === pathname);
  return (
    <header className="px-4 pt-8 pb-5 sm:px-6 lg:px-10">
      <h1 className="font-serif text-2xl leading-tight text-abys-navy">{title ?? (nav ? t(locale, nav.labelKey) : null)}</h1>
      {desc && <p className="mt-1 max-w-3xl text-sm text-abys-muted">{desc}</p>}
    </header>
  );
}
