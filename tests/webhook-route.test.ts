import { randomBytes, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";

// İzole PGlite: ana veritabanına asla dokunulmaz.
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-webhook-route-test-${process.pid}-${randomUUID()}`);
process.env.ABYS_WEBHOOK_MAX_BYTES = "2048";
process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("hex");

const { getDb, migrate } = await import("../src/lib/db/client");
const { ensureSecret, signPayload } = await import("../src/lib/integrations/webhook");
const { POST } = await import("../src/app/api/webhook/[orgId]/route");

const orgId = randomBytes(8).toString("hex");
let secret = "";

function call(body: string, opts: { key: string; sig?: string; ts?: string; length?: string }) {
  const ts = opts.ts ?? String(Date.now());
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-abys-timestamp": ts,
    "x-abys-idempotency-key": opts.key,
    "x-abys-signature": opts.sig ?? signPayload(secret, ts, body),
  };
  if (opts.length) headers["content-length"] = opts.length;
  return POST(new NextRequest(`http://localhost/api/webhook/${orgId}`, { method: "POST", body, headers }), {
    params: Promise.resolve({ orgId }),
  });
}

async function deliveries() {
  const r = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM webhook_deliveries WHERE org_id = $1", [orgId]);
  return r.rows[0]!.n;
}

describe("P0.9 — webhook alımı", () => {
  beforeAll(async () => {
    await migrate();
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [orgId, "Webhook Org", "other"]);
    secret = await ensureSecret(orgId);
  });

  it("şifreleme anahtarı yoksa webhook 503 döner ve teslimat kaydı oluşturmaz", async () => {
    const before = await deliveries();
    const key = process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY;
    delete process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY;
    const response = await call(JSON.stringify({ payload: "Ciro: 5" }), { key: "k-no-encryption-key" });
    expect(response.status).toBe(503);
    expect(await deliveries()).toBe(before);
    process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = key;
  });

  it("imzası geçersiz istek idempotency anahtarını tüketmez; meşru teslimat sonra işlenir", async () => {
    const body = JSON.stringify({ source: "erp", payload: "Ciro: 100" });
    const bad = await call(body, { key: "k-poison", sig: "0".repeat(64) });
    expect(bad.status).toBe(401);
    expect(await deliveries()).toBe(0);
    const good = await call(body, { key: "k-poison" });
    expect(good.status).toBe(200);
    expect(((await good.json()) as { duplicate?: boolean }).duplicate).toBeUndefined();
  });

  it("bozuk JSON teslimatı 'işlendi' olarak işaretlenmez; düzeltilmiş tekrar kabul edilir", async () => {
    const before = await deliveries();
    const bad = await call("{not-json", { key: "k-json" });
    expect(bad.status).toBe(400);
    expect(await deliveries()).toBe(before);
    const fixed = await call(JSON.stringify({ payload: "Stok: 5" }), { key: "k-json" });
    expect(fixed.status).toBe(200);
  });

  it("aynı anahtarla ikinci teslimat idempotent döner ve dataset bağlanır", async () => {
    const body = JSON.stringify({ payload: "Marj: 12" });
    const first = (await (await call(body, { key: "k-dup" })).json()) as { datasetId: string };
    const second = (await (await call(body, { key: "k-dup" })).json()) as { duplicate?: boolean };
    expect(second.duplicate).toBe(true);
    const row = await getDb().query<{ dataset_id: string }>(
      "SELECT dataset_id FROM webhook_deliveries WHERE org_id = $1 AND idempotency_key = 'k-dup'",
      [orgId]
    );
    expect(row.rows[0]!.dataset_id).toBe(first.datasetId);
  });

  it("gövde sınırı: beyan edilen veya gerçek boyut aşılırsa 413", async () => {
    const big = JSON.stringify({ payload: "x".repeat(4096) });
    expect((await call(big, { key: "k-big1", length: String(big.length) })).status).toBe(413);
    expect((await call(big, { key: "k-big2" })).status).toBe(413);
  });

  it("reddedilen denemeler hız sınırını doldurmaz", async () => {
    const body = JSON.stringify({ payload: "Ciro: 1" });
    for (let i = 0; i < 65; i++) await call(body, { key: `spam-${i}`, sig: "f".repeat(64) });
    expect((await call(body, { key: "k-after-spam" })).status).toBe(200);
  });

  it("aynı anahtar işlenirken ikinci istek 'işlendi' değil 409 + Retry-After alır", async () => {
    // Claim var ama dataset henüz bağlanmamış (işlem sürüyor) durumu.
    await getDb().query(
      "INSERT INTO webhook_deliveries (id, org_id, idempotency_key, signature, payload_size, accepted) VALUES ($1, $2, $3, $4, 1, true)",
      [randomBytes(8).toString("hex"), orgId, "k-inflight", "x"]
    );
    const res = await call(JSON.stringify({ payload: "Ciro: 9" }), { key: "k-inflight" });
    expect(res.status).toBe(409);
    expect(res.headers.get("retry-after")).toBe("5");
  });

  it("Content-Length olmadan akışla gelen büyük gövde de 413 alır", async () => {
    const chunk = new TextEncoder().encode("x".repeat(1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 8) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const req = new NextRequest(`http://localhost/api/webhook/${orgId}`, {
      method: "POST",
      body: stream,
      headers: { "x-abys-idempotency-key": "k-stream" },
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    const res = await POST(req, { params: Promise.resolve({ orgId }) });
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(8);
  });
});
