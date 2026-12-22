/**
 * Gerçek PostgreSQL üzerinde kurum ayrımı. Yalnızca ABYS_TEST_PG_URL (superuser
 * OLMAYAN rol, atılabilir boş veritabanı) verilince koşar; CI bunu sağlar.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const url = process.env.ABYS_TEST_PG_URL;
const store = vi.hoisted(() => ({ current: undefined as object | undefined }));
vi.mock("next/dist/server/app-render/work-async-storage.external", () => ({
  workAsyncStorage: { getStore: () => store.current },
}));

describe.skipIf(!url)("PostgreSQL satır düzeyi güvenlik", () => {
  let client: typeof import("../src/lib/db/client");
  let scope: typeof import("../src/lib/db/org-scope");
  let orgs: typeof import("../src/lib/db/repos/organizations");

  const asOrg = async <T>(org: string, run: () => Promise<T>): Promise<T> => {
    store.current = {};
    scope.bindRequestOrg(org);
    try {
      return await run();
    } finally {
      store.current = undefined;
    }
  };

  beforeAll(async () => {
    process.env.ABYS_DB_BACKEND = "postgres";
    process.env.ABYS_DATABASE_URL = url;
    process.env.ABYS_ALLOW_TEST_POSTGRES = "1";
    process.env.ABYS_MIGRATION_18_APPROVED = "true";
    client = await import("../src/lib/db/client");
    scope = await import("../src/lib/db/org-scope");
    orgs = await import("../src/lib/db/repos/organizations");
    await client.migrate();
    const db = client.getDb();
    for (const org of ["rls-a", "rls-b"]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [org]);
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $1, 'ceo', 'x')",
        [`${org}-user`, org, `${org}@example.test`]
      );
    }
  }, 120_000);
  afterAll(async () => {
    await client.getDb().close();
  });

  it("org_id taşıyan her tabloda politika açık ve zorunlu", async () => {
    const r = await client.getDb().query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
        WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace
          AND NOT (c.relrowsecurity AND c.relforcerowsecurity
                   AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`
    );
    expect(r.rows).toEqual([]);
  });

  it("org_id filtresi UNUTULMUŞ sorgu bile başka kurumu göstermez, değiştirmez, silmez", async () => {
    const db = client.getDb();
    await asOrg("rls-a", async () => {
      expect((await db.query<{ id: string }>("SELECT id FROM users")).rows.map((r) => r.id)).toEqual(["rls-a-user"]);
      expect((await db.query("UPDATE users SET display_name = 'x' WHERE id = 'rls-b-user'")).affectedRows).toBe(0);
      expect((await db.query("DELETE FROM users WHERE id = 'rls-b-user'")).affectedRows).toBe(0);
      await expect(
        db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ('z', 'rls-b', 'z@z', 'z', 'ceo', 'x')")
      ).rejects.toThrow(/row-level security/);
      await db.transaction(async (tx) => {
        expect((await tx.query("SELECT id FROM users")).rows).toHaveLength(1);
      });
    });
  });

  it("aynı havuzda eşzamanlı istekler birbirinin kapsamını almaz", async () => {
    const db = client.getDb();
    const jobs = Array.from({ length: 200 }, (_, i) => {
      const org = i % 2 ? "rls-a" : "rls-b";
      store.current = {};
      scope.bindRequestOrg(org);
      const pending = db.query<{ org_id: string }>("SELECT org_id, pg_sleep(0.002) FROM users");
      store.current = undefined;
      return pending.then((r) => expect(r.rows.map((x) => x.org_id)).toEqual([org]));
    });
    await Promise.all(jobs);
  });

  it("kapsamı hiç ayarlanmamış bağlantı satır görmez; istek ikinci kuruma geçemez", async () => {
    const { Pool } = await import("pg");
    const raw = new Pool({ connectionString: url });
    expect((await raw.query("SELECT id FROM users")).rows).toEqual([]);
    await raw.end();
    store.current = {};
    scope.bindRequestOrg("rls-a");
    expect(() => scope.bindRequestOrg("rls-b")).toThrow();
    store.current = undefined;
  });

  it("holding görünümü alt şirketi görmeye devam eder", async () => {
    const db = client.getDb();
    await db.query("UPDATE organizations SET parent_id = 'rls-a' WHERE id = 'rls-b'");
    await db.query(
      "INSERT INTO signals (id, org_id, sector_id, category_id, severity, title, payload) VALUES ('sig-b', 'rls-b', 'other', 'x', 'high', 'x', '{}')"
    );
    const rows = await asOrg("rls-a", () => orgs.getOrganizationConsolidation("rls-a"));
    expect(rows.map((r) => r.id).sort()).toEqual(["rls-a", "rls-b"]);
    expect(rows.find((r) => r.id === "rls-b")?.openSignals).toBe(1);
  });
});
