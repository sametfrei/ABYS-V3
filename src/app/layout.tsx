import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";
import "./globals.css";

// Yazı tipleri sistem yığınlarından gelir (globals.css'te tanımlı).
// next/font/google KULLANILMAZ: derleme anında Google'dan font indirmek,
// çevrimdışı/kısıtlı ağlarda üretim derlemesini kırıyordu ve dış bağımlılıktı.

export const metadata: Metadata = {
  title: {
    default: "ABYS — Awareness & Business Yield System",
    template: "%s · ABYS",
  },
  description:
    "Kurumsal farkındalık ve karar-destek platformu: riskler, kanıt ve önerilen aksiyon — 30 saniyede netlik.",
  applicationName: "ABYS",
  // Kurumsal iç uygulama: arama motorlarında indekslenmemeli.
  robots: { index: false, follow: false },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Nonce tabanlı CSP (src/proxy.ts) her istekte yeni nonce üretir; Next.js
  // nonce'u yalnızca istek anında render edilen sayfalara ekleyebilir. Statik
  // önceden üretilmiş sayfa nonce'suz script taşır ve CSP tarafından engellenirdi.
  await connection();
  // lang, CSS text-transform: uppercase için de belirleyicidir: "tr" altında
  // İngilizce "i" harfi "İ" olur. Bu yüzden kullanıcının dil çerezinden gelir.
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale} className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
