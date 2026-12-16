import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { CanonicalRecord } from "../src/lib/connectors/types";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-bulk-upsert-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, upsertCanonicalRecordsVersioned } = await import("../src/lib/db/repos/connectors");

const ORG_BULK = "org-bulk-upsert";
const ORG_SEQ = "org-seq-upsert";
const CONFIG = {
  kind: "rest" as const,
  baseUrl: "https://bulk.example.test",
  path: "/products",
  authType: "none" as const,
  entity: "product" as const,
  idField: "id",
  fieldMap: {},
  pagination: { type: "none" as const },
};

let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

/** Tur içinde kimlik tekrarı yok (toplu yolun koşulu); turlar arasında aynı kimlikler farklı sürümlerle tekrar gelir. */
function batch(round: number): CanonicalRecord[] {
  const ids = [...new Set(Array.from({ length: 30 }, () => String(1 + Math.floor(rnd() * 25))))];
  const times = [null, "2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z", "geçersiz-tarih"];
  return ids.map((id) => ({
    entity: "product",
    externalId: id,
    sourceUpdatedAt: pick(times),
    fields: {
      name: `Ürün ${id}`,
      price: pick([10, 12, 15]),
      ...(rnd() < 0.6 ? { sku: pick([`SKU-${id}`, `SKU-${id}`, `SKU-X${round % 3}`]) } : {}),
      ...(rnd() < 0.2 ? { email: `p${id}@example.test` } : {}),
    },
  }));
}

async function snapshot(orgId: string, configId: string) {
  const db = getDb();
  const canon = new Map<string, string>();
  const norm = (id: string) => {
    if (!canon.has(id)) canon.set(id, `c${canon.size}`);
    return canon.get(id)!;
  };
  const records = await db.query<{ entity: string; external_id: string; data: unknown; s: string | null }>(
    `SELECT entity, external_id, data, source_updated_at::text AS s FROM connector_records
      WHERE org_id = $1 AND config_id = $2 ORDER BY entity, external_id`,
    [orgId, configId]
  );
  const links = await db.query<{ entity: string; source_external_id: string; canonical_entity_id: string; match_strategy: string; match_confidence: number }>(
    `SELECT entity, source_external_id, canonical_entity_id, match_strategy, match_confidence FROM canonical_entity_links
      WHERE org_id = $1 AND source_config_id = $2 ORDER BY entity, source_external_id`,
    [orgId, configId]
  );
  const history = await db.query<{ external_id: string; n: number; datas: string }>(
    `SELECT external_id, count(*)::int AS n, string_agg(data::text || '@' || coalesce(source_updated_at::text, '-'), '|' ORDER BY data::text, source_updated_at) AS datas
       FROM connector_record_history WHERE org_id = $1 AND config_id = $2 GROUP BY external_id ORDER BY external_id`,
    [orgId, configId]
  );
  const issues = await db.query<{ code: string; source_ref: string; n: number }>(
    `SELECT code, source_ref, count(*)::int AS n FROM data_quality_issues
      WHERE org_id = $1 GROUP BY code, source_ref ORDER BY code, source_ref`,
    [orgId]
  );
  return {
    records: records.rows,
    links: links.rows.map((l) => ({ ...l, canonical_entity_id: l.match_strategy === "source-identity" ? "src" : l.canonical_entity_id.length > 0 ? norm(l.canonical_entity_id) : "" })),
    history: history.rows,
    issues: issues.rows,
  };
}

describe("kanonik kayıt yazımı: toplu yol sıralı yolla eşdeğer", () => {
  let configBulk = "";
  let configSeq = "";
  beforeAll(async () => {
    await migrate();
    for (const [id, name] of [[ORG_BULK, "Bulk"], [ORG_SEQ, "Seq"]]) {
      await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, name]);
    }
    configBulk = await createConnectorConfig({ orgId: ORG_BULK, connectorId: "rest-generic", name: "b", config: CONFIG, createdBy: "t" });
    configSeq = await createConnectorConfig({ orgId: ORG_SEQ, connectorId: "rest-generic", name: "s", config: CONFIG, createdBy: "t" });
  });

  it("rastgele sürüm, ret, tekrar ve kimlik değişimi senaryolarında aynı sonuç ve aynı veritabanı durumu", async () => {
    for (let round = 0; round < 25; round++) {
      const records = batch(round);
      const bulk = await upsertCanonicalRecordsVersioned(ORG_BULK, configBulk, records);
      const seq = await upsertCanonicalRecordsVersioned(ORG_SEQ, configSeq, records, undefined, { forceSequential: true });
      expect({ ...bulk, accepted: bulk.accepted.map((r) => r.externalId) }, `tur ${round}`).toEqual({
        ...seq,
        accepted: seq.accepted.map((r) => r.externalId),
      });
    }
    const a = await snapshot(ORG_BULK, configBulk);
    const b = await snapshot(ORG_SEQ, configSeq);
    expect(a.records.length).toBeGreaterThan(10);
    expect(a.issues.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });
});
