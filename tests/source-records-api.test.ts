import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-source-records-${process.pid}-${randomUUID()}`);

const state = vi.hoisted(() => ({ session: null as null | { role: string; orgId: string; userId: string; displayName: string } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "x" }) }) }));
vi.mock("@/lib/auth/core", async (orig) => ({ ...(await orig<object>()), getSession: async () => state.session }));

const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, upsertCanonicalRecords } = await import("../src/lib/db/repos/connectors");
const { GET } = await import("../src/app/api/source-records/route");

const ORG = "org-src-a";
const OTHER = "org-src-b";
const CONFIG = {
  kind: "rest" as const,
  baseUrl: "https://erp.example.test",
  path: "/products",
  authType: "none" as const,
  entity: "product" as const,
  idField: "id",
  fieldMap: {},
  pagination: { type: "none" as const },
};
let configA = "";
let configB = "";
const req = (q = "") => new NextRequest(`http://localhost/api/source-records${q}`);

describe("GET /api/source-records", () => {
  beforeAll(async () => {
    await migrate();
    for (const id of [ORG, OTHER]) await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [id]);
    configA = await createConnectorConfig({ orgId: ORG, connectorId: "rest-generic", name: "ERP12", config: CONFIG, createdBy: "t" });
    configB = await createConnectorConfig({ orgId: OTHER, connectorId: "rest-generic", name: "Diğer", config: CONFIG, createdBy: "t" });
    await upsertCanonicalRecords(
      ORG,
      configA,
      Array.from({ length: 7 }, (_, i) => ({ entity: "product" as const, externalId: `P${i}`, sourceUpdatedAt: null, fields: { name: i === 3 ? "Çikolata Bitter" : `Ürün ${i}`, price: 10 + i } }))
    );
    await upsertCanonicalRecords(OTHER, configB, [{ entity: "product", externalId: "X1", sourceUpdatedAt: null, fields: { name: "Gizli" } }]);
    await upsertCanonicalRecords(ORG, configA, [{ entity: "inventory", externalId: "S1", sourceUpdatedAt: null, fields: { productId: "P3", quantity: 4 } }, { entity: "inventory", externalId: "S2", sourceUpdatedAt: null, fields: { productId: "X1", quantity: 1 } }]);
  });

  it("oturum ve yetki ister", async () => {
    state.session = null;
    expect((await GET(req())).status).toBe(401);
    state.session = { role: "viewer-yok", orgId: ORG, userId: "u", displayName: "u" };
    expect((await GET(req())).status).toBe(403);
  });

  it("yalnızca kendi kurumunun kaynak özetini döner; bağlantı ayarlarını döndürmez", async () => {
    state.session = { role: "ceo", orgId: ORG, userId: "u", displayName: "u" };
    const body = await (await GET(req())).json();
    expect(body.sources).toEqual([{ configId: configA, name: "ERP12", connectorId: "rest-generic", entities: [expect.objectContaining({ entity: "inventory", count: 2 }), expect.objectContaining({ entity: "product", count: 7 })] }]);
    expect(JSON.stringify(body)).not.toContain("baseUrl");
  });

  it("sayfalar, arar ve büyük-küçük harf / Türkçe karakterle eşleşir", async () => {
    state.session = { role: "ceo", orgId: ORG, userId: "u", displayName: "u" };
    const first = await (await GET(req(`?configId=${configA}&entity=product&limit=5`))).json();
    expect(first.records).toHaveLength(5);
    expect(first.hasMore).toBe(true);
    const second = await (await GET(req(`?configId=${configA}&entity=product&limit=5&offset=5`))).json();
    expect(second.records).toHaveLength(2);
    expect(second.hasMore).toBe(false);
    const found = await (await GET(req(`?configId=${configA}&entity=product&q=${encodeURIComponent("çikolata")}`))).json();
    expect(found.records.map((r: { externalId: string }) => r.externalId)).toEqual(["P3"]);
    expect(found.records[0].fields).toEqual({ name: "Çikolata Bitter", price: 13 });
  });

  it("stok satırlarında ürün adını yalnızca kendi kurumunun ürünlerinden ekler", async () => {
    state.session = { role: "ceo", orgId: ORG, userId: "u", displayName: "u" };
    const body = await (await GET(req(`?configId=${configA}&entity=inventory`))).json();
    expect(body.productNames).toEqual({ P3: "Çikolata Bitter" });
  });

  it("stok kaydını ürün adıyla bulur; büyük harf ve Türkçe harf farkı aramayı bozmaz", async () => {
    state.session = { role: "ceo", orgId: ORG, userId: "u", displayName: "u" };
    const ids = async (entity: string, q: string) =>
      (await (await GET(req(`?configId=${configA}&entity=${entity}&q=${encodeURIComponent(q)}`))).json()).records.map((r: { externalId: string }) => r.externalId);
    for (const q of ["çikolata", "ÇİKOLATA", "cikolata", "BITTER"]) expect(await ids("inventory", q), q).toEqual(["S1"]);
    expect(await ids("product", "ÇİKOLATA")).toEqual(["P3"]);
    // Özel karakterler kalıp değil düz metindir.
    for (const q of [".*", "(", "[a", "\\\\", "Ürün.4", "%"]) expect(await ids("product", q), q).toEqual([]);
    // Başka kurumun ürün adı ("Gizli" = X1) bu kurumun kaydını eşleştirmez.
    expect(await ids("inventory", "gizli")).toEqual([]);
  });

  it("başka kurumun bağlantısını 404 ile reddeder; geçersiz parametre 400", async () => {
    state.session = { role: "ceo", orgId: ORG, userId: "u", displayName: "u" };
    expect((await GET(req(`?configId=${configB}&entity=product`))).status).toBe(404);
    for (const q of ["?configId=../x&entity=product", "?configId=&entity=product", `?configId=${configA}&entity=nope`, `?configId=${configA}&entity=product&limit=500`, `?configId=${configA}&entity=product&offset=-1`, `?configId=${configA}&entity=product&q=${"a".repeat(81)}`]) {
      expect((await GET(req(q))).status, q).toBe(400);
    }
  });
});
