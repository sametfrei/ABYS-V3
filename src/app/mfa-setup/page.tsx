import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ForcedChangeActions } from "@/app/change-password/ForcedChangeActions";
import { LogoMark } from "@/components/Logo";
import { MfaSettings } from "@/components/MfaSettings";
import { requireSessionAllowingPasswordChange } from "@/lib/auth/guard";
import { CHANGE_PASSWORD_PATH } from "@/lib/auth/password-change-gate";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";

/** Yönetici hesabı için zorunlu iki adımlı doğrulama kurulumu. */
export default async function MfaSetupPage() {
  const session = await requireSessionAllowingPasswordChange();
  if (session.passwordChangeRequired) redirect(CHANGE_PASSWORD_PATH);
  if (!session.mfaEnrollmentRequired) redirect("/dashboard");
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
          <h1 className="font-serif text-3xl leading-tight text-abys-navy">{t(locale, "mfa.requiredTitle")}</h1>
          <p className="mt-3 text-sm leading-relaxed text-abys-muted" role="status">{t(locale, "mfa.requiredBody")}</p>
        </div>
        <MfaSettings />
        <ForcedChangeActions continueLabel={t(locale, "pwChange.continue")} logoutLabel={t(locale, "pwChange.logout")} />
      </div>
    </main>
  );
}
