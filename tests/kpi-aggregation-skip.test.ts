import { describe, expect, it } from "vitest";
import { aggregateConnectorKpis } from "../src/lib/db/repos/kpi-aggregation";
import { INDUSTRY_PACKS } from "../src/lib/industry/packs";
import type { CanonicalRecord } from "../src/lib/connectors/types";

function fakeDb() {
  const sql: string[] = [];
  return {
    sql,
    db: { query: async (text: string) => { sql.push(text); return { rows: [] }; } },
  };
}

const retail = INDUSTRY_PACKS.find((p) => p.id === "retail")!;
const base = {
  orgId: "o", configId: "c", datasetId: "d", pack: retail,
  observedAt: (f: CanonicalRecord["fields"]) => (typeof f.order_date === "string" ? f.order_date : typeof f.observed_at === "string" ? f.observed_at : null),
  definitionSnapshots: new Map(), skipLabels: new Set<string>(), asOf: "2026-12-15T00:00:00Z",
};

describe("KPI toplulaştırma: kullanılmayan varlığın geçmişi okunmaz", () => {
  it("hiçbir sözleşmenin kullanmadığı ürün-satış satırlarında saklı kayıtlar yüklenmez", async () => {
    const { db, sql } = fakeDb();
    const batch: CanonicalRecord[] = Array.from({ length: 5 }, (_, i) => ({
      entity: "order_line", externalId: `x${i}`, sourceUpdatedAt: null,
      fields: { productId: "1", order_date: "2026-12-14T00:00:00Z", quantity: 2, line_amount: 50, unit_cost: 20 },
    }));
    const summary = await aggregateConnectorKpis(db as never, { ...base, batch });
    expect(sql.some((q) => /FROM connector_records/.test(q))).toBe(false);
    expect(summary.warnings).toEqual([]);
  });

  it("perakende KPI alanlarını taşıyan günlük özet için saklı kayıtlar yüklenir", async () => {
    const { db, sql } = fakeDb();
    const batch: CanonicalRecord[] = [{
      entity: "measurement", externalId: "20261214", sourceUpdatedAt: null,
      fields: { metric: "Günlük net satış", observed_at: "2026-12-14T00:00:00Z", value: 1000, net_sales: 1000, cogs: 700, units_sold: 40, returned_units: 1, transactions: 20 },
    }];
    await aggregateConnectorKpis(db as never, { ...base, batch });
    expect(sql.some((q) => /FROM connector_records/.test(q))).toBe(true);
  });
});
