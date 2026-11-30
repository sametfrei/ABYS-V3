import { NextResponse } from "next/server";
import { checkApiKeyRate } from "@/lib/rate-limit";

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
export function enforceAiRate(orgId: string, route: string): NextResponse | null {
  const verdict = checkApiKeyRate(`org:${orgId}`, `ai:${route}`, aiRateLimitPerMinute());
  if (verdict.allowed) return null;
  return NextResponse.json(
    { error: `AI istek sınırı aşıldı (kurum başına dakikada ${aiRateLimitPerMinute()}). ${verdict.retryAfterSec ?? 60} sn sonra tekrar deneyin.` },
    { status: 429, headers: { "Retry-After": String(verdict.retryAfterSec ?? 60) } }
  );
}
