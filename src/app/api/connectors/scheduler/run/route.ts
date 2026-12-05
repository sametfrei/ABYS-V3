import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { runDueConnectorSyncs } from "@/lib/connectors/scheduler";
import { localizedError } from "@/lib/api-i18n";
import { runDueExternalSyncs } from "@/lib/external/sync";
import { runDueSignalSlaReminders } from "@/lib/db/repos/data";

/** Dış veri senkronu ayrı bir hata alanıdır: başarısızlığı konnektör çalıştırmasını bozmaz. */
async function signalSlaSummary(params: { orgId?: string }) {
  try {
    return await runDueSignalSlaReminders({ orgId: params.orgId, limit: 100 });
  } catch {
    return { scanned: 0, sent: 0, error: "signal_sla_reminders_failed" };
  }
}

async function externalSummary(params: { orgId?: string; actor: string }) {
  try {
    return await runDueExternalSyncs({ ...params, limit: 3 });
  } catch {
    return { claimed: 0, results: [], error: "external_sync_failed" };
  }
}

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST — zamanı gelen konnektörleri çalıştırır.
 *
 * Cron/worker, `ABYS_SCHEDULER_TOKEN` ile tüm organizasyonları çalıştırabilir.
 * Oturumlu kullanıcı yalnızca kendi organizasyonunun zamanlanmış işlerini
 * tetikleyebilir; çapraz-tenant çalıştırma yetkisi tanımlı değildir.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const limit = Math.max(
    1,
    Math.min(20, Number(req.nextUrl.searchParams.get("limit") ?? "5") || 5)
  );

  if (authHeader !== null) {
    const expected = process.env.ABYS_SCHEDULER_TOKEN;
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!expected || !token || !safeTokenEqual(token, expected)) {
      return localizedError(req, "api.connectors.invalidSchedulerId", 401);
    }
    const summary = await runDueConnectorSyncs({ limit, actor: "system:scheduler" });
    const external = await externalSummary({ actor: "system:scheduler" });
    const signalSla = await signalSlaSummary({});
    return NextResponse.json({ ...summary, external, signalSla });
  }

  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }
  const summary = await runDueConnectorSyncs({
    orgId: session.orgId,
    limit,
    actor: session.displayName,
  });
  const external = await externalSummary({ orgId: session.orgId, actor: session.displayName });
  const signalSla = await signalSlaSummary({ orgId: session.orgId });
  return NextResponse.json({ ...summary, external, signalSla });
}
