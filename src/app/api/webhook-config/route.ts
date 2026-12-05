import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb, migrate } from "@/lib/db/client";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { ensureSecret, rotateSecret, webhookSignatureUsage, WebhookSecretStorageError } from "@/lib/integrations/webhook";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedErrorFromCookies } from "@/lib/api-i18n";

/**
 * Webhook yapılandırması (uç URL + gizli anahtar). ingest_data izni gerekir.
 * Gizli anahtar yalnızca yetkili kullanıcıya gösterilir; her görüntüleme
 * denetime yazılır.
 */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }

  let secret: string;
  try {
    secret = await ensureSecret(session.orgId);
  } catch (error) {
    if (error instanceof WebhookSecretStorageError) {
      return NextResponse.json({ error: "Webhook secret encryption is not configured.", code: error.code }, { status: 503 });
    }
    throw error;
  }
  await migrate();
  const stats = await getDb().query<{ n: number; accepted: number }>(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE accepted)::int AS accepted
     FROM webhook_deliveries WHERE org_id = $1`,
    [session.orgId]
  );

  const signatureUsage = await webhookSignatureUsage(session.orgId, 30);
  await recordAuditEvent({
    orgId: session.orgId,
    actor: session.displayName,
    type: "webhook_secret_viewed",
    summary: "Webhook yapılandırma sırrı görüntülendi",
  });

  return NextResponse.json({
    url: `/api/webhook/${session.orgId}`,
    secret,
    // Yeni kurulumlar v2 kullanır: idempotency anahtarı imzalıdır.
    signatureVersion: 2,
    headers: {
      "X-ABYS-Signature": "v2=<hex>; hex = HMAC-SHA256(secret, `v2.${timestamp}.${idempotencyKey}.${rawBody}`)",
      "X-ABYS-Timestamp": "epoch ms, yalnızca rakam (±5 dk pencere)",
      "X-ABYS-Idempotency-Key": "benzersiz teslimat anahtarı; 1–200 karakter, harf/rakam/_ : - (nokta yok)",
    },
    legacy: {
      // v1 geçiş dönemince kabul edilir; aynı v1 imzasının başka anahtarla tekrarı işlenmez.
      signatureVersion: 1,
      status: "accepted_deprecated",
      "X-ABYS-Signature": "HMAC-SHA256(secret, `${timestamp}.${rawBody}`) hex",
    },
    deliveries: { total: stats.rows[0]?.n ?? 0, accepted: stats.rows[0]?.accepted ?? 0 },
    // Son 30 gün kabul edilen teslimatların imza sürümü (unknown: sürüm kaydı öncesi teslimatlar).
    signatureUsage,
  });
}

/** Gizli anahtarı döndürür (rotasyon). */
export async function POST() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }
  let secret: string;
  try {
    secret = await rotateSecret(session.orgId);
  } catch (error) {
    if (error instanceof WebhookSecretStorageError) {
      return NextResponse.json({ error: "Webhook secret encryption is not configured.", code: error.code }, { status: 503 });
    }
    throw error;
  }
  await recordAuditEvent({
    orgId: session.orgId,
    actor: session.displayName,
    type: "webhook_secret_rotated",
    summary: "Webhook gizli anahtarı yenilendi",
  });
  return NextResponse.json({ secret });
}
