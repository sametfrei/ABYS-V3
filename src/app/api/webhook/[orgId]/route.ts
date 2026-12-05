import { NextRequest, NextResponse } from "next/server";
import { getDb, migrate } from "@/lib/db/client";
import {
  attachDeliveryDataset,
  deliveryInFlight,
  findAcceptedV1Replay,
  SIGNATURE_VERSION_REASON,
  readBodyCapped,
  recordDelivery,
  reclaimStaleDelivery,
  releaseDelivery,
  verifyWebhook,
  WebhookSecretStorageError,
  webhookMaxBytes,
} from "@/lib/integrations/webhook";
import { insertDataset } from "@/lib/db/repos/data";
import { parseKpis } from "@/lib/kpi";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedError } from "@/lib/api-i18n";
import { withOrgLock } from "@/lib/db/org-lock";

/**
 * İmzalı webhook alım ucu (master plan md.16).
 * POST /api/webhook/<orgId>
 *
 * Zorunlu başlıklar:
 *   X-ABYS-Signature        v2=<hex>, hex = HMAC-SHA256(secret, "v2.<timestamp>.<idempotencyKey>.<rawBody>")
 *                           (geriye uyum: v1 düz hex = HMAC-SHA256(secret, "<timestamp>.<rawBody>"))
 *   X-ABYS-Timestamp        epoch ms (±5 dk pencere)
 *   X-ABYS-Idempotency-Key  benzersiz teslimat anahtarı
 *
 * Kabul edilen gövde: { source: string, payload: string | object }
 * Ham girdi KORUNUR (veri soyu), KPI'lar ayıklanır, denetim olayı yazılır.
 * Bu uç OTURUM GEREKTİRMEZ (makineler çağırır) — güvenlik tamamen imzaya
 * dayanır; org kimliği URL'den gelir ama işlem yalnızca imza doğrularsa yapılır.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await ctx.params;
  const maxBytes = webhookMaxBytes();
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return NextResponse.json({ error: "Gövde çok büyük.", reason: "govde_buyuk" }, { status: 413 });
  }
  const rawBody = await readBodyCapped(req, maxBytes);
  if (rawBody === null) {
    return NextResponse.json({ error: "Gövde çok büyük.", reason: "govde_buyuk" }, { status: 413 });
  }

  const signature = req.headers.get("x-abys-signature");
  const timestamp = req.headers.get("x-abys-timestamp");
  const idempotencyKey = req.headers.get("x-abys-idempotency-key");

  let verdict: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    verdict = await verifyWebhook({ orgId, signature, timestamp, idempotencyKey, rawBody });
  } catch (error) {
    if (error instanceof WebhookSecretStorageError) {
      return NextResponse.json(
        { error: "Webhook secret encryption is not configured; ask the operator to configure ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY.", code: error.code },
        { status: 503 }
      );
    }
    throw error;
  }

  if (!verdict.ok) {
    // P0.9: reddedilen denemeler teslimat tablosuna YAZILMAZ (anahtar zehirleme ve
    // hız sınırı DoS'u önlenir). Yalnızca gerekçe günlüğe düşer; gövde yazılmaz.
    console.warn(`[webhook] reddedildi: ${verdict.reason}`);
    const status = verdict.reason === "hiz_siniri" ? 429 : verdict.reason === "org_bulunamadi" ? 404 : 401;
    return NextResponse.json({ error: verdict.message, reason: verdict.reason }, { status });
  }

  // Gövde, teslimat "işlendi" olarak işaretlenmeden ÖNCE doğrulanır.
  let body: { source?: string; payload?: unknown };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return localizedError(req, "api.webhook.invalidJson", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return localizedError(req, "api.webhook.invalidJson", 400);
  }

  const payloadText =
    typeof body.payload === "string" ? body.payload : JSON.stringify(body.payload ?? {}, null, 2);
  if (!payloadText.trim()) {
    return localizedError(req, "api.webhook.emptyPayload", 400);
  }

  const signatureVersion = verdict.signatureVersion ?? 1;
  // İmza geçerli — v1 tekrar denetimi ve teslimat claim'i kurum kilidi altında atomiktir:
  // aynı v1 imzasının eşzamanlı iki tekrarından yalnızca biri claim alır, diğeri onu görür.
  const claim = await withOrgLock(orgId, "webhook-delivery", async () => {
    if (signatureVersion === 1) {
      const original = await findAcceptedV1Replay(orgId, signature!, idempotencyKey!);
      if (original) return { kind: "replay" as const, original };
    }
    const recorded = await recordDelivery({
      orgId,
      idempotencyKey: idempotencyKey!,
      signature: signature!,
      payloadSize: rawBody.length,
      accepted: true,
      reason: SIGNATURE_VERSION_REASON[signatureVersion],
    });
    return { kind: "claimed" as const, duplicate: recorded.duplicate };
  });

  if (claim.kind === "replay") {
    // Aynı v1 imzası (aynı zaman damgası + gövde) başka bir anahtarla daha önce kabul
    // edildi: yeni veri seti/KPI yazılmaz; gönderene "zaten işlendi" döner.
    console.warn("[webhook] v1 imza tekrarı farklı idempotency anahtarıyla engellendi");
    await recordReplayAudit(orgId, idempotencyKey!, claim.original).catch((err) =>
      console.warn(`[webhook] tekrar denetim kaydı yazılamadı: ${err instanceof Error ? err.name : "hata"}`)
    );
    return NextResponse.json({
      ok: true,
      duplicate: true,
      replay: true,
      message: "Bu teslimat zaten işlendi (aynı v1 imzası başka bir idempotency anahtarıyla kabul edilmişti).",
    });
  }
  const dup = claim;
  if (dup.duplicate) {
    // Aynı anahtarlı teslimat hâlâ işleniyorsa "işlendi" denmez. Claim TTL'den eskiyse
    // (işlem çökmüş) tek UPDATE ile atomik yeniden sahiplenilir; kazanan işler.
    if (await deliveryInFlight(orgId, idempotencyKey!)) {
      const reclaimed = await reclaimStaleDelivery({
        orgId,
        idempotencyKey: idempotencyKey!,
        signature: signature!,
        payloadSize: rawBody.length,
      });
      if (!reclaimed) {
        return NextResponse.json(
          { error: "Bu teslimat şu an işleniyor; kısa süre sonra yeniden deneyin.", reason: "isleniyor" },
          { status: 409, headers: { "Retry-After": "5" } }
        );
      }
    } else {
      return NextResponse.json({ ok: true, duplicate: true, message: "Bu teslimat zaten işlendi (idempotent)." });
    }
  }

  try {
    return await ingestDelivery(orgId, idempotencyKey!, body, payloadText);
  } catch (err) {
    // İşleme yarıda kaldıysa anahtar serbest bırakılır; gönderen yeniden deneyebilir.
    await releaseDelivery(orgId, idempotencyKey!).catch(() => {});
    throw err;
  }
}

/**
 * v1 tekrarını denetime yazar. Aynı özgün teslimat için pencere içinde tek kayıt
 * yazılır; imzalı tekrar seli audit zincirini şişirmez.
 */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, "\\$&");

async function recordReplayAudit(
  orgId: string,
  idempotencyKey: string,
  original: { idempotencyKey: string; datasetId: string | null }
) {
  const detail = JSON.stringify({
    signatureVersion: 1,
    idempotencyKey,
    originalIdempotencyKey: original.idempotencyKey,
    datasetId: original.datasetId,
  });
  const recent = await getDb().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE org_id = $1 AND type = 'webhook_replay_blocked'
        AND created_at > now() - interval '15 minutes' AND detail LIKE $2`,
    [orgId, `%${likeEscape(`"originalIdempotencyKey":${JSON.stringify(original.idempotencyKey)}`)}%`]
  );
  if ((recent.rows[0]?.n ?? 0) > 0) return;
  await recordAuditEvent({
    orgId,
    actor: "webhook",
    type: "webhook_replay_blocked",
    summary: "v1 webhook imzası farklı idempotency anahtarıyla tekrar gönderildi; işlenmedi",
    detail,
  });
}

async function ingestDelivery(
  orgId: string,
  idempotencyKey: string,
  body: { source?: unknown },
  payloadText: string
) {
  await migrate();
  const db = getDb();
  const org = await db.query<{ sector_id: string }>("SELECT sector_id FROM organizations WHERE id = $1", [orgId]);
  const sectorId = org.rows[0]?.sector_id ?? "other";

  const source = typeof body.source === "string" && body.source.trim() ? body.source.trim().slice(0, 200) : "webhook";
  // Ham girdi korunur + KPI ayıklama (deterministik)
  const kpis = parseKpis(payloadText).map((k) => ({ label: k.label, value: k.value }));
  const datasetId = await insertDataset({
    orgId,
    sectorId,
    sourceLabel: source,
    rawContent: payloadText,
    ingestedBy: "webhook",
    kpis,
  });

  // Dataset yazıldığı anda teslimata bağlanır; sonraki adımların hatası claim'i
  // geri aldırıp aynı verinin ikinci kez yazılmasına yol açmasın.
  await attachDeliveryDataset(orgId, idempotencyKey, datasetId);

  await recordAuditEvent({
    orgId,
    actor: "webhook",
    type: "data_ingested",
    summary: `Webhook verisi alındı: ${source} (${kpis.length} KPI)`,
    detail: datasetId,
  }).catch((err) => console.warn(`[webhook] denetim kaydı yazılamadı: ${err instanceof Error ? err.name : "hata"}`));

  return NextResponse.json({ ok: true, datasetId, kpiCount: kpis.length });
}
