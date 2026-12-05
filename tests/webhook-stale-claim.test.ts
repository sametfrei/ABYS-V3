import { randomBytes, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-webhook-stale-${process.pid}-${randomUUID()}`);
process.env.ABYS_WEBHOOK_CLAIM_TTL_SECONDS = "60";
process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("hex");

const { getDb, migrate } = await import("../src/lib/db/client");
const { ensureSecret, signPayload, webhookClaimTtlSeconds } = await import("../src/lib/integrations/webhook");
const { POST } = await import("../src/app/api/webhook/[orgId]/route");

const orgId = randomBytes(8).toString("hex");
let secret = "";

function call(key: string, payload = "Ciro: 100") {
  const body = JSON.stringify({ source: "erp", payload });
  const ts = String(Date.now());
  return POST(
    new NextRequest(`http://localhost/api/webhook/${orgId}`, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-abys-timestamp": ts,
        "x-abys-idempotency-key": key,
        "x-abys-signature": signPayload(secret, ts, body),
      },
    }),
    { params: Promise.resolve({ orgId }) }
  );
}

/** Çökmüş işlem: claim yazılmış, dataset hiç bağlanmamış. */
async function seedClaim(key: string, ageSeconds: number) {
  await getDb().query(
    `INSERT INTO webhook_deliveries (id, org_id, idempotency_key, signature, payload_size, accepted, created_at)
     VALUES ($1, $2, $3, 'sig', 10, true, now() - ($4::int * interval '1 second'))`,
    [randomBytes(8).toString("hex"), orgId, key, ageSeconds]
  );
}

async function datasetCount() {
  return (await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM datasets WHERE org_id = $1", [orgId])).rows[0]!.n;
}

describe("webhook bayat claim kurtarma", () => {
  beforeAll(async () => {
    await migrate();
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [orgId, "Stale Org", "other"]);
    secret = await ensureSecret(orgId);
  });

  it("TTL sınırları: varsayılan 300, 30..3600 arası kırpılır", () => {
    expect(webhookClaimTtlSeconds({})).toBe(300);
    expect(webhookClaimTtlSeconds({ ABYS_WEBHOOK_CLAIM_TTL_SECONDS: "1" })).toBe(30);
    expect(webhookClaimTtlSeconds({ ABYS_WEBHOOK_CLAIM_TTL_SECONDS: "99999" })).toBe(3600);
    expect(webhookClaimTtlSeconds({ ABYS_WEBHOOK_CLAIM_TTL_SECONDS: "abc" })).toBe(300);
  });

  it("taze claim 409 + Retry-After döner ve işlenmez", async () => {
    await seedClaim("k-fresh", 5);
    const before = await datasetCount();
    const res = await call("k-fresh");
    expect(res.status).toBe(409);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(await datasetCount()).toBe(before);
  });

  it("bayat claim yeniden sahiplenilir ve işlenir; sonraki tekrar idempotent", async () => {
    await seedClaim("k-stale", 3600);
    const before = await datasetCount();
    const res = await call("k-stale");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { datasetId: string };
    expect(body.datasetId).toBeTruthy();
    expect(await datasetCount()).toBe(before + 1);
    const replay = await call("k-stale");
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as { duplicate?: boolean }).duplicate).toBe(true);
    expect(await datasetCount()).toBe(before + 1);
  });

  it("bayat claim için iki eşzamanlı yeniden denemeden yalnızca biri işler", async () => {
    await seedClaim("k-race", 3600);
    const before = await datasetCount();
    const [a, b] = await Promise.all([call("k-race"), call("k-race")]);
    const bodies = await Promise.all([a, b].map(async (r) => ({ status: r.status, body: (await r.json()) as { duplicate?: boolean } })));
    // Değişmez kural: tam olarak BİR işleme. Kaybeden ya "işleniyor" (409) alır ya da kazanan
    // bitirdiyse "zaten işlendi" (200 + duplicate). Gerçek Postgres'te ikisi de olabilir;
    // PGlite tek bağlantı olduğu için hep 409 görür.
    const processed = bodies.filter((x) => x.status === 200 && !x.body.duplicate);
    const loser = bodies.filter((x) => !(x.status === 200 && !x.body.duplicate));
    expect(processed).toHaveLength(1);
    expect(loser).toHaveLength(1);
    expect(loser[0].status === 409 || (loser[0].status === 200 && loser[0].body.duplicate === true)).toBe(true);
    expect(await datasetCount()).toBe(before + 1);
  });
});
