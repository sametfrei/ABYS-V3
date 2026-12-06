"use client";

import { useEffect, useSyncExternalStore } from "react";
import { appErrorCopy } from "@/lib/app-error-copy";
import { parseLocale, type Locale } from "@/lib/i18n";

/**
 * Kök düzen (root layout) hata sınırı. Kök düzenin yerine geçtiği için kendi
 * <html>/<body> etiketlerini tanımlar ve global CSS'e güvenmez (satır içi stil).
 * Teknik ayrıntı kullanıcıya gösterilmez; yalnız tarayıcı konsoluna yazılır.
 */
function readLocale(): Locale {
  const match = /(?:^|;\s*)abys_lang=([^;]+)/.exec(document.cookie);
  return parseLocale(match ? decodeURIComponent(match[1]) : navigator.language.slice(0, 2));
}
const noSubscribe = () => () => {};

export default function GlobalError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const locale = useSyncExternalStore(noSubscribe, readLocale, (): Locale => "tr");
  const copy = appErrorCopy(locale);
  const digest =
    error && typeof error === "object" && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  useEffect(() => {
    console.error("ABYS kök düzen hatası:", error);
  }, [error]);

  return (
    <html lang={locale}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f7f3ea", color: "#1f2a44" }}>
        <main
          style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <div
            role="alert"
            style={{
              maxWidth: 520,
              width: "100%",
              background: "rgba(255,255,255,0.75)",
              border: "1px solid #e6dcc6",
              borderRadius: 16,
              padding: 32,
              textAlign: "center",
            }}
          >
            <p style={{ fontSize: 12, letterSpacing: 2, fontWeight: 600, color: "#6b7280", margin: "0 0 8px" }}>
              {copy.eyebrow}
            </p>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>{copy.title}</h1>
            <p style={{ fontSize: 14, color: "#4b5563", margin: "0 0 24px" }}>{copy.description}</p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => (retry ?? reset)?.()}
                style={{ borderRadius: 999, border: 0, background: "#b5542b", color: "#fff", padding: "10px 20px", fontSize: 14, cursor: "pointer" }}
              >
                {copy.retry}
              </button>
              {/* Kök düzen çöktüğünde istemci yönlendirmesi güvenilmez: tam sayfa yükleme. */}
              <a
                href="/dashboard"
                style={{ borderRadius: 999, border: "1px solid rgba(31,42,68,0.15)", color: "#1f2a44", padding: "10px 20px", fontSize: 14, textDecoration: "none" }}
              >
                {copy.dashboard}
              </a>
            </div>
            {digest && (
              <p style={{ marginTop: 24, fontSize: 11, color: "#6b7280" }}>
                {copy.reference}: <span style={{ fontFamily: "monospace" }}>{digest}</span>
              </p>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
