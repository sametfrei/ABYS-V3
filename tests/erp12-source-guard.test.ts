import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanonicalRecord } from "../src/lib/connectors/types";

/**
 * Yanlış işletme koruması: gerçek eşitleme yolu + izole PGlite; yalnızca SQL Server'ın yanıtları sahte.
 * Aynı sorgular CI'da gerçek SQL Server'da da çalışır (scripts/qa/mssql-import-check.ts).
 */
const dir = path.join(os.tmpdir(), `abys-erp12-guard-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
process.env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE = "0";
process.env.ABYS_MIGRATION_18_APPROVED = "true";
process.env.ABYS_CONN_ERP12 = "Server=127.0.0.1,1433;Database=X;User Id=u;Password=p;Encrypt=false";

interface FakeErp {
  server: string; database: string; createdAt: string; broker: string;
  products: Map<string, string>; receipts: Map<string, string>; days: Map<string, number>;
}
const state = vi.hoisted(() => ({ erp: null as unknown as FakeErp, reads: 0, queries: 0, onRead: null as null | (() => void), identityVisible: true }));

vi.mock("@/lib/connectors/sql-adapter", async (orig) => ({
  ...(await orig<object>()),
  readSqlRows: async (_source: unknown, query: string) => {
    state.queries++;
    const e = state.erp;
    const ids = (column: string) => new RegExp(`${column} IN \\(([\\d, ]+)\\)`).exec(query)?.[1].split(", ") ?? [];
    const receipt = (id: string) => ({ id, mark: e.receipts.get(id)! });
    if (query.includes("sys.databases"))
      return [
        { kind: "identity", a: e.server, b: e.database, c: e.createdAt, d: state.identityVisible ? e.broker : null },
        ...ids("f.ID").filter((id) => e.receipts.has(id)).map((id) => ({ kind: "receipt", a: id, b: e.receipts.get(id) })),
        ...ids("s.ID").filter((id) => e.products.has(id)).map((id) => ({ kind: "product", a: id, b: e.products.get(id) })),
      ];
    if (query.includes("TOP (20)")) {
      const all = [...e.receipts.keys()].sort((a, b) => Number(a) - Number(b));
      return (query.endsWith("DESC") ? all.slice(-20) : all.slice(0, 20)).map(receipt);
    }
    if (query.includes("AS last_receipt")) return [{ products: e.products.size, last_receipt: "2026-12-01" }];
    if (query.includes("TOP (3)")) return [...e.products.values()].slice(0, 3).map((name) => ({ name }));
    if (query.includes("AS without_product")) return [...e.days].map(([day, net]) => ({ day: day.replaceAll("-", ""), net, gross: net, returns_total: 0, without_product: 0, receipts: 1, cancelled: 0 }));
    throw new Error(`beklenmeyen sorgu: ${query}`);
  },
}));
vi.mock("@/lib/connectors/registry", async (orig) => {
  const real = await orig<typeof import("../src/lib/connectors/registry")>();
  const fake = {
    ...real.getAdapter("sqlserver")!,
    sync: async (config: { entity: string }) => {
      state.reads++;
      const e = state.erp;
      const at = new Date().toISOString();
      const records: CanonicalRecord[] =
        config.entity === "product" ? [...e.products].map(([id, name]) => ({ entity: "product", externalId: id, sourceUpdatedAt: null, fields: { name } }))
        : config.entity === "inventory" ? [...e.products].map(([id]) => ({ entity: "inventory", externalId: id, sourceUpdatedAt: null, fields: { productId: id, quantity: 5 } }))
        : config.entity === "measurement" ? [...e.days].map(([day, net]) => ({ entity: "measurement", externalId: day.replaceAll("-", ""), sourceUpdatedAt: at, fields: { metric: "Günlük net satış", observed_at: `${day}T00:00:00.000Z`, value: net, net_sales: net } }))
        : [...e.days].map(([day, net]) => ({ entity: "order_line", externalId: `1-${day}`, sourceUpdatedAt: at, fields: { productId: "1", order_date: `${day}T00:00:00.000Z`, quantity: 1, line_amount: net, unit_cost: 5 } }));
      state.onRead?.();
      return { records, rejected: [], pages: 1, readCount: records.length, skipped: 0, checkpoint: null, warnings: [], sourceSchema: [] };
    },
  };
  return { ...real, getAdapter: (id: string) => (id === "sqlserver" ? fake : real.getAdapter(id)) };
});

const { migrate, getDb } = await import("../src/lib/db/client");
const { getConnectorConfig, startSyncRun } = await import("../src/lib/db/repos/connectors");
const { verifyAuditChain } = await import("../src/lib/db/repos/audit");
const { ensureErp12Connectors } = await import("../src/lib/connectors/erp12-install");
const { executeConnectorSync } = await import("../src/lib/connectors/sync-execution");
const guard = await import("../src/lib/connectors/erp12-source-guard");
const { readOnlyQueryViolation } = await import("../src/lib/connectors/sql-target-policy");
const { mapRows, usableCheckpoint } = await import("../src/lib/connectors/sql-adapter");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");
const sourceRoute = await import("../src/app/api/desktop/erp12/source/route");

const dayAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
/** Bir işletme: `seed` fişleri ve ciroyu, `prefix` ürün adlarını ayırır. */
const shop = (o: { seed?: number; prefix?: string; n?: number; server?: string; database?: string; createdAt?: string; broker?: string } = {}): FakeErp => {
  const seed = o.seed ?? 1;
  return {
    server: o.server ?? "KASA\\SQL", database: o.database ?? "DUKKAN", createdAt: o.createdAt ?? `202${seed}-01-01T08:00:00.000`, broker: o.broker ?? `broker-${seed}`,
    products: new Map(Array.from({ length: o.n ?? 40 }, (_, i) => [String(i + 1), `${o.prefix ?? "Ürün"} ${i + 1}`])),
    receipts: new Map(Array.from({ length: 100 }, (_, i) => [String(i + 1), `202${seed}-02-01T0${seed}:00:${String(i % 60).padStart(2, "0")}|2`])),
    days: new Map(Array.from({ length: 12 }, (_, i) => [dayAgo(i + 1), 1000 * seed + i])),
  };
};

let org = "";
let ids: Record<"products" | "inventory" | "summary" | "sales", string>;
type Key = keyof typeof ids;
const KEYS: Key[] = ["products", "inventory", "summary", "sales"];
const sync = async (key: Key) =>
  executeConnectorSync({ configRow: (await getConnectorConfig(org, ids[key]))!, runId: await startSyncRun(org, ids[key]), trigger: "manual", actor: "test" })
    .then(() => null, (e: Error) => e.message);
const syncAll = async () => { const out: (string | null)[] = []; for (const k of KEYS) out.push(await sync(k)); return out; };
/** Bütün ERP12 kayıtlarının ve KPI'ların içeriği: tek alan değişse farklı çıkar. */
const snapshot = async () =>
  JSON.stringify([
    (await getDb().query("SELECT config_id, entity, external_id, data FROM connector_records WHERE org_id = $1 ORDER BY 1, 2, 3", [org])).rows,
    (await getDb().query("SELECT label, value, external_id FROM kpi_values WHERE org_id = $1 ORDER BY 1, 3, 2", [org])).rows,
  ]);
const events = async (type: string) => (await getDb().query<{ actor: string; detail: string; summary: string; created_at: Date }>("SELECT actor, detail, summary, created_at FROM audit_events WHERE org_id = $1 AND type = $2 ORDER BY created_at", [org, type])).rows;
const blocked = (out: (string | null)[]) => out.every((m) => m?.includes("Aktarım durduruldu") && m.includes("Hiçbir kayıt yazılmadı"));
/** Dört bağlantının hiçbiri yazmamalı ve kaynak okunmadan durmalı. */
const expectNothingWritten = async (before: string) => {
  const reads = state.reads;
  expect(blocked(await syncAll())).toBe(true);
  expect(state.reads).toBe(reads);
  expect(await snapshot()).toBe(before);
};
/** 1.0.6 ve öncesi: kayıtlar var, kimlik kaydı yok. */
const forgetTrust = () => getDb().query("DELETE FROM audit_events WHERE org_id = $1 AND type LIKE 'erp12_source%'", [org]);

beforeAll(migrate);
afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  org = `org-${randomUUID().slice(0, 8)}`;
  Object.assign(state, { erp: shop(), onRead: null, identityVisible: true });
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,'Dükkan','retail')", [org]);
  ids = await ensureErp12Connectors(org);
});

describe("ERP12 ilk kurulum engellenmez", () => {
  it.each([0, 1, 19, 20])("%i ürünlü kaynak ilk kurulumda aktarılır ve kimliği kaydedilir", async (n) => {
    state.erp = shop({ n });
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect((await events(guard.ERP12_TRUSTED_EVENT)).length).toBe(1);
    expect((await events(guard.ERP12_BLOCKED_EVENT)).length).toBe(0);
  });

  it("hiç kayıt yazılmadan veritabanı değiştirilirse yine ilk kurulumdur", async () => {
    state.erp = { ...shop({ n: 0 }), days: new Map(), receipts: new Map() };
    expect(await sync("products")).toBeNull();
    state.erp = shop({ seed: 2, database: "ASIL" });
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect((await events(guard.ERP12_TRUSTED_EVENT)).length).toBe(2);
  });

  it("veritabanı kimliği okunamıyorsa ilk kurulum da durur", async () => {
    state.identityVisible = false;
    expect(await sync("products")).toContain("kimliği okunamadı");
    expect(JSON.parse(await snapshot())[0]).toEqual([]);
  });
});

describe("ERP12 kaynağı değişince hiçbir kayıt yazılmaz", () => {
  it.each([0, 1, 19, 20])("kayıtlı işletmede %i ürün varken başka işletme", async (n) => {
    state.erp = shop({ n });
    await syncAll();
    const before = await snapshot();
    state.erp = shop({ seed: 2, prefix: "Mal", database: "BASKA" });
    await expectNothingWritten(before);
    expect((await guard.reviewErp12Source(org))!.canContinue).toBe(false);
  });

  it.each([0, 1, 19, 20])("yeni kaynakta %i ürün varken", async (n) => {
    await syncAll();
    const before = await snapshot();
    state.erp = shop({ seed: 2, prefix: "Mal", n, database: "BASKA" });
    await expectNothingWritten(before);
    expect((await guard.reviewErp12Source(org))!.canContinue).toBe(false);
  });

  it.each<[string, () => FakeErp]>([
    ["farklı sunucu, aynı veritabanı adı", () => shop({ seed: 2, server: "BASKA-PC", prefix: "Mal" })],
    ["aynı sunucu, farklı veritabanı", () => shop({ seed: 2, database: "IKINCI", prefix: "Mal" })],
    ["aynı sunucu ve ad, silinip başka işletmeyle yeniden kurulmuş", () => shop({ seed: 2, prefix: "Mal" })],
    ["aynı sunucu ve ad, kimlik aynı ama fişler başka işletmenin", () => ({ ...shop(), receipts: shop({ seed: 2 }).receipts, days: shop({ seed: 2 }).days })],
    ["aynı ürün numaraları, farklı ürün adları", () => ({ ...shop(), products: shop({ prefix: "Mal" }).products })],
    ["aynı ürün kataloğunu kullanan ikinci işletme", () => shop({ seed: 2, database: "SUBE2" })],
  ])("%s", async (_name, other) => {
    await syncAll();
    const before = await snapshot();
    state.erp = other();
    await expectNothingWritten(before);
    // Doğru kaynağa dönünce kendiliğinden sürer.
    state.erp = shop();
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect(await snapshot()).toBe(before);
  });

  it("benzer katalog onayla da birleştirilemez: satış geçmişi uyuşmuyor", async () => {
    await syncAll();
    const before = await snapshot();
    state.erp = shop({ seed: 2, database: "SUBE2" });
    const review = (await guard.reviewErp12Source(org))!;
    expect(review.evidence.products).toEqual({ known: 40, compared: 40, matched: 40 });
    expect(review.canContinue).toBe(false);
    expect(await guard.approveErp12Source(org, { key: review.key, actor: "Samet", backup: "b" })).toBe("not_same_business");
    await expectNothingWritten(before);
  });

  it("ABYS'nin kopyasından ayrılmış işletme: eski fişler aynı, son günler farklı → onayla da birleşmez", async () => {
    await syncAll();
    const clone = shop({ database: "KOPYA", broker: "x" });
    for (const day of [...clone.days.keys()].slice(0, 4)) clone.days.set(day, 77);
    state.erp = clone;
    const review = (await guard.reviewErp12Source(org))!;
    expect(review.evidence.receipts).toEqual({ compared: 40, matched: 40 });
    expect(review.canContinue).toBe(false);
  });

  it("yeniden başlatmadan sonra da engellenir (karar veritabanındadır, bellekte değil)", async () => {
    await syncAll();
    const before = await snapshot();
    vi.resetModules();
    const fresh = await import("../src/lib/connectors/erp12-source-guard");
    expect(fresh.assertSameErp12Source).not.toBe(guard.assertSameErp12Source);
    state.erp = shop({ seed: 2, prefix: "Mal" });
    await expect(fresh.assertSameErp12Source((await getConnectorConfig(org, ids.sales))!)).rejects.toThrow("Aktarım durduruldu");
    await expectNothingWritten(before);
  });

  it("okuma sırasında veritabanı değiştirilirse okunan veri yazılmaz", async () => {
    await syncAll();
    const before = await snapshot();
    const reads = state.reads;
    state.erp.days.set(dayAgo(1), 9_999);
    state.onRead = () => { state.erp = shop({ seed: 2, prefix: "Mal" }); };
    expect(await sync("sales")).toContain("Aktarım durduruldu");
    expect(state.reads).toBe(reads + 1);
    expect(await snapshot()).toBe(before);
  });

  it.each<[string, () => FakeErp]>([
    ["başka veritabanıyla", () => shop({ seed: 2, prefix: "Mal" })],
    ["yerinde başka içerikle", () => ({ ...shop(), receipts: shop({ seed: 2 }).receipts })],
  ])("ilk kurulumun okuması sırasında %s değiştirilirse okunan veri yazılmaz", async (_name, other) => {
    state.onRead = () => { state.erp = other(); };
    expect(await sync("products")).toContain("Aktarım durduruldu");
    expect(JSON.parse(await snapshot())[0]).toEqual([]);
    // Sonraki tur yeni veritabanının kendi verisiyle ilk kurulum yapar.
    state.onRead = null;
    expect(await sync("products")).toBeNull();
  });

  it("güvenilen kaynakta her aktarıma yalnızca iki kısa sorgu ekler (kasaya yük)", async () => {
    await syncAll();
    state.queries = 0;
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect(state.queries).toBe(8);
  });

  it("tekrarlanan engel tek denetim kaydı üretir; hata mesajı veritabanını gösterir", async () => {
    await syncAll();
    state.erp = shop({ seed: 2, prefix: "Mal", database: "BASKA" });
    expect(await sync("sales")).toContain("BASKA (KASA\\SQL)");
    await syncAll();
    expect((await events(guard.ERP12_BLOCKED_EVENT)).length).toBe(1);
  });
});

describe("ERP12 kaynak onayı", () => {
  const moved = () => shop({ server: "YENI-PC", createdAt: "2026-12-20T10:00:00.000" });

  it("taşınan aynı işletme: onaysız durur, onaydan sonra aktarır; kim, ne zaman, hangi yedek kayıtlıdır", async () => {
    await syncAll();
    const before = await snapshot();
    state.erp = moved();
    await expectNothingWritten(before);
    const review = (await guard.reviewErp12Source(org))!;
    expect(review).toMatchObject({ canContinue: true, connected: { server: "YENI-PC", database: "DUKKAN", products: 40 }, previous: { server: "KASA\\SQL", database: "DUKKAN" } });
    expect(await guard.approveErp12Source(org, { key: "yanlis", actor: "Samet", backup: "b" })).toBe("source_changed");
    await expectNothingWritten(before);

    expect(await guard.approveErp12Source(org, { key: review.key, actor: "Samet", backup: "abys-db-source-change-1" })).toBe("approved");
    state.erp.days.set(dayAgo(0), 555);
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect(await snapshot()).not.toBe(before);
    const [approved] = await events(guard.ERP12_APPROVED_EVENT);
    expect(approved.actor).toBe("Samet");
    expect(JSON.parse(approved.detail)).toMatchObject({ key: review.key, server: "YENI-PC", database: "DUKKAN", backup: "abys-db-source-change-1" });
    expect(Math.abs(Date.now() - new Date(approved.created_at).getTime())).toBeLessThan(60_000);
    expect((await verifyAuditChain(org)).valid).toBe(true);
    // Onay yalnızca o kaynağadır.
    state.erp = shop({ seed: 2 });
    expect(blocked(await syncAll())).toBe(true);
  });

  it("onay ile okuma arasında kaynak değişirse onay geçersizdir", async () => {
    await syncAll();
    state.erp = moved();
    const review = (await guard.reviewErp12Source(org))!;
    state.erp = shop({ seed: 2 });
    expect(await guard.approveErp12Source(org, { key: review.key, actor: "Samet", backup: "b" })).toBe("source_changed");
  });

  it("toplu ad değişikliği (aynı fişler, aynı satışlar) onayla kabul edilir ve yeni adlar yazılır", async () => {
    await syncAll();
    state.erp = { ...shop(), products: shop({ prefix: "Yeni ad" }).products };
    const review = (await guard.reviewErp12Source(org))!;
    expect(review.canContinue).toBe(true);
    expect(await guard.approveErp12Source(org, { key: review.key, actor: "Samet", backup: "b" })).toBe("approved");
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect(await snapshot()).toContain("Yeni ad 7");
    expect(await syncAll()).toEqual([null, null, null, null]);
  });

  it("masaüstü ucu: anahtar ister, eksik kararı reddeder, 'başka işletme' kararı hiçbir şey yazmadan kaydedilir", async () => {
    const saved = process.env.ABYS_DESKTOP_TOKEN;
    const TOKEN = (process.env.ABYS_DESKTOP_TOKEN = "t".repeat(64));
    const call = async (body?: object, token = TOKEN) => {
      const req = new NextRequest("http://127.0.0.1/api/desktop/erp12/source", { method: body ? "POST" : "GET", headers: { "x-abys-desktop-token": token }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const res = await (body ? sourceRoute.POST(req) : sourceRoute.GET(req));
      return [res.status, await res.json()] as const;
    };
    // Masaüstü tek kurumludur: diğer testlerin kurumları bu sorguda görünmesin.
    await getDb().query("UPDATE organizations SET parent_id = $1 WHERE id <> $1", [org]);
    try {
      expect((await call(undefined, "x".repeat(64)))[0]).toBe(403);
      await syncAll();
      const before = await snapshot();
      state.erp = shop({ seed: 2, prefix: "Mal", database: "BASKA" });
      const [status, { review }] = await call();
      expect([status, review?.connected?.database, review?.canContinue]).toEqual([200, "BASKA", false]);
      expect(await call({ decision: "continue", key: review.key, actor: "Samet" })).toEqual([400, { error: "invalid_decision" }]);
      expect(await call({ decision: "continue", key: review.key, actor: "Samet", backup: "b" })).toEqual([409, { error: "not_same_business" }]);
      expect(await call({ decision: "separate", key: "baska", actor: "Samet", backup: "b" })).toEqual([409, { error: "source_changed" }]);
      expect(await call({ decision: "separate", key: review.key, actor: "Samet", backup: "b" })).toEqual([200, { outcome: "separated" }]);
      expect((await events(guard.ERP12_SEPARATED_EVENT)).length).toBe(1);
      await expectNothingWritten(before);
    } finally {
      if (saved === undefined) delete process.env.ABYS_DESKTOP_TOKEN;
      else process.env.ABYS_DESKTOP_TOKEN = saved;
    }
  });
});

describe("Kimlik kaydı olmayan sürümden yükseltme", () => {
  it("ürünler ve satış geçmişi uyuşuyorsa kullanıcıyı durdurmaz", async () => {
    await syncAll();
    await forgetTrust();
    expect(await syncAll()).toEqual([null, null, null, null]);
    expect((await events(guard.ERP12_TRUSTED_EVENT)).length).toBe(1);
  });
  it("katalog aynı ama satışlar farklıysa durur", async () => {
    await syncAll();
    await forgetTrust();
    const before = await snapshot();
    state.erp = shop({ seed: 2 });
    await expectNothingWritten(before);
  });
  it("20'den az ürün varsa aynı işletme de onay ister", async () => {
    state.erp = shop({ n: 19 });
    await syncAll();
    await forgetTrust();
    const before = await snapshot();
    await expectNothingWritten(before);
    const review = (await guard.reviewErp12Source(org))!;
    expect(review.canContinue).toBe(true);
    expect(await guard.approveErp12Source(org, { key: review.key, actor: "Samet", backup: "b" })).toBe("approved");
    expect(await syncAll()).toEqual([null, null, null, null]);
  });
});

it("kimlik sorguları yalnızca SELECT'tir ve numara dışında metin almaz", () => {
  for (const q of [guard.ERP12_OVERVIEW_QUERY, guard.ERP12_SAMPLE_PRODUCTS_QUERY, guard.erp12ReceiptEndsQuery("ASC"), guard.erp12ReceiptEndsQuery("DESC"), guard.erp12StateQuery([], []), guard.erp12StateQuery(["1", "2"], ["1"])]) {
    expect(readOnlyQueryViolation("mssql", q)).toBeNull();
  }
  expect(guard.erp12StateQuery(["1", "2); DROP TABLE x"], ["3", "x"])).toMatch(/f\.ID IN \(1\) .*s\.ID IN \(3\)$/);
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
