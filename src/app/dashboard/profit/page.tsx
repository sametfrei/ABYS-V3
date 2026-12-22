"use client";

import { useSyncExternalStore } from "react";
import { ProfitCenter } from "@/components/BusinessPulse";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

export default function ProfitPage() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  return (
    <div>
      <PageHeader eyebrow={t(locale, "profit.eyebrow")} title={t(locale, "profit.title")} accent={t(locale, "profit.titleAccent")} desc={t(locale, "profit.subtitle")} />
      <div className="max-w-5xl px-4 pb-16 sm:px-6 lg:px-10"><ProfitCenter /></div>
    </div>
  );
}
