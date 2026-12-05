import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";

/**
 * Eski üç adımlı onboarding ekranı şirket adı, sektör ve rolü topluyor ama
 * hiçbirini kaydetmiyordu (sahte başarı). Kurum ve sektör artık gerçek
 * akışlardan gelir: ilk kurulum `/setup`, sektör/iş profili onayı
 * `/dashboard/discovery`. Bu adres yalnızca o akışlara yönlendirir.
 */
export default async function OnboardingPage() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  redirect(session ? "/dashboard/discovery" : "/login");
}
