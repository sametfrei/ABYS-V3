import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";
import { buildAppMetadata } from "@/lib/app-metadata";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

// Yazı tipleri sistem yığınlarından gelir (globals.css'te tanımlı).
// next/font/google KULLANILMAZ: derleme anında Google'dan font indirmek,
// çevrimdışı/kısıtlı ağlarda üretim derlemesini kırıyordu ve dış bağımlılıktı.

export async function generateMetadata(): Promise<Metadata> {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return buildAppMetadata(locale);
}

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
  const jar = await cookies();
  const locale = parseLocale(jar.get(LOCALE_COOKIE)?.value);
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  return (
    <html lang={locale} data-theme={theme} className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
