"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { appErrorCopy } from "@/lib/app-error-copy";
import { parseLocale, type Locale } from "@/lib/i18n";

function subscribeToRootLanguage(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["lang"],
  });
  return () => observer.disconnect();
}

function getRootLanguage(): Locale {
  return parseLocale(document.documentElement.lang);
}

function getServerLanguage(): Locale {
  return "tr";
}

/**
 * Uygulama içi hata sınırı. Kullanıcıya teknik ayrıntı göstermez; hata
 * ayrıntısı yalnızca tarayıcı konsoluna yazılır (sunucu sırları istemciye
 * taşınmaz). Kullanıcı sayfayı yeniden deneyebilir veya panele dönebilir.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = useSyncExternalStore(subscribeToRootLanguage, getRootLanguage, getServerLanguage);
  const copy = appErrorCopy(locale);

  useEffect(() => {
    console.error("ABYS uygulama hatası:", error);
  }, [error]);

  return (
    <div lang={locale} className="min-h-screen flex items-center justify-center px-6 bg-abys-cream">
      <div className="w-full max-w-lg rounded-2xl border border-abys-cream-border bg-white/70 p-8 text-center">
        <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
          {copy.eyebrow}
        </p>
        <h1 className="font-serif text-2xl text-abys-navy mb-3">
          {copy.title}
        </h1>
        <p className="text-sm text-abys-muted mb-6">{copy.description}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-full bg-abys-accent px-5 py-2.5 text-sm text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            {copy.retry}
          </button>
          <Link
            href="/dashboard"
            className="rounded-full border border-abys-ink/15 px-5 py-2.5 text-sm text-abys-ink hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            {copy.dashboard}
          </Link>
        </div>
        {error.digest && (
          <p className="mt-6 text-[11px] text-abys-muted">
            {copy.reference}: <span className="font-mono">{error.digest}</span>
          </p>
        )}
      </div>
    </div>
  );
}
