import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireSessionAllowingPasswordChange } from "@/lib/auth/guard";
import { ChangePassword } from "@/components/ChangePassword";
import { LogoMark } from "@/components/Logo";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";
import { ForcedChangeActions } from "./ForcedChangeActions";

/**
 * M8 — zorunlu parola değişikliği ekranı. Bilinen demo parolası veya politika
 * altı parolayla açılan oturumlar dashboard yerine buraya yönlendirilir.
 * Normal oturumlar dashboard'a döner; oturumsuz istek login'e gider.
 */
export default async function ChangePasswordPage() {
  const session = await requireSessionAllowingPasswordChange();
  if (!session.passwordChangeRequired) redirect("/dashboard");
  const store = await cookies();
  const locale = parseLocale(store.get(LOCALE_COOKIE)?.value);
  return (
    <main className="min-h-screen px-0 py-10 sm:py-16">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center gap-3 px-4 sm:px-6 lg:px-10">
          <LogoMark className="h-10 w-10" />
          <span className="font-serif text-2xl tracking-tight text-abys-navy">ABYS</span>
        </div>
        <div className="mb-6 px-4 sm:px-6 lg:px-10">
          <h1 className="font-serif text-3xl leading-tight text-abys-navy">
            {t(locale, "pwChange.title")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-abys-muted" role="status">
            {t(locale, "pwChange.body")}
          </p>
        </div>
        <ChangePassword />
        <ForcedChangeActions
          continueLabel={t(locale, "pwChange.continue")}
          logoutLabel={t(locale, "pwChange.logout")}
        />
      </div>
    </main>
  );
}
