import type { Metadata } from "next";
import type { Locale } from "@/lib/i18n";

/** Request-locale metadata for the private ABYS application shell. */
export function buildAppMetadata(locale: Locale): Metadata {
  return {
    title: {
      default: "ABYS — Awareness & Business Yield System",
      template: "%s · ABYS",
    },
    description:
      locale === "en"
        ? "Executive decision intelligence: risks, evidence and recommended actions — clarity in 30 seconds."
        : "Kurumsal farkındalık ve karar-destek platformu: riskler, kanıt ve önerilen aksiyon — 30 saniyede netlik.",
    applicationName: "ABYS",
    robots: { index: false, follow: false },
  };
}
