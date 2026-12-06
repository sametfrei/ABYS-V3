import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { resolveBitrixConfig } from "@/lib/integrations/bitrix24/config";
import { runDemoSync, runLiveSync, type SyncRunResult } from "@/lib/integrations/bitrix24/sync";
import {
  ensureBitrixConnectorConfig,
  getLastBitrixSyncRun,
  recordBitrixSyncRun,
} from "@/lib/db/repos/bitrix24";
import { quarantineIssue } from "@/lib/db/repos/data-quality";
import { upsertCanonicalRecords } from "@/lib/db/repos/connectors";
import { localizedErrorFromCookies, permissionDenied, publicBitrixMessage, resolveServerLocale } from "@/lib/api-i18n";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { localizeServerMessage } from "@/lib/server-messages";

/**
 * Demo modda sentetik Bitrix24 kayıtlarını mapper/sync zincirinden geçirir;
 * live modda gerçek senkron başlatır (kimlik bilgisi eksikse ağa hiç
 * çıkmadan credentials_missing döner — bkz. runLiveSync). Sonuç ayrı bir
 * tabloya değil, mevcut denetim günlüğüne yazılır (bkz. repos/bitrix24.ts).
 */
export async function POST() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return await permissionDenied("ingest_data");
  }

  const config = resolveBitrixConfig();
  let result: SyncRunResult;
  if (config.mode === "demo") {
    result = runDemoSync(config);
  } else {
    const lastRun = await getLastBitrixSyncRun(session.orgId);
    const previousCursor = lastRun?.mode === "live" ? lastRun.cursor : {};
    result = await runLiveSync(config, previousCursor);
  }

  let persistedCount = 0;
  try {
    const configId = await ensureBitrixConnectorConfig(session.orgId, session.displayName);
    persistedCount = await upsertCanonicalRecords(session.orgId, configId, result.canonicalRecords ?? []);
  } catch (err) {
    result = {
      ...result,
      status: "error",
      errors: [
        ...result.errors,
        {
          entity: "config",
          // Kalıcı veri (çalıştırma kaydı/karantina) Türkçe kaynak metinle tutulur; yalnızca bilinen
          // alan mesajı taşınır, SQL/sürücü ayrıntısı istemciye ve karantinaya yazılmaz (sunucu günlüğünde).
          message: `Kanonik kayıtlar kalıcılaştırılamadı: ${knownDetail(err)}`,
        },
      ],
    };
  }

  await recordBitrixSyncRun(session.orgId, session.displayName, result, persistedCount);

  // Senkron hatalarını karantinaya yaz: sessizce kaybolmasın, veri kalitesi
  // ekranında operatör görsün. Karantina yazımı senkron yanıtını düşürmemeli.
  let quarantined = 0;
  for (const err of result.errors) {
    try {
      await quarantineIssue({
        orgId: session.orgId,
        source: "bitrix24",
        entity: err.entity,
        reason: err.message,
      });
      quarantined++;
    } catch {
      // Karantina kaydı başarısız olsa da senkron sonucu döner.
    }
  }

  const locale = await resolveServerLocale();
  const publicResult = {
    runId: result.runId,
    mode: result.mode,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    status: result.status,
    importedCounts: result.importedCounts,
    // Kalıcı kayıt Türkçe kaynak metni korur; yanıt istek dilinde, bilinmeyen metin yedek anahtarla.
    errors: result.errors.map((e) => ({ ...e, message: publicBitrixMessage(e.message, locale) })),
    cursor: result.cursor,
  };
  return NextResponse.json({ ...publicResult, persistedCount, quarantined });
}

function knownDetail(err: unknown): string {
  // Kalıcı kayıtta Türkçe kaynak metin tutulur (yalnızca katalogdaki mesaj); yanıtta istek diline çevrilir.
  if (err instanceof Error && localizeServerMessage(err.message, "tr") !== null) return err.message;
  logSafeServerError("bitrix24/sync", err);
  return "bilinmeyen hata";
}
