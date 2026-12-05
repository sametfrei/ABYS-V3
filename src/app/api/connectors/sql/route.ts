import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Client } from "pg";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { getSector } from "@/lib/sectors";
import { insertDataset } from "@/lib/db/repos/data";
import { parseKpis } from "@/lib/kpi";
import { parseBody } from "@/lib/validation";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { toSqlResultCsv } from "@/lib/sql-result-csv";
import { localizedError, localizedErrorWith } from "@/lib/api-i18n";
import { lookup } from "dns/promises";
import {
  SQL_FORBIDDEN,
  adhocSqlDisabled,
  checkSqlShape,
  hasRowLockOrEscape,
  adhocSqlRequiresSecretRef,
  resolveSqlTarget,
} from "@/lib/connectors/sql-target-policy";
import { connectorSecretPolicyError } from "@/lib/connectors/secret-policy";

const MAX_ROWS = 5000;
const STATEMENT_TIMEOUT_MS = 10_000;
const FORBIDDEN_KEYWORDS = SQL_FORBIDDEN;

const postSchema = z
  .object({
    // Geriye uyumluluk: açık bağlantı dizesi. Önerilen: connectionStringEnvVar (sır referansı).
    connectionString: z.string().trim().min(1).max(2000).optional(),
    connectionStringEnvVar: z.string().trim().min(1).max(200).optional(),
    query: z.string().trim().min(1).max(20000),
    sectorId: z.string().trim().max(300).optional(),
  })
  .refine((b) => Boolean(b.connectionString) !== Boolean(b.connectionStringEnvVar), {
    message: "connectionString veya connectionStringEnvVar alanlarından tam olarak biri verilmeli.",
  });

type QueryCheck =
  | { ok: true; query: string }
  | {
      ok: false;
      key:
        | "api.connectors.querySingle"
        | "api.connectors.querySelectOnly"
        | "api.connectors.queryForbidden";
      params?: Record<string, string>;
    };

function normalizeReadOnlyQuery(raw: string): QueryCheck {
  let q = raw.trim();
  if (q.endsWith(";")) q = q.slice(0, -1).trimEnd();
  if (q.includes(";")) {
    return { ok: false, key: "api.connectors.querySingle" };
  }
  if (!/^(SELECT|WITH)\b/i.test(q)) {
    return { ok: false, key: "api.connectors.querySelectOnly" };
  }
  // Yorum, dollar-quote ve dengesiz parantez reddedilir; anahtar kelimeler
  // literal'lerden arındırılmış metinde aranır (P0.4).
  const shape = checkSqlShape(q);
  if (!shape.ok) {
    return { ok: false, key: "api.connectors.queryForbidden", params: { keyword: shape.reason } };
  }
  if (hasRowLockOrEscape(shape.stripped)) {
    return { ok: false, key: "api.connectors.queryForbidden", params: { keyword: "FOR UPDATE/UESCAPE" } };
  }
  const forbidden = shape.stripped.match(FORBIDDEN_KEYWORDS);
  if (forbidden) {
    return {
      ok: false,
      key: "api.connectors.queryForbidden",
      params: { keyword: forbidden[0].toUpperCase() },
    };
  }
  return { ok: true, query: q };
}

/**
 * SQL konnektörü (Faz 7): kullanıcı tanımlı bir Postgres bağlantısından
 * salt-okunur sorgu çalıştırır, sonucu veri seti olarak kaydeder.
 * connectionString hiçbir zaman denetim günlüğüne veya hata mesajına
 * yazılmaz — yalnızca host/veritabanı adı kaydedilir.
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }

  if (adhocSqlDisabled()) {
    return NextResponse.json(
      { error: "Ad-hoc SQL connector bu kurulumda kapatıldı (ABYS_SQL_ADHOC_CONNECTOR=disabled). Zamanlanmış SQL connector'ı kullanın." },
      { status: 403 }
    );
  }

  const parsed = await parseBody(req, postSchema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  let connectionString: string;
  if (body.connectionStringEnvVar) {
    const policyError = connectorSecretPolicyError(body.connectionStringEnvVar, session.orgId);
    if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });
    const resolved = process.env[body.connectionStringEnvVar];
    if (!resolved) {
      return NextResponse.json({ error: `Bağlantı sırrı ayarlanmamış: ${body.connectionStringEnvVar}` }, { status: 400 });
    }
    connectionString = resolved;
  } else if (adhocSqlRequiresSecretRef()) {
    return NextResponse.json(
      { error: "Açık bağlantı dizesi kabul edilmiyor; connectionStringEnvVar (ABYS_CONN_*) kullanın." },
      { status: 400 }
    );
  } else {
    connectionString = body.connectionString as string;
  }

  const sector = getSector(body.sectorId);
  if (!sector) {
    return localizedError(req, "api.scenarios.invalidSector", 400);
  }

  const queryCheck = normalizeReadOnlyQuery(body.query);
  if (!queryCheck.ok) {
    return localizedErrorWith(req, queryCheck.key, 400, queryCheck.params ?? {});
  }

  const resolvedTarget = await resolveSqlTarget(connectionString, async (hostname) =>
    (await lookup(hostname, { all: true })).map((r) => r.address)
  );
  if (!resolvedTarget.ok) {
    if (resolvedTarget.reason === "invalid_connection_string") {
      return localizedError(req, "api.connectors.invalidConnectionString", 400);
    }
    if (resolvedTarget.reason === "postgres_only") return localizedError(req, "api.connectors.postgresOnly", 400);
    return NextResponse.json(
      { error: `SQL hedefi reddedildi (${resolvedTarget.reason}). İç ağ hostları ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ile açıkça izinlenmelidir.` },
      { status: 400 }
    );
  }
  const sqlTarget = resolvedTarget.target;
  const [hostLabel, dbLabel] = [`${sqlTarget.host}:${sqlTarget.port}`, sqlTarget.database];

  const wrappedQuery = `SELECT * FROM (${queryCheck.query}) AS abys_sql_connector_subquery LIMIT ${MAX_ROWS}`;

  // Bağlantı çözülen IP'ye sabitlenir; TLS doğrulaması özgün host adıyla yapılır.
  const client = new Client({
    host: sqlTarget.address,
    port: sqlTarget.port,
    database: sqlTarget.database,
    user: sqlTarget.user,
    password: sqlTarget.password,
    ssl: sqlTarget.ssl,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    query_timeout: STATEMENT_TIMEOUT_MS,
    connectionTimeoutMillis: STATEMENT_TIMEOUT_MS,
    application_name: "abys-sql-connector",
  });

  let text: string;
  let rowCount: number;
  try {
    try {
      await client.connect();
    } catch {
      return localizedError(req, "api.connectors.connectFailed", 502);
    }

    let result;
    try {
      // Hedef sunucuda yazma, sorgu listesinden bağımsız olarak transaction düzeyinde engellenir.
      await client.query("BEGIN READ ONLY");
      result = await client.query(wrappedQuery);
    } catch (err) {
      const timedOut =
        (err instanceof Error && /timeout/i.test(err.message)) ||
        (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "57014");
      return NextResponse.json(
        { error: timedOut ? "Sorgu zaman aşımına uğradı (10sn)." : "Sorgu çalıştırılamadı." },
        { status: 502 }
      );
    }

    const fields = result.fields.map((f) => f.name);
    text = toSqlResultCsv(fields, result.rows as Record<string, unknown>[]);
    rowCount = result.rows.length;
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }

  if (!text.trim() || rowCount === 0) {
    return localizedError(req, "api.connectors.emptyResult", 400);
  }

  const kpis = parseKpis(text).map((k) => ({ label: k.label, value: k.value }));
  const datasetId = await insertDataset({
    orgId: session.orgId,
    sectorId: sector.id,
    sourceLabel: `SQL: ${hostLabel}/${dbLabel}`,
    rawContent: text,
    ingestedBy: session.displayName,
    kpis,
  });

  await recordAuditEvent({
    orgId: session.orgId,
    actor: session.displayName,
    type: "data_ingested",
    summary: `SQL konnektörü ile veri alındı: ${hostLabel}/${dbLabel} (${rowCount} satır, ${kpis.length} KPI)`,
    detail: datasetId,
  });

  return NextResponse.json({ datasetId, rowCount, kpiCount: kpis.length, status: "ok" });
}
