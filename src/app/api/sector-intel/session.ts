import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, localizedPermissionError, type Permission } from "@/lib/auth/permissions";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** Oturum + izin kontrolü; org_id her zaman oturumdan gelir. */
export async function requireSession(
  anyOf: Permission[]
): Promise<{ session: Session; error: null } | { session: null; error: NextResponse }> {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  const locale = parseLocale(store.get(LOCALE_COOKIE)?.value);
  if (!session) return { session: null, error: NextResponse.json({ error: t(locale, "api.auth.sessionRequired") }, { status: 401 }) };
  if (!anyOf.some((p) => hasPermission(session.role, p))) {
    return { session: null, error: NextResponse.json({ error: localizedPermissionError(anyOf[0], locale) }, { status: 403 }) };
  }
  return { session, error: null };
}
