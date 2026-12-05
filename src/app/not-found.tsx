import Link from "next/link";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";

/** 404 — bilinmeyen yol. Kullanıcıyı panele veya girişe yönlendirir. Dil, kök layout gibi `abys_lang` çerezinden okunur. */
export default async function NotFound() {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <div className="min-h-screen flex items-center justify-center px-6 bg-abys-cream">
      <div className="w-full max-w-lg rounded-2xl border border-abys-cream-border bg-white/70 p-8 text-center">
        <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
          404
        </p>
        <h1 className="font-serif text-2xl text-abys-navy mb-3">
          {t(locale, "notFound.title")}
        </h1>
        <p className="text-sm text-abys-muted mb-6">
          {t(locale, "notFound.body")}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="rounded-full bg-abys-accent px-5 py-2.5 text-sm text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            {t(locale, "notFound.dashboard")}
          </Link>
          <Link
            href="/login"
            className="rounded-full border border-abys-ink/15 px-5 py-2.5 text-sm text-abys-ink hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            {t(locale, "notFound.login")}
          </Link>
        </div>
      </div>
    </div>
  );
}
