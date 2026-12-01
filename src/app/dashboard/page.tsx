"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CommandCenter } from "@/components/CommandCenter";
import { TaisExecutiveScreen } from "@/components/TaisExecutiveScreen";
import { StoreNetworkOverview } from "@/components/StoreNetworkOverview";
import { SectorFocusCard } from "@/components/SectorFocusCard";
import { ExternalHighlightsCard } from "@/components/ExternalHighlightsCard";
import { useSession } from "@/lib/use-session";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

export default function DashboardHome() {
  const session = useSession();
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const [taisApplicable, setTaisApplicable] = useState<boolean | null>(null);

  // Dashboard data is tenant-scoped and server-owned. The old localStorage
  // prototype dashboard is intentionally not reachable from authenticated workspaces.
  if (session === undefined || session === null) return null;

  if (session.orgCode === "tais-ikf-demo") {
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-10">
        <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
          {new Date().toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric" })}
        </p>
        <TaisExecutiveScreen onStatus={setTaisApplicable} />
        <StoreNetworkOverview />
        {taisApplicable === false && (
          <p className="text-sm text-abys-muted">
            {t(locale, "dashboard.setupIncomplete")}{" "}
            <Link href="/onboarding" className="text-abys-accent font-medium">
              {t(locale, "dashboard.startSetup")}
            </Link>
            .
          </p>
        )}
      </div>
    );
  }

  // Komuta Merkezi ve Mağaza Ağı aynı sayfa boşluğunu paylaşır (TAIS dalıyla
  // tutarlı); kart kenar çubuğuna ve sayfa üstüne yapışmaz.
  return (
    <div className="px-4 sm:px-6 lg:px-10 py-6 sm:py-10">
      <SectorFocusCard />
      <ExternalHighlightsCard />
      <CommandCenter />
      <StoreNetworkOverview />
    </div>
  );
}
