import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { rmSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Toplulaştırılmış kaynak (ERP12 ürün-gün satışı): aynı günün satırı gün içinde yeniden
 * okunduğunda değişen değer kabul edilmeli. Sürüm iş tarihi olursa ikinci okuma "aynı
 * sürüm, farklı içerik" diye reddedilir ve günün satışları ilk okumada donar.
 * Sürüm okuma zamanı (read_at), kontrol noktası iş tarihi (checkpointField). İzole PGlite.
 */
const dir = path.join(os.tmpdir(), `abys-same-day-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, getConnectorConfig, startSyncRun } = await import("../src/lib/db/repos/connectors");
const { executeConnectorSync } = await import("../src/lib/connectors/sync-execution");

afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

async function sync(org: string, id: string, quantity: number, readAt: string) {
  const configRow = (await getConnectorConfig(org, id))!;
  const runId = await startSyncRun(org, id, { trigger: "manual" });
  return executeConnectorSync({
    configRow, runId, actor: "test", trigger: "manual",
    inlineRows: [{ id: "7-20261212", product_id: "7", order_date: "2026-12-12T00:00:00.000Z", quantity, line_amount: quantity * 10, read_at: readAt }],
  });
}

describe("aynı günün satış satırı gün içinde güncellenir", () => {
  it("okuma zamanı sürümüyle ikinci okuma kabul edilir", async () => {
    await migrate();
    const org = "org-same-day";
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Gün','retail')", [org]);
    const id = await createConnectorConfig({
      orgId: org, connectorId: "file-import", name: "satış", createdBy: "test",
      config: {
        kind: "file", entity: "order_line", idField: "id", updatedAtField: "read_at", checkpointField: "order_date",
        fieldMap: { productId: "product_id", order_date: "order_date", quantity: "quantity", line_amount: "line_amount" },
      } as never,
    });
    await sync(org, id, 2, "2026-12-12T09:00:00.000Z");
    const second = await sync(org, id, 5, "2026-12-12T15:00:00.000Z");
    expect(second.writtenCount).toBe(1);
    const stored = await getDb().query<{ data: { fields: Record<string, unknown> } }>(
      "SELECT data FROM connector_records WHERE org_id = $1 AND external_id = '7-20261212'", [org]
    );
    const fields = typeof stored.rows[0].data === "string" ? JSON.parse(stored.rows[0].data).fields : stored.rows[0].data.fields;
    expect(fields.quantity).toBe(5);
    expect(fields.line_amount).toBe(50);
  }, 120_000);
});
