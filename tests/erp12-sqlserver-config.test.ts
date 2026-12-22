import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mapRows, validateSqlConfig } from "@/lib/connectors/sql-adapter";
import { validateCanonicalRecord } from "@/lib/connectors/contracts";

/**
 * ERP12 SQL Server bağlantı şablonu: sorgular ABYS'nin salt okunur SQL denetiminden geçer ve
 * örnek satırlar kanonik kayıtlara dönüşür. Gerçek ERP12 toplamlarıyla mutabakatı KANITLAMAZ.
 */
const doc = JSON.parse(readFileSync(path.resolve(__dirname, "../config/erp12-sqlserver.json"), "utf8"));
type Conn = {
  name: string; entity: string; idField: string; checkpointParam: boolean; updatedAtField?: string;
  checkpointField?: string; kpiObservedAtField?: string; query: string; fieldMap: Record<string, string>;
};
const conns = doc.connectors as Conn[];
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const asConfig = ({ name, ...c }: Conn & { note?: string }) => ({ kind: "sql", driver: "mssql", connectionStringEnvVar: doc.connection.connectionStringEnvVar, ...c });

describe("ERP12 SQL Server şablonu", () => {
  it("dürüst durum taşır ve sır içermez", () => {
    expect(doc.status).toBe("RECONCILED_BY_OPERATOR");
    expect(JSON.stringify(doc)).not.toMatch(/Password=[^<]/);
  });

  it.each(conns.map((c) => [c.name, c] as const))("%s salt okunur denetimden geçer", (_name, c) => {
    expect(validateSqlConfig(asConfig(c))).toEqual([]);
  });

  it.each(["order_line", "measurement"])("%s: kırpılmadan ilerler, son 3 günü yeniden okur, sürüm okuma zamanıdır", (entity) => {
    const c = conns.find((x) => x.entity === entity)!;
    expect(c.query).toMatch(entity === "order_line" ? /^SELECT TOP \(20000\)/ : /^SELECT TOP \(4000\)/);
    expect(c.query).toContain("WHEN @p1 < DATEADD(day, -10, GETDATE()) THEN @p1 ELSE DATEADD(day, -3, @p1) END");
    expect(c.query).toMatch(/ORDER BY CAST\(f\.FIS_TARIHI AS date\)$/);
    expect(c.query).toContain("SYSDATETIME() AS read_at");
    expect(c.updatedAtField).toBe("read_at");
    expect(c.checkpointField).toBe(entity === "order_line" ? "order_date" : "observed_at");
  });

  it("günlük özet perakende KPI alanlarını taşır; ürün-gün satırları KPI alanı taşımaz (çift sayım yok)", () => {
    const summary = conns.find((c) => c.entity === "measurement")!;
    for (const f of ["net_sales", "cogs", "units_sold", "returned_units", "transactions", "currency"]) {
      expect(summary.fieldMap[f], f).toBe(f);
    }
    expect(summary.kpiObservedAtField).toBe("observed_at");
    const sales = conns.find((c) => c.entity === "order_line")!;
    for (const f of ["net_sales", "cogs", "units_sold", "transactions"]) expect(sales.fieldMap[f]).toBeUndefined();
  });

  it("örnek SQL Server satırları geçerli kanonik kayıtlara dönüşür", () => {
    const samples: Record<string, Record<string, unknown>> = {
      product: { id: "101", name: "Ürün A", sku: "A-1", category: "Grup", unit_cost: 12.5, currency: "TRY" },
      order_line: { id: "101-20261207", product_id: "101", order_date: new Date("2026-12-07T00:00:00Z"), quantity: 3, line_amount: 75, unit_cost: 12.5, currency: "TRY" },
      inventory: { id: "101", product_id: "101", quantity: 40, unit_cost: 12.5, currency: "TRY" },
      measurement: {
        id: "20261207", metric: "Günlük net satış", observed_at: new Date("2026-12-07T00:00:00Z"), value: 1200,
        net_sales: 1200, cogs: 800, units_sold: 40, returned_units: 2, transactions: 31, currency: "TRY",
      },
    };
    const readAt = new Date("2026-12-08T10:00:00Z");
    for (const sample of Object.values(samples)) sample.read_at = readAt;
    for (const c of conns) {
      const out = mapRows(asConfig(c) as never, [samples[c.entity]]);
      expect(out.rejected, c.name).toEqual([]);
      expect(out.records).toHaveLength(1);
      expect(validateCanonicalRecord(out.records[0]).violations, c.name).toEqual([]);
      if (c.checkpointField) {
        // Kontrol noktası iş tarihidir (okuma zamanı değil): ertesi tur aynı günden devam eder.
        expect(out.checkpoint, c.name).toBe("2026-12-07T00:00:00.000Z");
        expect(out.records[0].sourceUpdatedAt, c.name).toBe("2026-12-08T10:00:00.000Z");
      }
    }
  });
});

describe("ERP12 şablon modülü", () => {
  it("JSON şablonu ve sunucu modülü aynı sorguları ve eşlemeleri kullanır", async () => {
    const { ERP12_TEMPLATES } = await import("@/lib/connectors/templates/erp12-sqlserver");
    expect(ERP12_TEMPLATES).toHaveLength(conns.length);
    for (const c of conns) {
      const t = ERP12_TEMPLATES.find((x) => x.config.entity === c.entity)!;
      expect(t.config.query).toBe(c.query);
      expect(t.config.fieldMap).toEqual(c.fieldMap);
      expect(t.config.updatedAtField).toBe(c.updatedAtField);
      expect(t.config.checkpointField).toBe(c.checkpointField);
      expect(t.config.kpiObservedAtField).toBe(c.kpiObservedAtField);
      for (const k of ["maxRows", "skipUnchanged", "dayWindow", "clearMissingStock"] as const) expect(t.config[k], k).toEqual((c as unknown as Record<string, unknown>)[k]);
      expect(validateSqlConfig(t.config)).toEqual([]);
    }
  });
});
