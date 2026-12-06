import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedErrorFromCookies, permissionDenied, rateLimitText, apiErrorText } from "@/lib/api-i18n";
import { getLoggedProvider } from "@/lib/ai/instrumented";
import { checkApiKeyRate } from "@/lib/rate-limit";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { describeAiProviderConfig, withAiReachability } from "@/lib/operations/status";
import { logSafeServerError, sanitizeDiagnosticText } from "@/lib/server-diagnostics";

/**
 * POST — AI sağlayıcıya GERÇEK, küçük bir test isteği gönderir.
 *
 * - Yalnızca sentetik veri gönderilir; müşteri verisi prompt'a girmez.
 * - Sonuç model_runs'a kaydedilir (Operasyon ekranı bu kayıttan beslenir).
 * - Yapılandırılmamış sağlayıcıda istek atılmaz; durum dürüstçe raporlanır.
 * - Kurum başına dakikada 2 istek (maliyet ve kota koruması).
 * - Hata metni sağlayıcıdan gelen ayrıntıyı içerebileceği için kısaltılır;
 *   anahtar hiçbir yanıtta yer almaz.
 */
/** Hata metnindeki olası kimlik bilgilerini maskeler (Bearer değeri, uzun token benzeri diziler). */
function redactSecrets(text: string): string {
  return text
    .replace(/Bearer\s+\S+/gi, "Bearer [gizli]")
    .replace(/[A-Za-z0-9_\-]{32,}/g, "[gizli]");
}

export async function POST() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "run_analysis") && !hasPermission(session.role, "manage_users")) {
    return await permissionDenied("run_analysis");
  }

  const config = await withAiReachability(describeAiProviderConfig());
  if (config.deterministicOnly || !config.configured) {
    return NextResponse.json(
      { ok: false, state: "not_configured", policy: config.policy, issue: config.issue, issueCode: config.issueCode ?? null, issueParams: config.issueParams ?? {} },
      { status: 409 }
    );
  }

  const rate = checkApiKeyRate(session.orgId, "operations-ai-test", 2);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, state: "rate_limited", error: await rateLimitText(rate) },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } }
    );
  }

  const started = Date.now();
  try {
    const provider = await getLoggedProvider({ orgId: session.orgId, actor: session.displayName });
    const briefing = await provider.generateBriefing({
      roleLabel: "CEO",
      roleFocus: "Bağlantı testi",
      scenario:
        "SENTETİK BAĞLANTI TESTİ (gerçek müşteri verisi değil): Nakit 500.000 TL, " +
        "kısa vadeli yükümlülük 2.000.000 TL. Tek cümlelik durum, sorun ve aksiyon ver.",
    });
    const structured =
      typeof briefing?.status === "string" &&
      typeof briefing?.problem === "string" &&
      typeof briefing?.action === "string" &&
      briefing.status.trim().length > 0 &&
      briefing.action.trim().length > 0;
    const latencyMs = Date.now() - started;
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.displayName,
      type: "ai_connection_test",
      summary: `AI bağlantı testi: ${provider.id} (${config.policy}) ${structured ? "başarılı" : "geçersiz çıktı"}, ${latencyMs} ms`,
      detail: provider.id,
    }).catch(() => {});
    return NextResponse.json({
      ok: structured,
      state: structured ? "ok" : "invalid_output",
      provider: provider.id,
      policy: config.policy,
      latencyMs,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    // Sağlayıcı teşhisi yalnızca kurulum yöneticisine (manage_users) maskeli ve sınırlı döner;
    // diğer yetkili roller (run_analysis) sabit yerelleştirilmiş metin alır. Ham nesne günlüğe yazılmaz.
    logSafeServerError("operations/ai-test", error);
    const message = hasPermission(session.role, "manage_users") && error instanceof Error
      ? sanitizeDiagnosticText(redactSecrets(error.message), 240)
      : await apiErrorText("api.err.aiProviderFailed");
    return NextResponse.json(
      {
        ok: false,
        state: "error",
        policy: config.policy,
        latencyMs: Date.now() - started,
        error: message,
      },
      { status: 502 }
    );
  }
}
