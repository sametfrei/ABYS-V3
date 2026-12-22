import { bindRequestOrg } from "@/lib/db/org-scope";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { getDb, migrate } from "@/lib/db/client";

/**
 * İmzalı webhook güvenliği (Faz 7, master plan md.16).
 *
 * Katmanlar (hepsi zorunlu):
 *  1. Kurum başına gizli anahtar (webhook_secrets)
 *  2. HMAC-SHA256 imza, timing-safe karşılaştırma:
 *     - v2 (yeni kurulumlar): `X-ABYS-Signature: v2=<hex>`,
 *       hex = HMAC(secret, "v2.<timestamp>.<idempotencyKey>.<rawBody>") — anahtar imzalıdır,
 *       imza başka bir idempotency anahtarıyla kullanılamaz.
 *     - v1 (geriye uyum): düz hex, HMAC(secret, "<timestamp>.<rawBody>"). Anahtar imzalı
 *       olmadığından aynı imzanın başka anahtarla tekrarı, kalıcı teslimat kaydındaki
 *       imza üzerinden (kurum kilidi altında) "zaten işlendi" sayılır.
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

/** v1 imzası (geriye uyum): HMAC(secret, "<timestamp>.<rawBody>") hex. */
export function signPayload(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export const WEBHOOK_SIGNATURE_V2_PREFIX = "v2=";

/**
 * v2 imzası: HMAC(secret, "v2.<timestamp>.<idempotencyKey>.<rawBody>") hex; başlık değeri
 * `v2=<hex>`. Alanlar "." ile ayrıldığından v2'de zaman damgası yalnızca rakam, anahtar
 * "." içermez (bkz. verifyWebhook) — alan sınırı kaydırılarak imza yeniden kullanılamaz.
 */
export function signPayloadV2(secret: string, timestamp: string, idempotencyKey: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`v2.${timestamp}.${idempotencyKey}.${rawBody}`).digest("hex");
}

/** Gönderen için hazır başlık değeri: `v2=<hex>`. */
export function signatureHeaderV2(secret: string, timestamp: string, idempotencyKey: string, rawBody: string): string {
  return WEBHOOK_SIGNATURE_V2_PREFIX + signPayloadV2(secret, timestamp, idempotencyKey, rawBody);
}

export type WebhookSignatureVersion = 1 | 2;

/** Başlığı sürüme ayırır: `v2=` önekli → v2; başka bir `vN=` öneki → desteklenmiyor; diğerleri v1. */
export function parseSignatureHeader(
  header: string
): { version: WebhookSignatureVersion; value: string } | { version: null } {
  if (header.startsWith(WEBHOOK_SIGNATURE_V2_PREFIX)) {
    return { version: 2, value: header.slice(WEBHOOK_SIGNATURE_V2_PREFIX.length) };
  }
  if (/^v\d+=/i.test(header)) return { version: null };
  return { version: 1, value: header };
}

function safeEqualHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

const V2_TIMESTAMP = /^\d{1,16}$/;
const V2_IDEMPOTENCY_KEY = /^[A-Za-z0-9_:-]{1,200}$/;

const WEBHOOK_SECRET_ENVELOPE = "enc:v1:";
const WEBHOOK_SECRET_KEY_ENV = "ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY";

export class WebhookSecretStorageError extends Error {
  readonly code = "WEBHOOK_SECRET_STORAGE_UNAVAILABLE";

  constructor(message = "Webhook secret encryption key is missing or invalid.") {
    super(message);
    this.name = "WebhookSecretStorageError";
  }
}

/** Anahtar tam 32 baytlık hex olmalı (64 hexadecimal karakter). */
function webhookSecretEncryptionKey(env: Record<string, string | undefined> = process.env): Buffer {
  const value = env[WEBHOOK_SECRET_KEY_ENV]?.trim() ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new WebhookSecretStorageError();
  return Buffer.from(value, "hex");
}

function encryptWebhookSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return WEBHOOK_SECRET_ENVELOPE + Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

function decryptWebhookSecret(envelope: string, key: Buffer): string {
  if (!envelope.startsWith(WEBHOOK_SECRET_ENVELOPE)) {
    throw new WebhookSecretStorageError("Stored webhook secret format is invalid.");
  }
  try {
    const packed = Buffer.from(envelope.slice(WEBHOOK_SECRET_ENVELOPE.length), "base64url");
    if (packed.length < 29) throw new Error("short envelope");
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new WebhookSecretStorageError("Stored webhook secret cannot be decrypted; verify the master encryption key.");
  }
}

async function readOrUpgradeStoredSecret(
  stored: string,
  key: Buffer,
  tx: { query: <T = unknown>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }> },
  orgId: string
): Promise<string> {
  if (stored.startsWith(WEBHOOK_SECRET_ENVELOPE)) return decryptWebhookSecret(stored, key);
  await tx.query(
    "UPDATE webhook_secrets SET secret = $2 WHERE org_id = $1 AND secret = $3",
    [orgId, encryptWebhookSecret(stored, key), stored]
  );
  return stored;
}

/**
 * Kurumun webhook sırrını döner; yoksa şifreli olarak üretir.
 * Migration 8'den kalma düz metin sır, ilk kullanımda compare-and-set ile şifrelenir.
 */
export async function ensureSecret(orgId: string): Promise<string> {
  const key = webhookSecretEncryptionKey();
  await migrate();
  return getDb().transaction(async (tx) => {
    const existing = await tx.query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1 FOR UPDATE",
      [orgId]
    );
    if (existing.rows[0]) return readOrUpgradeStoredSecret(existing.rows[0].secret, key, tx, orgId);

    const secret = randomBytes(32).toString("hex");
    const inserted = await tx.query<{ secret: string }>(
      "INSERT INTO webhook_secrets (org_id, secret) VALUES ($1, $2) ON CONFLICT (org_id) DO NOTHING RETURNING secret",
      [orgId, encryptWebhookSecret(secret, key)]
    );
    if (inserted.rows[0]) return secret;

    const raced = await tx.query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1 FOR UPDATE",
      [orgId]
    );
    if (!raced.rows[0]) throw new WebhookSecretStorageError("Webhook secret could not be initialized.");
    return readOrUpgradeStoredSecret(raced.rows[0].secret, key, tx, orgId);
  });
}

export async function rotateSecret(orgId: string): Promise<string> {
  const key = webhookSecretEncryptionKey();
  await migrate();
  const secret = randomBytes(32).toString("hex");
  await getDb().query(
    "INSERT INTO webhook_secrets (org_id, secret, rotated_at) VALUES ($1, $2, now()) " +
      "ON CONFLICT (org_id) DO UPDATE SET secret = $2, rotated_at = now()",
    [orgId, encryptWebhookSecret(secret, key)]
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
  | "idempotency_gecersiz"
  | "imza_surumu_desteklenmiyor"
  | "hiz_siniri";

export interface VerifyResult {
  ok: boolean;
  reason?: VerifyFailure;
  message?: string;
  /** Doğrulanan imza sürümü (yalnızca ok=true iken). */
  signatureVersion?: WebhookSignatureVersion;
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

  const parsed = parseSignatureHeader(params.signature);
  if (parsed.version === null) {
    return { ok: false, reason: "imza_surumu_desteklenmiyor", message: "Desteklenmeyen imza sürümü (v2= veya v1 hex)." };
  }
  if (parsed.version === 2) {
    if (!V2_TIMESTAMP.test(params.timestamp)) {
      return { ok: false, reason: "zaman_damgasi_gecersiz", message: "v2 imzasında zaman damgası yalnızca rakam (epoch ms) olmalı." };
    }
    if (!V2_IDEMPOTENCY_KEY.test(params.idempotencyKey)) {
      return {
        ok: false,
        reason: "idempotency_gecersiz",
        message: "v2 imzasında idempotency anahtarı 1–200 karakter; yalnızca harf, rakam, _ : - içerebilir.",
      };
    }
  }
  const key = webhookSecretEncryptionKey();
  const stored = await db.transaction(async (tx) => {
    const row = await tx.query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1 FOR UPDATE",
      [params.orgId]
    );
    if (!row.rows[0]) return null;
    return readOrUpgradeStoredSecret(row.rows[0].secret, key, tx, params.orgId);
  });
  if (!stored) {
    return { ok: false, reason: "org_bulunamadi", message: "Bu kurum için webhook yapılandırılmamış." };
  }
  const expected =
    parsed.version === 2
      ? signPayloadV2(stored, params.timestamp, params.idempotencyKey, params.rawBody)
      : signPayload(stored, params.timestamp, params.rawBody);
  if (!safeEqualHex(expected, parsed.value)) {
    return { ok: false, reason: "imza_gecersiz", message: "İmza doğrulanamadı." };
  }
  bindRequestOrg(params.orgId);

  // Hız sınırı — son 1 dakikadaki teslimat sayısı
  const recent = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM webhook_deliveries
     WHERE org_id = $1 AND accepted = true AND created_at > now() - interval '1 minute'`,
    [params.orgId]
  );
  if ((recent.rows[0]?.n ?? 0) >= RATE_LIMIT_PER_MINUTE) {
    return { ok: false, reason: "hiz_siniri", message: `Hız sınırı aşıldı (dakikada ${RATE_LIMIT_PER_MINUTE}).` };
  }

  return { ok: true, signatureVersion: parsed.version };
}

/** Kabul edilen teslimat kaydında imza sürümü `reason` sütununda tutulur (kalıcı metrik). */
export const SIGNATURE_VERSION_REASON: Record<WebhookSignatureVersion, string> = { 1: "sig:v1", 2: "sig:v2" };

/**
 * v1 imza tekrarı penceresi: zaman damgası ±5 dk kabul edildiğinden aynı imzanın
 * geçerli kalabileceği en uzun süre 10 dk'dır; sınır payıyla 15 dk geriye bakılır.
 */
const V1_REPLAY_LOOKBACK_MINUTES = 15;

/**
 * v1 tekrarı: aynı kurumda aynı v1 imzasıyla (= aynı zaman damgası + aynı gövde),
 * BAŞKA bir idempotency anahtarı altında daha önce kabul edilmiş teslimat. Kayıt
 * webhook_deliveries'te kalıcıdır (süreç yeniden başlasa da korunur) ve kuruma bağlıdır.
 * Çağıran, kontrol + claim yazımını kurum kilidi altında yapmalıdır.
 */
export async function findAcceptedV1Replay(
  orgId: string,
  signature: string,
  idempotencyKey: string
): Promise<{ idempotencyKey: string; datasetId: string | null } | null> {
  const r = await getDb().query<{ idempotency_key: string; dataset_id: string | null }>(
    `SELECT idempotency_key, dataset_id FROM webhook_deliveries
      WHERE org_id = $1 AND signature = $2 AND accepted = true AND idempotency_key <> $3
        AND created_at > now() - ($4::int * interval '1 minute')
      ORDER BY created_at ASC LIMIT 1`,
    [orgId, signature, idempotencyKey, V1_REPLAY_LOOKBACK_MINUTES]
  );
  const row = r.rows[0];
  return row ? { idempotencyKey: row.idempotency_key, datasetId: row.dataset_id } : null;
}

/** Son `days` gündeki kabul edilmiş teslimatların imza sürümü dağılımı (geçiş takibi). */
export async function webhookSignatureUsage(orgId: string, days = 30): Promise<{ v1: number; v2: number; unknown: number }> {
  const r = await getDb().query<{ v1: number; v2: number; unknown: number }>(
    `SELECT count(*) FILTER (WHERE reason = 'sig:v1')::int AS v1,
            count(*) FILTER (WHERE reason = 'sig:v2')::int AS v2,
            count(*) FILTER (WHERE reason IS NULL OR reason NOT IN ('sig:v1', 'sig:v2'))::int AS unknown
       FROM webhook_deliveries
      WHERE org_id = $1 AND accepted = true AND created_at > now() - ($2::int * interval '1 day')`,
    [orgId, days]
  );
  return r.rows[0] ?? { v1: 0, v2: 0, unknown: 0 };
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
