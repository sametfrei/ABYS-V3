"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { UserManagement } from "@/components/UserManagement";
import { ChangePassword } from "@/components/ChangePassword";
import { MfaSettings } from "@/components/MfaSettings";
import { SessionManagement } from "@/components/SessionManagement";
import { GovernancePolicySettings } from "@/components/GovernancePolicySettings";
import { useSession } from "@/lib/use-session";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
} from "@/lib/i18n";
import { hasPermission } from "@/lib/auth/permissions";
import {
  AI_MODE_KEYS,
  DATA_MODE_KEYS,
  loadRuntimeInfo,
  type RuntimeInfoLoadResult,
} from "@/lib/runtime-info-load";

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

export default function SettingsPage() {
  const locale = useLocale();
  const session = useSession();
  const [runtime, setRuntime] = useState<RuntimeInfoLoadResult | null>(null);
  const [runtimeReloadKey, setRuntimeReloadKey] = useState(0);
  const hasSession = Boolean(session);

  useEffect(() => {
    if (!hasSession) return;
    const controller = new AbortController();
    loadRuntimeInfo(fetch, controller.signal).then((result) => {
      if (!controller.signal.aborted && !(result.ok === false && result.aborted)) setRuntime(result);
    });
    return () => controller.abort();
  }, [hasSession, runtimeReloadKey]);

  if (session === undefined || session === null) return null;

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "settings.eyebrow")}
        title={t(locale, "settings.sessionTitle")}
        accent={t(locale, "settings.sessionAccent")}
        desc={t(locale, "settings.sessionSubtitle")}
      />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-2xl space-y-3 text-sm text-abys-ink">
        <p><span className="text-abys-muted">{t(locale, "settings.organization")} </span>{session.orgName}</p>
        <p><span className="text-abys-muted">{t(locale, "settings.user")} </span>{session.displayName}</p>
        <p><span className="text-abys-muted">{t(locale, "settings.role")} </span>{session.role}</p>
        {runtime === null && (
          <p role="status" className="text-abys-muted">{t(locale, "settings.runtimeLoading")}</p>
        )}
        {runtime?.ok === false && (
          <div role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            <p>{t(locale, "settings.runtimeLoadFailed")}</p>
            <button
              type="button"
              onClick={() => {
                // Yeniden denemede önceki sonuç temizlenir; eski mod bilgisi gösterilmez.
                setRuntime(null);
                setRuntimeReloadKey((k) => k + 1);
              }}
              className="mt-2 rounded-full border border-abys-critical/40 px-3 py-1 text-xs font-medium"
            >
              {t(locale, "settings.runtimeRetry")}
            </button>
          </div>
        )}
        {runtime?.ok === true && (
          <>
            <p>
              <span className="text-abys-muted">{t(locale, "settings.dataMode")} </span>
              {t(locale, DATA_MODE_KEYS[runtime.info.dataMode])}
              {runtime.info.dataMode === "live" && (
                <span className="text-abys-muted"> · {t(locale, "settings.dataMode.connectors", { count: runtime.info.enabledConnectors })}</span>
              )}
            </p>
            <p><span className="text-abys-muted">{t(locale, "settings.aiModeLabel")} </span>{t(locale, AI_MODE_KEYS[runtime.info.aiMode])}</p>
            <p>
              <span className="text-abys-muted">{t(locale, "settings.dbBackendLabel")} </span>
              {t(locale, runtime.info.dbBackend === "postgres" ? "settings.dbBackend.postgres" : "settings.dbBackend.pglite")}
            </p>
          </>
        )}
      </div>
      <ChangePassword />
      <MfaSettings />
      <SessionManagement />
      <GovernancePolicySettings />
      {hasPermission(session.role, "manage_users") && <UserManagement />}
    </div>
  );
}
