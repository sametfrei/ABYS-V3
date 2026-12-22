"use client";

import { useState, useSyncExternalStore } from "react";
import { BusinessPulseCard } from "@/components/BusinessPulse";
import { PageHeader } from "@/components/PageHeader";
import { CommandCenter } from "@/components/CommandCenter";
import { StoreNetworkOverview } from "@/components/StoreNetworkOverview";
import { SectorFocusCard } from "@/components/SectorFocusCard";
import { ExternalHighlightsCard } from "@/components/ExternalHighlightsCard";
import { useSession } from "@/lib/use-session";
import { DEFAULT_LOCALE, readLocale, subscribeLocale } from "@/lib/i18n";

export default function DashboardHome() {
  const session = useSession();
  useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);

  // Satış özeti varsa boş kurulum kutuları gösterilmez; yanıt gelene kadar yer de kaplamazlar.
  const [hasSales, setHasSales] = useState<boolean | null>(null);

  // Dashboard data is tenant-scoped and server-owned. The old localStorage
  // prototype dashboard is intentionally not reachable from authenticated workspaces.
  if (session === undefined || session === null) return null;

  return (
    <div>
      <PageHeader />
      <div className="max-w-6xl px-4 pb-12 sm:px-6 lg:px-10">
      {/* Satış verisi varsa ekran patronun ilk sorusuyla başlar: dün ne kazandık, nerede kaçıyor? */}
      <BusinessPulseCard onLoaded={setHasSales} />
      {hasSales !== null && (
        <>
      <SectorFocusCard hideWhenEmpty={hasSales} />
      {/* 30 Seconds to Clarity: kurumun kendi öncelikleri dış bağlamdan önce gelir. */}
      <CommandCenter hideWhenEmpty={hasSales} />
      <ExternalHighlightsCard hideWhenEmpty={hasSales} />
      {session.sectorId === "retail" && <StoreNetworkOverview hideWhenSingle />}
        </>
      )}
      </div>
    </div>
  );
}
