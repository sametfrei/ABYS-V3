import { getDb, migrate } from "../client";

/**
 * ERP/kaynak sistemlerden alınan kayıtların işlenmemiş (kanonik alanlarıyla)
 * görünümü. Yalnızca oturumdaki kurumun verisi okunur; bağlantı ayarları
 * (sırlar içerebilir) asla döndürülmez. Kayıtlar değiştirilmez.
 */
export interface SourceSummary {
  configId: string;
  name: string;
  connectorId: string;
  entities: { entity: string; count: number; lastSyncedAt: string | null }[];
}

export interface SourceRecordRow {
  externalId: string;
  entity: string;
  fields: Record<string, unknown>;
  sourceUpdatedAt: string | null;
  syncedAt: string;
}

/**
 * Arama kalıbı: ERP'de büyük harfle yazılmış "ÇİKOLATA", "çikolata" ya da
 * "cikolata" yazınca da bulunur. Metin düz aranır (özel karakterler kaçırılır);
 * yalnızca Türkçe harfler eş harfleriyle genişletilir. `~*` ile kullanılır ve
 * satır başına translate/lower çağrısından belirgin biçimde hızlıdır.
 */
const LETTER_GROUPS = ["iİıI", "cçCÇ", "gğGĞ", "oöOÖ", "sşSŞ", "uüUÜ"];
export function searchPattern(text: string): string {
  return [...text.normalize("NFC")]
    .map((c) => {
      const group = LETTER_GROUPS.find((g) => g.includes(c));
      if (group) return `[${group}]`;
      return /[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(c) ? `\\${c}` : c;
    })
    .join("");
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

export async function listSourceSummaries(orgId: string): Promise<SourceSummary[]> {
  await migrate();
  const rows = await getDb().query<{
    config_id: string;
    name: string;
    connector_id: string;
    entity: string;
    n: number;
    last: string | Date | null;
  }>(
    `SELECT c.id AS config_id, c.name, c.connector_id, r.entity, count(*)::int AS n,
            -- Değişmeyen kayıt yeniden yazılmaz: son eşitleme, son başarılı çalıştırmadır.
            GREATEST(max(r.synced_at), (SELECT max(s.finished_at) FROM connector_sync_runs s WHERE s.org_id = c.org_id AND s.config_id = c.id AND s.status = 'success')) AS last
       FROM connector_records r
       JOIN connector_configs c ON c.id = r.config_id AND c.org_id = r.org_id
      WHERE r.org_id = $1
      GROUP BY c.id, c.org_id, c.name, c.connector_id, r.entity
      ORDER BY c.name, r.entity`,
    [orgId]
  );
  const out = new Map<string, SourceSummary>();
  for (const r of rows.rows) {
    const s = out.get(r.config_id) ?? { configId: r.config_id, name: r.name, connectorId: r.connector_id, entities: [] };
    s.entities.push({ entity: r.entity, count: r.n, lastSyncedAt: iso(r.last) });
    out.set(r.config_id, s);
  }
  return [...out.values()];
}

/** Bağlantı bu kuruma mı ait? (Sayfa isteklerinde tüm özeti hesaplamadan doğrulama.) */
export async function sourceBelongsToOrg(orgId: string, configId: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query("SELECT 1 FROM connector_configs WHERE id = $1 AND org_id = $2", [configId, orgId]);
  return r.rows.length > 0;
}

export async function listSourceRecords(
  orgId: string,
  params: { configId: string; entity: string; query?: string; limit: number; offset: number }
): Promise<{ records: SourceRecordRow[]; hasMore: boolean; productNames: Record<string, string> }> {
  await migrate();
  const q = searchPattern(params.query?.trim() ?? "");
  // Satış/stok kayıtlarında yalnızca ürün kodu vardır: ada uyan ürünlerin kodlarıyla da aranır.
  let productIds: string[] = [];
  if (q && params.entity !== "product") {
    const products = await getDb().query<{ external_id: string }>(
      `SELECT DISTINCT external_id FROM connector_records
        WHERE org_id = $1 AND entity = 'product'
          AND (data->'fields'->>'name' ~* $2 OR data->'fields'->>'sku' ~* $2)`,
      [orgId, q]
    );
    productIds = products.rows.map((r) => r.external_id);
  }
  const rows = await getDb().query<{
    external_id: string;
    entity: string;
    data: { fields?: Record<string, unknown> } | string;
    source_updated_at: string | Date | null;
    synced_at: string | Date;
  }>(
    `SELECT external_id, entity, data, source_updated_at, synced_at
       FROM connector_records
      WHERE org_id = $1 AND config_id = $2 AND entity = $3
        AND ($4 = '' OR (data->'fields')::text ~* $4
             OR data->'fields'->>'productId' = ANY($7::text[]))
      ORDER BY synced_at DESC, external_id DESC
      LIMIT $5 OFFSET $6`,
    [orgId, params.configId, params.entity, q, params.limit + 1, params.offset, productIds]
  );
  const records = rows.rows.slice(0, params.limit).map((r) => {
    const data = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
    return {
      externalId: r.external_id,
      entity: r.entity,
      fields: data?.fields ?? {},
      sourceUpdatedAt: iso(r.source_updated_at),
      syncedAt: iso(r.synced_at)!,
    };
  });
  // Satış/stok satırlarında ürün kodunun yanında adı gösterilir (aynı kurumun ürün kayıtlarından).
  const ids = [...new Set(records.map((r) => r.fields.productId).filter((v): v is string | number => typeof v === "string" || typeof v === "number").map(String))];
  const productNames: Record<string, string> = {};
  if (ids.length && params.entity !== "product") {
    const names = await getDb().query<{ external_id: string; name: string | null }>(
      `SELECT DISTINCT ON (external_id) external_id, data->'fields'->>'name' AS name
         FROM connector_records
        WHERE org_id = $1 AND entity = 'product' AND external_id = ANY($2)
        ORDER BY external_id, synced_at DESC`,
      [orgId, ids]
    );
    for (const n of names.rows) if (n.name) productNames[n.external_id] = n.name;
  }
  return { records, hasMore: rows.rows.length > params.limit, productNames };
}
