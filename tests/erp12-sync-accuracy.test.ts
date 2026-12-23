import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CanonicalRecord } from "../src/lib/connectors/types";

/** ERP12 aktarım doğruluğu: değişmeyen satır yazılmaz, iptal edilen fiş sıfırlanır, eski şablon yükselir. İzole PGlite. */
const dir = path.join(os.tmpdir(), `abys-erp12-accuracy-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
process.env.ABYS_CONN_ERP12 = "Server=127.0.0.1,1;Database=x;User Id=u;Password=p;Encrypt=false";
process.env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE = "0";

const { migrate, getDb } = await import("../src/lib/db/client");
const { getConnectorConfig, startSyncRun } = await import("../src/lib/db/repos/connectors");
const { commitConnectorSync } = await import("../src/lib/db/repos/connector-sync");
const { ensureErp12Connectors, upgradeErp12Connectors } = await import("../src/lib/connectors/erp12-install");
const { deepReadCheckpoint } = await import("../src/lib/connectors/sync-execution");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");

const ORG = "org-accuracy";
let sales = "";
let inventory = "";
const line = (pid: string, day: string, qty: number, readAt: string): CanonicalRecord => ({
  entity: "order_line", externalId: `${pid}-${day}`, sourceUpdatedAt: readAt,
  fields: { productId: pid, order_date: `${day}T00:00:00.000Z`, quantity: qty, line_amount: qty * 10, unit_cost: 7, currency: "TRY" },
});
const commit = async (records: CanonicalRecord[], readCount = records.length, configId = sales) => {
  const row = (await getConnectorConfig(ORG, configId))!;
  return commitConnectorSync({
    orgId: ORG, configId, configName: row.name, config: row.config, runId: await startSyncRun(ORG, configId), records, rejected: [],
    pages: 1, readCount, skippedCount: 0, checkpoint: null, warnings: [], sourceSchema: [], mappingSuggestions: [],
  });
};
const count = async (sql: string) => (await getDb().query<{ n: number }>(sql, [ORG])).rows[0].n;
const history = () => count("SELECT count(*)::int n FROM connector_record_history WHERE org_id = $1");
const qty = async (id: string) =>
  (await getDb().query<{ q: string }>("SELECT data->'fields'->>'quantity' AS q FROM connector_records WHERE org_id = $1 AND external_id = $2", [ORG, id])).rows[0]?.q;

beforeAll(async () => {
  await migrate();
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Dükkan','retail')", [ORG]);
  ({ sales, inventory } = await ensureErp12Connectors(ORG));
});
afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("ERP12 aktarım doğruluğu", () => {
  const T1 = "2026-12-20T09:00:00.000Z", T2 = "2026-12-20T09:30:00.000Z", T3 = "2026-12-20T10:00:00.000Z";
  const base = (at: string) => [line("1", "2026-12-17", 5, at), line("1", "2026-12-18", 5, at), line("2", "2026-12-18", 3, at), line("1", "2026-12-19", 4, at)];

  it("içerik değişmediyse yeni okuma zamanı geçmişe satır eklemez", async () => {
    await commit(base(T1));
    expect(await history()).toBe(4);
    expect((await commit(base(T2))).sourceVersion.unchanged).toBe(4);
    expect(await history()).toBe(4);
  });

  it("kaynaktan kaybolan satış sıfırlanır; ilk gün ve kırpılan son gün korunur", async () => {
    const [, d18, , d19] = base(T3);
    const cut = await commit([line("9", "2026-12-17", 1, T3), d18, line("9", "2026-12-19", 1, T3)], 20_000);
    expect(cut.warnings.join()).toContain("1 satış satırı kaynakta artık yok");
    expect(await qty("2-2026-12-18")).toBe("0");
    expect(await qty("1-2026-12-17")).toBe("5");
    expect(await qty("1-2026-12-19")).toBe("4");
    expect(await history()).toBe(7);
    await commit([line("9", "2026-12-17", 1, T3), d18, line("2", "2026-12-18", 3, "2026-12-20T11:00:00.000Z"), d19]);
    expect(await qty("2-2026-12-18")).toBe("3");
  });

  it("stok hareketi kalmayan ürün sıfırlanır; boş veya kırpılmış okuma kanıt sayılmaz", async () => {
    const stock = (pid: string, quantity: number): CanonicalRecord => ({ entity: "inventory", externalId: `s${pid}`, sourceUpdatedAt: null, fields: { productId: pid, quantity, unit_cost: 7, currency: "TRY" } });
    await commit([stock("1", 5), stock("2", 8)], 2, inventory);
    await commit([], 0, inventory);
    await commit([stock("1", 5)], 100_000, inventory);
    expect(await qty("s2")).toBe("8");
    const cleared = await commit([stock("1", 5)], 1, inventory);
    expect(cleared.warnings.join()).toContain("1 ürünün stok hareketi");
    expect([await qty("s1"), await qty("s2")]).toEqual(["5", "0"]);
    const before = await history();
    await commit([stock("1", 5)], 1, inventory);
    expect(await history()).toBe(before);
    await commit([stock("1", 5), stock("2", 3)], 2, inventory);
    expect(await qty("s2")).toBe("3");
  });

  it("5.000'den fazla ürün için satır sınırı yeterlidir", () => {
    for (const t of ERP12_TEMPLATES.filter((x) => x.key === "products" || x.key === "inventory")) expect(t.config.maxRows).toBe(100_000);
  });

  it("derin okuma yalnızca bağlantı güncelken, geriye 32 gün alır", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(deepReadCheckpoint("k", "2026-12-20T00:00:00.000Z", now)).toBe("2026-11-18T00:00:00.000Z");
    expect(deepReadCheckpoint("k", "2026-12-01T00:00:00.000Z", now)).toBeNull();
    expect(deepReadCheckpoint("k", null, now)).toBeNull();
  });

  it("eski sürüm bağlantısı kendiliğinden yükselir, elle değiştirilene dokunulmaz", async () => {
    const template = ERP12_TEMPLATES.find((t) => t.key === "sales")!;
    const set = (config: unknown) => getDb().query("UPDATE connector_configs SET config = $3::jsonb WHERE org_id = $1 AND id = $2", [ORG, sales, JSON.stringify(config)]);
    const old = template.config.query.replace("TOP (20000)", "TOP (4000)").replace("AND f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date)) ", "").replace(/>= CASE WHEN .* END GROUP BY/, ">= ISNULL(DATEADD(day, -3, @p1), DATEADD(month, -12, GETDATE())) GROUP BY");
    await set({ ...template.config, query: old, maxRows: undefined, skipUnchanged: undefined, dayWindow: undefined });
    expect(await upgradeErp12Connectors()).toBe(1);
    expect((await getConnectorConfig(ORG, sales))!.config).toEqual(template.config);
    expect(await upgradeErp12Connectors()).toBe(0);
    await set({ ...template.config, query: old.replace("f.AKTIF = 1", "f.AKTIF = 2") });
    expect(await upgradeErp12Connectors()).toBe(0);
  });

  it("özet bağlantısı yükselince eski günler yeni alanlar için yeniden okunur", async () => {
    const { getLastCheckpoint, listConnectorConfigs } = await import("../src/lib/db/repos/connectors");
    const template = ERP12_TEMPLATES.find((t) => t.key === "summary")!;
    const row = (await listConnectorConfigs(ORG)).find((c) => c.name === template.name)!;
    await getDb().query("INSERT INTO connector_sync_runs (id, org_id, config_id, status, checkpoint, started_at, finished_at) VALUES ('r-ozet',$1,$2,'success','2026-12-19T00:00:00.000Z',now(),now())", [ORG, row.id]);
    expect(await getLastCheckpoint(ORG, row.id)).toBe("2026-12-19T00:00:00.000Z");
    const old = template.config.query
      .replace(/ SUM\(CASE[^,]*? END\) AS gross_sales,/, "").replace(/ SUM\(CASE[^,]*? END\) AS returns_total,/, "")
      .replace("AND f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date)) ", "");
    await getDb().query("UPDATE connector_configs SET config = $3::jsonb WHERE org_id = $1 AND id = $2", [ORG, row.id, JSON.stringify({ ...template.config, query: old })]);
    expect(await upgradeErp12Connectors()).toBe(1);
    expect(await getLastCheckpoint(ORG, row.id)).toBeNull();
  });
});
