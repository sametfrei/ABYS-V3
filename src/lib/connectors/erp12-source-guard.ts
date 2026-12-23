import { createHash } from "node:crypto";
import * as mssql from "mssql";
import { getDb } from "@/lib/db/client";
import { listConnectorConfigs, type ConnectorConfigRow } from "@/lib/db/repos/connectors";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { createConnectorSyncContext } from "./context";
import { getAdapter } from "./registry";
import { ERP12_CONNECTION_ENV } from "./templates/erp12-sqlserver";
import type { SqlConnectorConfig } from "./types";

/**
 * Yanlış veritabanı koruması. ERP12 kimlikleri yalnızca kendi veritabanında anlamlıdır:
 * başka işletmenin (ya da ürünleri yeniden numaralanmış bir kopyanın) verisi aynı
 * numaralarla gelip ABYS'deki geçmişin üstüne yazılırdı. Bağlanılan veritabanı
 * değiştiğinde ilk aktarımdan ÖNCE ürün adları kayıtlı olanlarla karşılaştırılır;
 * uyuşmuyorsa hiçbir kayıt yazılmaz.
 */

export const ERP12_SOURCE_EVENT = "erp12_source_verified";
const MIN_PRODUCTS = 20;
const MIN_MATCH = 0.5;

export const ERP12_DIFFERENT_SOURCE =
  "Bağlanılan ERP12 veritabanındaki ürünler ABYS'de kayıtlı ürünlerle uyuşmuyor; başka bir işletmeye ait olabilir. " +
  "Veriler karışmasın diye hiçbir kayıt aktarılmadı. Daha önce yanlış veritabanına bağlanıldıysa " +
  "'Yedekten geri yükle' ile o bağlantıdan önceki yedeğe dönüp yeniden bağlanın.";

const normalize = (name: string | null | undefined) => (name ?? "").normalize("NFC").trim().toLocaleLowerCase("tr").replace(/\s+/g, " ");

/** Kanıt azsa (20'den az ürün) engellenmez; kimliklerin en az yarısı aynı ada sahip olmalıdır. */
export function sameProductCatalog(stored: ReadonlyMap<string, string | null>, incoming: ReadonlyMap<string, string | null>): boolean {
  const smaller = Math.min(stored.size, incoming.size);
  if (smaller < MIN_PRODUCTS) return true;
  let matched = 0;
  for (const [id, name] of incoming) {
    const before = stored.get(id);
    if (before !== undefined && normalize(before) === normalize(name)) matched++;
  }
  return matched / smaller >= MIN_MATCH;
}

/** Sunucu + veritabanı adının parmak izi (parola ve kullanıcı girmez); ayrıştırılamazsa null. */
export function erp12SourceKey(connectionString: string): string | null {
  try {
    const c = mssql.ConnectionPool.parseConnectionString(connectionString);
    if (!c.database) return null;
    const instance = (c.options as { instanceName?: string } | undefined)?.instanceName ?? "";
    return createHash("sha256").update([c.server, instance, c.database].join("|").toLowerCase()).digest("hex").slice(0, 32);
  } catch {
    return null;
  }
}

const isErp12 = (c: ConnectorConfigRow) =>
  c.connectorId === "sqlserver" && c.config.kind === "sql" && (c.config as SqlConnectorConfig).connectionStringEnvVar === ERP12_CONNECTION_ENV;

const verified = globalThis as typeof globalThis & { __abysErp12Source?: Map<string, string> };

/** ERP12 bağlantısının ilk okumasından önce çağrılır; farklı bir işletme görünüyorsa fırlatır. */
export async function assertSameErp12Source(row: ConnectorConfigRow): Promise<void> {
  if (!isErp12(row)) return;
  const key = erp12SourceKey(createConnectorSyncContext(row, null).resolveSecret(ERP12_CONNECTION_ENV) ?? "");
  if (!key) return;
  const cache = (verified.__abysErp12Source ??= new Map());
  if (cache.get(row.orgId) === key) return;

  const db = getDb();
  const last = await db.query<{ detail: string | null }>(
    "SELECT detail FROM audit_events WHERE org_id = $1 AND type = $2 ORDER BY created_at DESC LIMIT 1",
    [row.orgId, ERP12_SOURCE_EVENT]
  );
  if (last.rows[0]?.detail !== key) {
    const products = (await listConnectorConfigs(row.orgId)).find((c) => isErp12(c) && (c.config as SqlConnectorConfig).entity === "product");
    if (products) {
      const stored = await db.query<{ id: string; name: string | null }>(
        "SELECT external_id AS id, data->'fields'->>'name' AS name FROM connector_records WHERE org_id = $1 AND config_id = $2 AND entity = 'product'",
        [row.orgId, products.id]
      );
      if (stored.rows.length >= MIN_PRODUCTS) {
        const outcome = await getAdapter("sqlserver")!.sync(products.config, createConnectorSyncContext(products, null));
        const incoming = new Map(outcome.records.map((r) => [r.externalId, r.fields.name === null || r.fields.name === undefined ? null : String(r.fields.name)]));
        if (!sameProductCatalog(new Map(stored.rows.map((r) => [r.id, r.name])), incoming)) throw new Error(ERP12_DIFFERENT_SOURCE);
      }
    }
    await recordAuditEvent({ orgId: row.orgId, actor: "ABYS", type: ERP12_SOURCE_EVENT, summary: "ERP12 veritabanı doğrulandı", detail: key });
  }
  cache.set(row.orgId, key);
}
