import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { rmSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Gömülü PGlite'ta autoanalyze yoktur. Senkron öncesi istatistik tazelenmezse kayıt başına
 * kimlik araması (org_id, entity) indeksini seçip tüm satırları süzer ve senkron süresi veri
 * büyüdükçe doğrusal artar (ERP12 masaüstü kurulumunda 7. turda zaman aşımı). İzole PGlite.
 */
const dir = path.join(os.tmpdir(), `abys-planner-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, getConnectorConfig, startSyncRun } = await import("../src/lib/db/repos/connectors");
const { executeConnectorSync } = await import("../src/lib/connectors/sync-execution");

afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("konnektör senkronu planlayıcı istatistiği", () => {
  it("birkaç senkrondan sonra kimlik araması benzersiz indeksi kullanır", async () => {
    await migrate();
    const org = "org-planner";
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Planlayıcı','retail')", [org]);
    const id = await createConnectorConfig({
      orgId: org,
      connectorId: "file-import",
      name: "satışlar",
      createdBy: "test",
      config: {
        kind: "file",
        entity: "order_line",
        idField: "id",
        updatedAtField: "order_date",
        fieldMap: { productId: "product_id", order_date: "order_date", quantity: "quantity", line_amount: "line_amount" },
      } as never,
    });
    const configRow = (await getConnectorConfig(org, id))!;
    for (let round = 0; round < 2; round++) {
      const rows = Array.from({ length: 1500 }, (_, i) => ({
        id: `${round}-${i}`,
        product_id: String(i % 50),
        order_date: new Date(Date.UTC(2026, 0, 1 + round)).toISOString(),
        quantity: 1,
        line_amount: 10,
      }));
      const runId = await startSyncRun(org, id, { trigger: "manual" });
      await executeConnectorSync({ configRow, runId, actor: "test", trigger: "manual", inlineRows: rows });
      // Tek büyük aktarımdan sonra ikinci bir senkron beklenmeden istatistik güncel olmalı.
      const rel = await getDb().query<{ n: number }>("SELECT reltuples::int AS n FROM pg_class WHERE relname = 'connector_records'");
      expect(rel.rows[0].n).toBe(1500 * (round + 1));
    }
    const plan = await getDb().query<Record<string, string>>(
      `EXPLAIN SELECT data, source_updated_at FROM connector_records
        WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4 FOR UPDATE`,
      [org, id, "order_line", "1-7"]
    );
    const text = plan.rows.map((r) => Object.values(r)[0]).join("\n");
    expect(text).toContain("connector_records_identity");
  }, 120_000);
});
