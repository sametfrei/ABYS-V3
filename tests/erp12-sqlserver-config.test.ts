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
type Conn = { name: string; entity: string; idField: string; checkpointParam: boolean; updatedAtField?: string; query: string; fieldMap: Record<string, string> };
const conns = doc.connectors as Conn[];
const asConfig = (c: Conn) => ({ kind: "sql", driver: "mssql", connectionStringEnvVar: doc.connection.connectionStringEnvVar, ...c });

describe("ERP12 SQL Server şablonu", () => {
  it("dürüst durum taşır ve sır içermez", () => {
    expect(doc.status).toBe("RECONCILED_BY_OPERATOR");
    expect(JSON.stringify(doc)).not.toMatch(/Password=[^<]/);
  });

  it.each(conns.map((c) => [c.name, c] as const))("%s salt okunur denetimden geçer", (_name, c) => {
    expect(validateSqlConfig(asConfig(c))).toEqual([]);
  });

  it("satış sorgusu kırpılmadan ilerler: iç TOP, ana sınırın (5000) altında ve tarih sıralı", () => {
    const sales = conns.find((c) => c.entity === "order_line")!;
    expect(sales.query).toMatch(/^SELECT TOP \(4000\)/);
    expect(sales.query).toMatch(/>= ISNULL\(@p1,/);
    expect(sales.query).toMatch(/ORDER BY CAST\(f\.FIS_TARIHI AS date\)$/);
  });

  it("örnek SQL Server satırları geçerli kanonik kayıtlara dönüşür", () => {
    const samples: Record<string, Record<string, unknown>> = {
      product: { id: "101", name: "Ürün A", sku: "A-1", category: "Grup", unit_cost: 12.5, currency: "TRY" },
      order_line: { id: "101-20261207", product_id: "101", order_date: new Date("2026-12-07T00:00:00Z"), quantity: 3, line_amount: 75, unit_cost: 12.5, currency: "TRY" },
      inventory: { id: "101", product_id: "101", quantity: 40, unit_cost: 12.5, currency: "TRY" },
    };
    for (const c of conns) {
      const out = mapRows(asConfig(c) as never, [samples[c.entity]]);
      expect(out.rejected, c.name).toEqual([]);
      expect(out.records).toHaveLength(1);
      expect(validateCanonicalRecord(out.records[0]).violations, c.name).toEqual([]);
    }
  });
});

describe("ERP12 Windows bağlantı betiği", () => {
  const script = readFileSync(path.resolve(__dirname, "../scripts/windows/ABYS-ERP12-BAGLA.ps1"), "utf8");
  it("şablondaki sorguların aynısını kullanır ve sır yazmaz", () => {
    for (const c of conns) expect(script, c.name).toContain(c.query);
    expect(script).toContain("Read-Host 'ABYS sifreniz' -AsSecureString");
    expect(script).not.toMatch(/Write-Host[^\n]*(\$plain|\$dataPassword|Password=)/);
    expect(script).toContain("connectionStringEnvVar = 'ABYS_CONN_ERP12'");
  });
});

describe("ERP12 şablon modülü", () => {
  it("JSON şablonu ve sunucu modülü aynı sorguları ve eşlemeleri kullanır", async () => {
    const { ERP12_TEMPLATES } = await import("@/lib/connectors/templates/erp12-sqlserver");
    for (const c of conns) {
      const t = ERP12_TEMPLATES.find((x) => x.config.entity === c.entity)!;
      expect(t.config.query).toBe(c.query);
      expect(t.config.fieldMap).toEqual(c.fieldMap);
      expect(validateSqlConfig(t.config)).toEqual([]);
    }
  });
});
