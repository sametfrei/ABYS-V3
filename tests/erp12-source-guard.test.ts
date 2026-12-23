import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CanonicalRecord } from "../src/lib/connectors/types";

/** Yanlış işletmenin veritabanı ve ileri tarihli fiş korumaları. İzole PGlite. */
const dir = path.join(os.tmpdir(), `abys-erp12-guard-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
process.env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE = "0";
const connect = (database: string) => (process.env.ABYS_CONN_ERP12 = `Server=127.0.0.1,1433;Database=${database};User Id=u;Password=p;Encrypt=false`);
connect("DUKKAN");

const source = vi.hoisted(() => ({ products: [] as unknown[], sales: [] as unknown[], calls: [] as string[], checkpoints: [] as (string | null)[] }));
vi.mock("@/lib/connectors/registry", async (orig) => {
  const real = await orig<typeof import("../src/lib/connectors/registry")>();
  const fake = {
    ...real.getAdapter("sqlserver")!,
    sync: async (config: { entity: string }, ctx: { checkpoint: string | null }) => {
      source.calls.push(config.entity);
      source.checkpoints.push(ctx.checkpoint);
      const records = (config.entity === "product" ? source.products : source.sales) as CanonicalRecord[];
      return { records, rejected: [], pages: 1, readCount: records.length, skipped: 0, checkpoint: null, warnings: [], sourceSchema: [] };
    },
  };
  return { ...real, getAdapter: (id: string) => (id === "sqlserver" ? fake : real.getAdapter(id)) };
});

const { migrate, getDb } = await import("../src/lib/db/client");
const { getConnectorConfig, startSyncRun, upsertCanonicalRecords } = await import("../src/lib/db/repos/connectors");
const { ensureErp12Connectors } = await import("../src/lib/connectors/erp12-install");
const { executeConnectorSync } = await import("../src/lib/connectors/sync-execution");
const { sameProductCatalog, erp12SourceKey, ERP12_DIFFERENT_SOURCE } = await import("../src/lib/connectors/erp12-source-guard");
const { mapRows, usableCheckpoint } = await import("../src/lib/connectors/sql-adapter");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");

const ORG = "org-guard";
let sales = "";
const products = (prefix: string, n = 40): CanonicalRecord[] =>
  Array.from({ length: n }, (_, i) => ({ entity: "product", externalId: String(i + 1), sourceUpdatedAt: null, fields: { name: `${prefix} ${i + 1}` } }));
const sale = (id: string): CanonicalRecord => ({ entity: "order_line", externalId: id, sourceUpdatedAt: null, fields: { productId: "1", order_date: "2026-12-01T00:00:00.000Z", quantity: 1, line_amount: 10, unit_cost: 5 } });
const run = async () => executeConnectorSync({ configRow: (await getConnectorConfig(ORG, sales))!, runId: await startSyncRun(ORG, sales), trigger: "manual", actor: "test" });
const saleCount = async () => (await getDb().query<{ n: number }>("SELECT count(*)::int n FROM connector_records WHERE org_id = $1 AND entity = 'order_line'", [ORG])).rows[0].n;

beforeAll(async () => {
  await migrate();
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Dükkan','retail')", [ORG]);
  const ids = await ensureErp12Connectors(ORG);
  sales = ids.sales;
  await upsertCanonicalRecords(ORG, ids.products, products("Ürün"));
});
afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("ERP12 kaynak koruması", () => {
  it("aynı işletme bir kez doğrulanır, sonra yeniden okunmaz", async () => {
    source.products = products("ÜRÜN ");
    source.sales = [sale("a")];
    await run();
    expect(source.calls).toEqual(["product", "order_line"]);
    await run();
    expect(source.calls).toEqual(["product", "order_line", "order_line"]);
    expect(await saleCount()).toBe(1);
  });

  it("başka işletmenin veritabanında hiçbir kayıt yazılmaz; doğru veritabanına dönünce sürer", async () => {
    connect("BASKA_ISLETME");
    source.products = products("Bambaşka mal");
    source.sales = [sale("a"), sale("b")];
    const failed = await run().then((r) => JSON.stringify(r), (e: Error) => e.message);
    expect(failed).toContain(ERP12_DIFFERENT_SOURCE.slice(0, 40));
    expect(await saleCount()).toBe(1);
    connect("DUKKAN");
    source.products = products("Ürün");
    await run();
    expect(await saleCount()).toBe(2);
  });

  it("birkaç ad değişikliği ve yeni ürünler engel değildir; kanıt azsa engellenmez", () => {
    const map = (list: CanonicalRecord[]) => new Map(list.map((r) => [r.externalId, String(r.fields.name)]));
    expect(sameProductCatalog(map(products("Ürün", 40)), map([...products("Ürün", 30), ...products("Yeni", 60).slice(30)]))).toBe(true);
    expect(sameProductCatalog(map(products("Ürün", 40)), map(products("Mal", 40)))).toBe(false);
    expect(sameProductCatalog(map(products("Ürün", 5)), map(products("Mal", 40)))).toBe(true);
  });

  it("kaynak anahtarı parolaya bağlı değildir, veritabanına bağlıdır", () => {
    const key = (db: string, pw: string) => erp12SourceKey(`Server=10.0.0.5,1433;Database=${db};User Id=u;Password=${pw}`);
    expect(key("A", "1")).toBe(key("a", "2"));
    expect(key("A", "1")).not.toBe(key("B", "1"));
    expect(key("A", "gizli")).not.toContain("gizli");
  });
});

describe("İleri tarihli fiş", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  it("kontrol noktasını ileri taşımaz", () => {
    expect(usableCheckpoint("2062-01-01T00:00:00.000Z", now)).toBeNull();
    expect(usableCheckpoint("2026-12-21T00:00:00.000Z", now)).toBe("2026-12-21T00:00:00.000Z");
    expect(usableCheckpoint(null, now)).toBeNull();
    const out = mapRows(
      { entity: "product", idField: "id", checkpointField: "d", fieldMap: { name: "n" } },
      [{ id: 1, d: "2026-12-01T00:00:00Z", n: "a" }, { id: 2, d: "2062-01-01T00:00:00Z", n: "b" }]
    );
    expect(out.checkpoint).toBe("2026-12-01T00:00:00.000Z");
  });
  it("satış ve özet sorguları yarın ve sonrasını okumaz", () => {
    for (const key of ["sales", "summary"]) expect(ERP12_TEMPLATES.find((t) => t.key === key)!.config.query).toContain("f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date))");
  });
});
