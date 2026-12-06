"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

/**
 * Dashboard bölümleri arasında geçişte, yeni sayfa hazır olana kadar kabuğun
 * içinde gösterilir. Sayfaların kendi veri yükleme metinlerinin yerini almaz;
 * yalnız rota geçişini kapsar.
 */
export default function DashboardLoading() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  return (
    <div className="px-4 sm:px-6 lg:px-10 py-10" aria-busy="true">
      <p className="text-sm text-abys-muted" role="status">
        {t(locale, "dashboard.routeLoading")}
      </p>
    </div>
  );
}
