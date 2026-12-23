import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

const dir = path.join(os.tmpdir(), `abys-open-day-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, startSyncRun } = await import("../src/lib/db/repos/connectors");
const { commitConnectorSync } = await import("../src/lib/db/repos/connector-sync");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");
const { getKpiSeries, getAllKpiSeries } = await import("../src/lib/db/repos/forecast");
const { addDays, businessDay } = await import("../src/lib/intelligence/business-pulse");

beforeAll(migrate);
afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

it("bugünün bitmemiş satışı tahmin serisine girmez; kapanmış günler girer", async () => {
  const ORG = "org-acik-gun";
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Dükkan','retail')", [ORG]);
  const template = ERP12_TEMPLATES.find((t) => t.key === "summary")!;
  const configId = await createConnectorConfig({ orgId: ORG, connectorId: "sqlserver", name: template.name, config: template.config, createdBy: "t" });
  const today = businessDay(new Date());
  const records = Array.from({ length: 11 }, (_, d) => ({
    entity: "measurement" as const, externalId: `g${d}`, sourceUpdatedAt: null,
    fields: { metric: "Günlük net satış", observed_at: `${addDays(today, -d)}T00:00:00.000Z`, value: d === 0 ? 40 : 1000, net_sales: d === 0 ? 40 : 1000, currency: "TRY" },
  }));
  await commitConnectorSync({
    orgId: ORG, configId, configName: template.name, config: template.config, runId: await startSyncRun(ORG, configId), records, rejected: [],
    pages: 1, readCount: records.length, skippedCount: 0, checkpoint: null, warnings: [], sourceSchema: [], mappingSuggestions: [],
  });
  const stored = await getDb().query<{ n: number }>("SELECT count(*)::int n FROM kpi_values WHERE org_id = $1 AND label = 'Günlük net satış'", [ORG]);
  expect(stored.rows[0].n).toBe(11);
  const series = await getKpiSeries(ORG, "Günlük net satış");
  expect(series.values).toEqual(Array(10).fill(1000));
  expect((await getAllKpiSeries(ORG)).get("Günlük net satış")!.values).not.toContain(40);
});
