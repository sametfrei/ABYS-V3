import { NextResponse } from "next/server";
import { checkApiKeyRate } from "@/lib/rate-limit";
import { apiErrorText } from "@/lib/api-i18n";

/**
 * Oturumlu AI çağrıları için kurum başına dakikalık sınır.
 *
 * Anonim sınır oturum varken uygulanmaz; bu sınır, oturum açmış bir
 * kullanıcının sağlayıcı kotasını/maliyetini tüketmesini engeller.
 * Varsayılan 30/dk; ABYS_AI_RATE_PER_MINUTE ile ayarlanır (1–600).
 */
export function aiRateLimitPerMinute(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.ABYS_AI_RATE_PER_MINUTE);
  if (!Number.isFinite(raw) || raw < 1) return 30;
  return Math.min(600, Math.floor(raw));
}

/** Sınır aşıldıysa 429 yanıtı, değilse null döner. */
export async function enforceAiRate(orgId: string, route: string): Promise<NextResponse | null> {
  const verdict = checkApiKeyRate(`org:${orgId}`, `ai:${route}`, aiRateLimitPerMinute());
  if (verdict.allowed) return null;
  return NextResponse.json(
    { error: await apiErrorText("api.rate.ai", { limit: aiRateLimitPerMinute(), retryAfterSec: verdict.retryAfterSec ?? 60 }) },
    { status: 429, headers: { "Retry-After": String(verdict.retryAfterSec ?? 60) } }
  );
}
