import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { getDb, migrate } from "@/lib/db/client";

/**
 * İmzalı webhook güvenliği (Faz 7, master plan md.16).
 *
 * Katmanlar (hepsi zorunlu):
 *  1. Kurum başına gizli anahtar (webhook_secrets)
 *  2. HMAC-SHA256 imza — gövde + zaman damgası üzerinden, timing-safe karşılaştırma
 *  3. Zaman penceresi — eski istekler reddedilir (replay saldırısına karşı)
 *  4. Idempotency anahtarı — aynı teslimat iki kez işlenmez (benzersiz indeks)
 *  5. Hız sınırı — kurum başına dakikalık teslimat tavanı
 * Yalnızca imzası doğrulanmış teslimatlar webhook_deliveries'e yazılır: imzasız
 * denemeler idempotency anahtarını "tüketemez" ve hız sınırını dolduramaz (P0.9).
 */

/** Gövde üst sınırı (bayt); `ABYS_WEBHOOK_MAX_BYTES` ile ayarlanır, varsayılan 1 MiB. */
export function webhookMaxBytes(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ABYS_WEBHOOK_MAX_BYTES);
  return Number.isFinite(n) && n >= 1024 && n <= 50 * 1024 * 1024 ? Math.floor(n) : 1024 * 1024;
}

const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000; // 5 dakika
const RATE_LIMIT_PER_MINUTE = 60;

export function signPayload(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/** Kurumun webhook sırrını döner; yoksa üretir. */
export async function ensureSecret(orgId: string): Promise<string> {
  await migrate();
  const db = getDb();
  const r = await db.query<{ secret: string }>("SELECT secret FROM webhook_secrets WHERE org_id = $1", [orgId]);
  if (r.rows[0]) return r.rows[0].secret;
  const secret = randomBytes(32).toString("hex");
  await db.query("INSERT INTO webhook_secrets (org_id, secret) VALUES ($1, $2)", [orgId, secret]);
  return secret;
}

export async function rotateSecret(orgId: string): Promise<string> {
  await migrate();
  const secret = randomBytes(32).toString("hex");
  await getDb().query(
    `INSERT INTO webhook_secrets (org_id, secret, rotated_at) VALUES ($1, $2, now())
     ON CONFLICT (org_id) DO UPDATE SET secret = $2, rotated_at = now()`,
    [orgId, secret]
  );
  return secret;
}

export type VerifyFailure =
  | "org_bulunamadi"
  | "imza_eksik"
  | "zaman_damgasi_eksik"
  | "zaman_damgasi_gecersiz"
  | "zaman_penceresi_disi"
  | "imza_gecersiz"
  | "idempotency_eksik"
  | "hiz_siniri";

export interface VerifyResult {
  ok: boolean;
  reason?: VerifyFailure;
  message?: string;
}

export async function verifyWebhook(params: {
  orgId: string;
  signature: string | null;
  timestamp: string | null;
  idempotencyKey: string | null;
  rawBody: string;
}): Promise<VerifyResult> {
  await migrate();
  const db = getDb();

  if (!params.signature) return { ok: false, reason: "imza_eksik", message: "X-ABYS-Signature başlığı gerekli." };
  if (!params.timestamp) return { ok: false, reason: "zaman_damgasi_eksik", message: "X-ABYS-Timestamp başlığı gerekli." };
  if (!params.idempotencyKey) {
    return { ok: false, reason: "idempotency_eksik", message: "X-ABYS-Idempotency-Key başlığı gerekli." };
  }

  const ts = Number(params.timestamp);
  if (!Number.isFinite(ts)) {
    return { ok: false, reason: "zaman_damgasi_gecersiz", message: "Zaman damgası sayısal olmalı (epoch ms)." };
  }
  if (Math.abs(Date.now() - ts) > TIMESTAMP_TOLERANCE_MS) {
    return {
      ok: false,
      reason: "zaman_penceresi_disi",
      message: "İstek zaman penceresi dışında (±5 dk) — replay koruması.",
    };
  }

  const secretRow = await db.query<{ secret: string }>("SELECT secret FROM webhook_secrets WHERE org_id = $1", [
    params.orgId,
  ]);
  if (!secretRow.rows[0]) {
    return { ok: false, reason: "org_bulunamadi", message: "Bu kurum için webhook yapılandırılmamış." };
  }

  const expected = signPayload(secretRow.rows[0].secret, params.timestamp, params.rawBody);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signature, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "imza_gecersiz", message: "İmza doğrulanamadı." };
  }

  // Hız sınırı — son 1 dakikadaki teslimat sayısı
  const recent = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM webhook_deliveries
     WHERE org_id = $1 AND accepted = true AND created_at > now() - interval '1 minute'`,
    [params.orgId]
  );
  if ((recent.rows[0]?.n ?? 0) >= RATE_LIMIT_PER_MINUTE) {
    return { ok: false, reason: "hiz_siniri", message: `Hız sınırı aşıldı (dakikada ${RATE_LIMIT_PER_MINUTE}).` };
  }

  return { ok: true };
}

/** Teslimat kaydı. Idempotency çakışması "zaten işlendi" olarak döner. */
export async function recordDelivery(params: {
  orgId: string;
  idempotencyKey: string;
  signature: string;
  payloadSize: number;
  accepted: boolean;
  reason?: string;
  datasetId?: string | null;
}): Promise<{ duplicate: boolean }> {
  await migrate();
  try {
    await getDb().query(
      `INSERT INTO webhook_deliveries (id, org_id, idempotency_key, signature, payload_size, accepted, reason, dataset_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        randomBytes(8).toString("hex"),
        params.orgId,
        params.idempotencyKey,
        params.signature,
        params.payloadSize,
        params.accepted,
        params.reason ?? null,
        params.datasetId ?? null,
      ]
    );
    return { duplicate: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("duplicate key") || msg.includes("unique")) return { duplicate: true };
    throw err;
  }
}

/** İşleme başarısız olursa teslimat kaydı geri alınır; gönderen yeniden deneyebilir. */
export async function releaseDelivery(orgId: string, idempotencyKey: string): Promise<void> {
  await getDb().query(
    "DELETE FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key = $2 AND dataset_id IS NULL",
    [orgId, idempotencyKey]
  );
}

export async function attachDeliveryDataset(orgId: string, idempotencyKey: string, datasetId: string): Promise<void> {
  await getDb().query(
    "UPDATE webhook_deliveries SET dataset_id = $3 WHERE org_id = $1 AND idempotency_key = $2",
    [orgId, idempotencyKey, datasetId]
  );
}

/**
 * Claim'in "terk edilmiş" sayılacağı süre (sn); `ABYS_WEBHOOK_CLAIM_TTL_SECONDS`,
 * varsayılan 300, sınır 30..3600. İşlem çökerse dataset_id NULL kalan claim bu
 * süreden sonra yeniden alınabilir (sonsuz 409 yok).
 */
export function webhookClaimTtlSeconds(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ABYS_WEBHOOK_CLAIM_TTL_SECONDS);
  if (!Number.isFinite(n) || env.ABYS_WEBHOOK_CLAIM_TTL_SECONDS === undefined || env.ABYS_WEBHOOK_CLAIM_TTL_SECONDS === "") return 300;
  return Math.min(3600, Math.max(30, Math.floor(n)));
}

/**
 * Bayat (TTL'i aşmış, dataset'e bağlanmamış) claim'i tek UPDATE ile atomik olarak
 * yeniden sahiplenir; eşzamanlı iki yeniden denemeden yalnızca biri satırı döndürür.
 */
export async function reclaimStaleDelivery(params: {
  orgId: string;
  idempotencyKey: string;
  signature: string;
  payloadSize: number;
  ttlSeconds?: number;
}): Promise<boolean> {
  const ttl = params.ttlSeconds ?? webhookClaimTtlSeconds();
  const r = await getDb().query<{ id: string }>(
    `UPDATE webhook_deliveries
        SET created_at = now(), signature = $3, payload_size = $4
      WHERE org_id = $1 AND idempotency_key = $2
        AND accepted = true AND dataset_id IS NULL
        AND created_at < now() - ($5::int * interval '1 second')
      RETURNING id`,
    [params.orgId, params.idempotencyKey, params.signature, params.payloadSize, ttl]
  );
  return r.rows.length > 0;
}

/** Aynı anahtarlı teslimat hâlâ işleniyor mu (claim var, dataset henüz bağlanmadı)? */
export async function deliveryInFlight(orgId: string, idempotencyKey: string): Promise<boolean> {
  const r = await getDb().query<{ dataset_id: string | null }>(
    "SELECT dataset_id FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key = $2 AND accepted = true",
    [orgId, idempotencyKey]
  );
  return r.rows.length > 0 && r.rows[0]!.dataset_id === null;
}

/**
 * Gövdeyi akış olarak okur; üst sınır aşılınca okumayı keser (chunked isteklerde
 * de belleğe sınırsız veri alınmaz). Sınır aşılırsa null döner.
 */
export async function readBodyCapped(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
