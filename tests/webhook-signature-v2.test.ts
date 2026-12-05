import { randomBytes, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Webhook imza v2 + v1 tekrar koruması.
 * Varsayılan arka uç PGlite; aynı dosya izole PostgreSQL'de de koşturulur
 * (ABYS_DB_BACKEND=postgres, ABYS_DATABASE_URL, ABYS_ALLOW_TEST_POSTGRES=1).
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-webhook-v2-${process.pid}-${randomUUID()}`);
process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("hex");

type Route = typeof import("../src/app/api/webhook/[orgId]/route");
type Hooks = typeof import("../src/lib/integrations/webhook");
type Client = typeof import("../src/lib/db/client");

let client: Client;
let hooks: Hooks;
let route: Route;

async function load() {
  client = await import("../src/lib/db/client");
  hooks = await import("../src/lib/integrations/webhook");
  route = await import("../src/app/api/webhook/[orgId]/route");
}

const RUN = randomBytes(4).toString("hex");
const ORG_A = `wh-a-${RUN}`;
const ORG_B = `wh-b-${RUN}`;
const secrets: Record<string, string> = {};

type Sig = "v1" | "v2";
function send(orgId: string, body: string, opts: { key: string; ts?: string; sig?: Sig; header?: string }) {
  const ts = opts.ts ?? String(Date.now());
  const secret = secrets[orgId];
  const header =
    opts.header ??
    (opts.sig === "v1" ? hooks.signPayload(secret, ts, body) : hooks.signatureHeaderV2(secret, ts, opts.key, body));
  return route.POST(
    new NextRequest(`http://localhost/api/webhook/${orgId}`, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-abys-timestamp": ts,
        "x-abys-idempotency-key": opts.key,
        "x-abys-signature": header,
      },
    }),
    { params: Promise.resolve({ orgId }) }
  );
}

async function json(res: Response) {
  return (await res.json()) as { ok?: boolean; duplicate?: boolean; replay?: boolean; datasetId?: string; reason?: string };
}

async function datasets(orgId: string): Promise<number> {
  const r = await client.getDb().query<{ n: number }>(
    "SELECT count(*)::int AS n FROM datasets WHERE org_id = $1 AND ingested_by = 'webhook'",
    [orgId]
  );
  return r.rows[0].n;
}

async function replayAudits(orgId: string): Promise<number> {
  const r = await client.getDb().query<{ n: number }>(
    "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'webhook_replay_blocked'",
    [orgId]
  );
  return r.rows[0].n;
}

const body = (label: string, value: number) => JSON.stringify({ source: "erp", payload: `${label}: ${value}` });

beforeAll(async () => {
  await load();
  await client.migrate();
  for (const id of [ORG_A, ORG_B]) {
    await client.getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [id]);
    secrets[id] = await hooks.ensureSecret(id);
  }
});

afterAll(async () => {
  await client.getDb().close();
});

describe("imza sürümleri", () => {
  it("0. webhook sırrı DB'de AES-256-GCM envelope olarak saklanır ve anahtar yoksa fail-closed", async () => {
    const row = await client.getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [ORG_A]
    );
    expect(row.rows[0].secret.startsWith("enc:v1:")).toBe(true);
    expect(row.rows[0].secret).not.toBe(secrets[ORG_A]);
    expect(await hooks.ensureSecret(ORG_A)).toBe(secrets[ORG_A]);

    const encryptionKey = process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY!;
    delete process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY;
    await expect(hooks.ensureSecret(ORG_A)).rejects.toBeInstanceOf(hooks.WebhookSecretStorageError);
    process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    await expect(hooks.ensureSecret(ORG_A)).rejects.toBeInstanceOf(hooks.WebhookSecretStorageError);
    process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = encryptionKey;
  });

  it("legacy migration-8 plaintext secrets are encrypted on first access", async () => {
    const legacyOrg = `wh-legacy-${randomBytes(6).toString("hex")}`;
    const legacySecret = randomBytes(32).toString("hex");
    await client.getDb().query(
      "INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')",
      [legacyOrg]
    );
    await client.getDb().query(
      "INSERT INTO webhook_secrets (org_id, secret) VALUES ($1, $2)",
      [legacyOrg, legacySecret]
    );

    expect(await hooks.ensureSecret(legacyOrg)).toBe(legacySecret);
    const stored = await client.getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [legacyOrg]
    );
    expect(stored.rows[0].secret.startsWith("enc:v1:")).toBe(true);
    expect(stored.rows[0].secret).not.toBe(legacySecret);
    expect(await hooks.ensureSecret(legacyOrg)).toBe(legacySecret);
  });

  it("1. geçerli v1 isteği işlenir ve sürümü kalıcı metriğe yazılır", async () => {
    const res = await send(ORG_A, body("Ciro", 1), { key: "v1-ok", sig: "v1" });
    expect(res.status).toBe(200);
    expect((await json(res)).datasetId).toBeTruthy();
    const row = await client.getDb().query<{ reason: string }>(
      "SELECT reason FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key = 'v1-ok'",
      [ORG_A]
    );
    expect(row.rows[0].reason).toBe("sig:v1");
  });

  it("2. geçerli v2 isteği işlenir", async () => {
    const res = await send(ORG_A, body("Ciro", 2), { key: "v2-ok", sig: "v2" });
    expect(res.status).toBe(200);
    expect((await json(res)).datasetId).toBeTruthy();
    const usage = await hooks.webhookSignatureUsage(ORG_A);
    expect(usage.v1).toBeGreaterThanOrEqual(1);
    expect(usage.v2).toBeGreaterThanOrEqual(1);
  });

  it("3. aynı v1 imzası farklı anahtarla: 200 duplicate, yeni veri seti yok, denetime yazılır", async () => {
    const ts = String(Date.now());
    const b = body("Stok", 3);
    expect((await send(ORG_A, b, { key: "v1-orig", sig: "v1", ts })).status).toBe(200);
    const before = await datasets(ORG_A);
    const auditsBefore = await replayAudits(ORG_A);
    const replay = await send(ORG_A, b, { key: "v1-replay", sig: "v1", ts });
    expect(replay.status).toBe(200);
    expect(await json(replay)).toMatchObject({ ok: true, duplicate: true, replay: true });
    expect(await datasets(ORG_A)).toBe(before);
    expect(await replayAudits(ORG_A)).toBe(auditsBefore + 1);
    // Tekrar anahtarı tüketilmez (kayıt yazılmaz): anahtar zehirleme yok.
    const keyRow = await client.getDb().query("SELECT 1 FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key = 'v1-replay'", [ORG_A]);
    expect(keyRow.rows).toHaveLength(0);
    // Aynı özgün teslimatın tekrar seli tek denetim kaydı üretir.
    await send(ORG_A, b, { key: "v1-replay-2", sig: "v1", ts });
    expect(await replayAudits(ORG_A)).toBe(auditsBefore + 1);
  });

  it("4. v2 imzası başka bir idempotency anahtarıyla kullanılamaz (401)", async () => {
    const ts = String(Date.now());
    const b = body("Marj", 4);
    const header = hooks.signatureHeaderV2(secrets[ORG_A], ts, "v2-orig", b);
    expect((await send(ORG_A, b, { key: "v2-orig", ts, header })).status).toBe(200);
    const before = await datasets(ORG_A);
    const replay = await send(ORG_A, b, { key: "v2-other", ts, header });
    expect(replay.status).toBe(401);
    expect((await json(replay)).reason).toBe("imza_gecersiz");
    expect(await datasets(ORG_A)).toBe(before);
  });

  it("5. süresi geçmiş zaman damgası v1 ve v2'de reddedilir", async () => {
    const old = String(Date.now() - 6 * 60 * 1000);
    for (const sig of ["v1", "v2"] as const) {
      const res = await send(ORG_A, body("Eski", 5), { key: `old-${sig}`, sig, ts: old });
      expect(res.status).toBe(401);
      expect((await json(res)).reason).toBe("zaman_penceresi_disi");
    }
  });

  it("6. geçersiz imza, desteklenmeyen sürüm ve v2 alan kuralları reddedilir, hiçbir şey yazılmaz", async () => {
    const before = await datasets(ORG_A);
    const b = body("Sahte", 6);
    expect((await json(await send(ORG_A, b, { key: "bad-v1", header: "0".repeat(64) }))).reason).toBe("imza_gecersiz");
    expect((await json(await send(ORG_A, b, { key: "bad-v2", header: `v2=${"0".repeat(64)}` }))).reason).toBe("imza_gecersiz");
    expect((await json(await send(ORG_A, b, { key: "bad-v3", header: `v3=${"0".repeat(64)}` }))).reason).toBe(
      "imza_surumu_desteklenmiyor"
    );
    // v2'de "." içeren anahtar alan sınırını kaydırabileceğinden reddedilir.
    expect((await json(await send(ORG_A, b, { key: "a.b", sig: "v2" }))).reason).toBe("idempotency_gecersiz");
    expect(await datasets(ORG_A)).toBe(before);
    const keys = await client.getDb().query(
      "SELECT 1 FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key IN ('bad-v1','bad-v2','bad-v3','a.b')",
      [ORG_A]
    );
    expect(keys.rows).toHaveLength(0);
  });

  it("6b. imza ham gövde üzerinden: aynı JSON'un farklı biçimlendirmesi geçersizdir", async () => {
    const ts = String(Date.now());
    const raw = '{"source":"erp","payload":"Ham: 1"}';
    const header = hooks.signatureHeaderV2(secrets[ORG_A], ts, "raw-1", raw);
    const reformatted = JSON.stringify(JSON.parse(raw), null, 2);
    expect((await send(ORG_A, reformatted, { key: "raw-1", ts, header })).status).toBe(401);
    expect((await send(ORG_A, raw, { key: "raw-1", ts, header })).status).toBe(200);
  });
});

describe("v1 tekrar koruması: eşzamanlılık, kalıcılık, izolasyon", () => {
  it("7. aynı v1 imzası eşzamanlı farklı anahtarlarla: yalnızca biri işlenir", async () => {
    const ts = String(Date.now());
    const b = body("Eşzamanlı", 7);
    const before = await datasets(ORG_A);
    const results = await Promise.all(
      ["c-1", "c-2", "c-3"].map((key) => send(ORG_A, b, { key, sig: "v1", ts }).then(json))
    );
    expect(results.filter((r) => r.datasetId)).toHaveLength(1);
    expect(results.filter((r) => r.duplicate)).toHaveLength(2);
    expect(await datasets(ORG_A)).toBe(before + 1);
  });

  it("8. yeniden başlatmadan sonra koruma sürer (bellek değil, kalıcı teslimat kaydı)", async () => {
    const ts = String(Date.now());
    const b = body("Kalıcı", 8);
    expect((await send(ORG_A, b, { key: "r-orig", sig: "v1", ts })).status).toBe(200);
    // Süreç yeniden başlatma benzetimi: bağlantı kapatılır, tüm modüller (kilit ve
    // önbellek durumu dahil) yeniden yüklenir, veritabanı yeniden açılır.
    await client.getDb().close();
    const g = globalThis as unknown as Record<string, unknown>;
    for (const name of ["__abysDb", "__abysDbReady", "__abysDbMigratedCount", "__abysDbPendingMigrations"]) {
      delete g[name];
    }
    vi.resetModules();
    await load();
    await client.migrate();
    const before = await datasets(ORG_A);
    const replay = await send(ORG_A, b, { key: "r-after-restart", sig: "v1", ts });
    expect(await json(replay)).toMatchObject({ duplicate: true, replay: true });
    expect(await datasets(ORG_A)).toBe(before);
  });

  it("9. tenant izolasyonu: bir kurumdaki imza kaydı diğer kurumda tekrar sayılmaz", async () => {
    // Aynı şifreli envelope iki tenant'a kopyalanırsa aynı plaintext çözülür;
    // bu, tenant tekrar kayıtlarının birbirine karışmadığını sınar.
    const encryptedA = await client.getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [ORG_A]
    );
    await client.getDb().query("UPDATE webhook_secrets SET secret = $2 WHERE org_id = $1", [
      ORG_B,
      encryptedA.rows[0].secret,
    ]);
    secrets[ORG_B] = secrets[ORG_A];
    const ts = String(Date.now());
    const b = body("Kiracı", 9);
    expect((await send(ORG_A, b, { key: "t-a", sig: "v1", ts })).status).toBe(200);
    const beforeB = await datasets(ORG_B);
    const resB = await json(await send(ORG_B, b, { key: "t-b", sig: "v1", ts }));
    expect(resB.duplicate).toBeUndefined();
    expect(resB.datasetId).toBeTruthy();
    expect(await datasets(ORG_B)).toBe(beforeB + 1);
    // B'nin sırrı A'nınkinden farklıyken A'nın imzası B'de geçersizdir.
    secrets[ORG_B] = await hooks.rotateSecret(ORG_B);
    const header = hooks.signPayload(secrets[ORG_A], ts, b);
    expect((await send(ORG_B, b, { key: "t-b2", ts, header })).status).toBe(401);
  });

  it("10. birbirinden farklı iki meşru v1 teslimatı tekrar sayılmaz", async () => {
    const before = await datasets(ORG_A);
    const ts = String(Date.now());
    // Farklı gövde, aynı zaman damgası.
    expect((await json(await send(ORG_A, body("Satış", 10), { key: "l-1", sig: "v1", ts }))).datasetId).toBeTruthy();
    expect((await json(await send(ORG_A, body("Satış", 11), { key: "l-2", sig: "v1", ts }))).datasetId).toBeTruthy();
    // Aynı gövde, farklı zaman damgası (ayrı teslimat).
    expect((await json(await send(ORG_A, body("Satış", 10), { key: "l-3", sig: "v1", ts: String(Number(ts) + 1) }))).datasetId).toBeTruthy();
    expect(await datasets(ORG_A)).toBe(before + 3);
  });
});
