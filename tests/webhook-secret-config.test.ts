import { randomBytes, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-webhook-secret-config-${process.pid}-${randomUUID()}`);
process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("hex");

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { getDb, migrate } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { GET, POST } = await import("../src/app/api/webhook-config/route");

const orgId = `wh-config-${randomBytes(6).toString("hex")}`;
let session = "";

describe("webhook secret configuration", () => {
  beforeAll(async () => {
    await migrate();
    await getDb().query(
      "INSERT INTO organizations (id, name, sector_id) VALUES ($1, 'Webhook Config', 'other')",
      [orgId]
    );
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'data_admin', $5)",
      ["webhook-config-ceo", orgId, "webhook-config@test.invalid", "Webhook Config CEO", hashPassword("long-test-password-123")]
    );
    session = await createSession("webhook-config-ceo", orgId);
    nextHeaders.__setTestCookie(SESSION_COOKIE, session);
  });

  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("GET returns the usable secret, stores only an authenticated envelope and audits the reveal", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { secret: string; signatureVersion: number };
    expect(body.secret).toMatch(/^[a-f0-9]{64}$/);
    expect(body.signatureVersion).toBe(2);

    const stored = await getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [orgId]
    );
    expect(stored.rows[0].secret.startsWith("enc:v1:")).toBe(true);
    expect(stored.rows[0].secret).not.toBe(body.secret);

    const audit = await getDb().query<{ type: string }>(
      "SELECT type FROM audit_events WHERE org_id = $1 AND type = 'webhook_secret_viewed'",
      [orgId]
    );
    expect(audit.rows).toHaveLength(1);
  });

  it("POST rotates the plaintext-once secret but stores the encrypted envelope and audits rotation", async () => {
    const before = await getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [orgId]
    );
    const response = await POST();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { secret: string };
    expect(body.secret).toMatch(/^[a-f0-9]{64}$/);

    const after = await getDb().query<{ secret: string }>(
      "SELECT secret FROM webhook_secrets WHERE org_id = $1",
      [orgId]
    );
    expect(after.rows[0].secret.startsWith("enc:v1:")).toBe(true);
    expect(after.rows[0].secret).not.toBe(before.rows[0].secret);
    expect(after.rows[0].secret).not.toBe(body.secret);

    const audit = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'webhook_secret_rotated'",
      [orgId]
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it("GET and POST fail closed with 503 when the encryption key is missing", async () => {
    const key = process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY;
    delete process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY;
    expect((await GET()).status).toBe(503);
    expect((await POST()).status).toBe(503);
    process.env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY = key;
  });
});
