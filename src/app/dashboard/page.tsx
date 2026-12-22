"use client";

import { useSyncExternalStore } from "react";
import { BusinessPulseCard } from "@/components/BusinessPulse";
import { CommandCenter } from "@/components/CommandCenter";
import { StoreNetworkOverview } from "@/components/StoreNetworkOverview";
import { SectorFocusCard } from "@/components/SectorFocusCard";
import { ExternalHighlightsCard } from "@/components/ExternalHighlightsCard";
import { useSession } from "@/lib/use-session";
import { DEFAULT_LOCALE, readLocale, subscribeLocale } from "@/lib/i18n";

export default function DashboardHome() {
  const session = useSession();
  useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);

  // Dashboard data is tenant-scoped and server-owned. The old localStorage
  // prototype dashboard is intentionally not reachable from authenticated workspaces.
  if (session === undefined || session === null) return null;

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-6 sm:py-10">
      {/* Satış verisi varsa ekran patronun ilk sorusuyla başlar: dün ne kazandık, nerede kaçıyor? */}
      <BusinessPulseCard />
      <SectorFocusCard />
      {/* 30 Seconds to Clarity: kurumun kendi öncelikleri dış bağlamdan önce gelir. */}
      <CommandCenter />
      <ExternalHighlightsCard />
      {session.sectorId === "retail" && <StoreNetworkOverview />}
    </div>
  );
}
