import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * ERP12 eşleme şablonu (UNVERIFIED_TEMPLATE) SENTETİK ERP tarzı dışa aktarımlarla uçtan uca çalışır:
 * şablondaki alan eşlemeleri gerçek dosya içe aktarma hattından geçer ve araçlar bağlı veriyle sonuç verir.
 * Bu test ERP12'nin gerçek biçimini DOĞRULAMAZ; yalnızca şablonun kanonik modelle tutarlı olduğunu ve
 * hattın ERP tarzı dışa aktarımla çalıştığını kanıtlar.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-erp12-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const importRoute = await import("../src/app/api/connectors/[id]/import/route");
const runRoute = await import("../src/app/api/sector-intel/tools/[toolId]/run/route");

type Template = { status: string; connectors: { name: string; entity: string; idField: string; updatedAtField?: string; fieldMap: Record<string, string> }[] };
const template = JSON.parse(readFileSync(path.join(__dirname, "../config/erp12-file-import.example.json"), "utf8")) as Template;
const ORG = "org-erp12";
const DAY = 86_400_000;
const day = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const json = (body: unknown) => new NextRequest("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });

// SENTETİK ERP tarzı dışa aktarım (gerçek müşteri verisi değildir).
const EXPORTS: Record<string, string> = {
  customer: "cari_kodu,unvan\nC001,Sentetik Market\nC002,Sentetik Toptan",
  invoice: `fatura_no,cari_kodu,tutar,fatura_tarihi,vade_tarihi,para_birimi,durum\nF-1,C001,100000,${day(-120)},${day(-90)},TRY,open\nF-2,C002,60000,${day(-40)},${day(-10)},TRY,open`,
  payment: "tahsilat_no,fatura_no,tutar,para_birimi,durum\nT-1,F-1,40000,TRY,completed",
  product: "stok_kodu,stok_adi,birim_maliyet,satis_fiyati,tedarik_suresi_gun,para_birimi\nS1,Vida,6,10,5,TRY\nS2,Somun,9,12,7,TRY",
  inventory: "bakiye_id,stok_kodu,miktar\nB1,S1,3\nB2,S2,9000",
  order: `siparis_no,tarih,tutar,durum,para_birimi,yon\nO1,${day(-10)},1000,open,TRY,sales\nO2,${day(-20)},1000,open,TRY,sales`,
  order_line: `satir_id,siparis_no,stok_kodu,miktar,satir_tutari,tarih,para_birimi\nL1,O1,S1,100,1000,${day(-10)},TRY\nL2,O2,S2,50,600,${day(-20)},TRY`,
};

describe("ERP12 eşleme şablonu (sentetik dışa aktarımla)", () => {
  let admin: string;
  let ceo: string;
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, 'ERP12 sentetik', 'retail')", [ORG]);
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, role] of [["erp-admin", "data_admin"], ["erp-ceo", "ceo"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, ORG, `${id}@erp.test`, id, role, pw]);
    }
    admin = await createSession("erp-admin", ORG);
    ceo = await createSession("erp-ceo", ORG);
  });
  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("şablon açıkça DOĞRULANMAMIŞ olarak işaretli ve kanonik varlıklarla tutarlı", async () => {
    expect(template.status).toBe("UNVERIFIED_TEMPLATE");
    const { CANONICAL_CONTRACTS, canonicalFieldName } = await import("../src/lib/connectors/contracts");
    for (const c of template.connectors) {
      expect(Object.keys(CANONICAL_CONTRACTS), c.entity).toContain(c.entity);
      for (const canonical of Object.keys(c.fieldMap)) {
        const contract = CANONICAL_CONTRACTS[c.entity as keyof typeof CANONICAL_CONTRACTS];
        expect(Object.keys(contract.fields), `${c.entity}.${canonical}`).toContain(canonicalFieldName(c.entity as never, canonical));
      }
    }
  });

  it("şablonla içe aktarma: tüm varlıklar karantinasız yazılır, araçlar bağlı veriyle sonuç verir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, admin);
    for (const c of template.connectors) {
      const created = await connectorsRoute.POST(json({ connectorId: "file-import", name: c.name, config: { kind: "file", entity: c.entity, idField: c.idField, ...(c.updatedAtField ? { updatedAtField: c.updatedAtField } : {}), fieldMap: c.fieldMap } }));
      const createdText = await created.text();
      expect(created.status, createdText).toBe(200);
      const id = (JSON.parse(createdText) as { id: string }).id;
      const form = new FormData();
      form.append("file", new File([EXPORTS[c.entity]], `${c.entity}.csv`, { type: "text/csv" }));
      const res = await importRoute.POST(new Request("http://localhost/x", { method: "POST", body: form }), p({ id }));
      const body = (await res.json()) as { status: string; quarantinedCount: number; writtenCount: number };
      expect(body.status, c.entity).toBe("success");
      expect(body.quarantinedCount, `${c.entity} karantina`).toBe(0);
      expect(body.writtenCount, c.entity).toBeGreaterThan(0);
    }
    const dq = await getDb().query<{ n: number }>("SELECT count(*)::int n FROM data_quality_issues WHERE org_id = $1 AND status = 'pending'", [ORG]);
    expect(dq.rows[0].n).toBe(0); // referanslar (cari, fatura, stok, sipariş) tutarlı

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const run = async (toolId: string) => {
      const res = await runRoute.POST(json({ source: "connected" }), p({ toolId }));
      const text = await res.text();
      expect(res.status, `${toolId}: ${text.slice(0, 200)}`).toBe(200);
      return (JSON.parse(text) as { run: { dataSource: string; result: { metrics: { key: string; value: number }[] } } }).run;
    };
    const ar = await run("receivables_risk");
    expect(ar.dataSource).toBe("connected");
    expect(ar.result.metrics.find((x) => x.key === "open_balance")?.value).toBe(120000); // 60.000 + 40.000 + 20.000 kalan
    const pp = await run("product_profitability");
    expect(pp.result.metrics.find((x) => x.key === "revenue")?.value).toBe(1600);
    const inv = await run("inventory_health");
    expect(inv.result.metrics.find((x) => x.key === "skus")?.value).toBeGreaterThan(0);
  });
});
