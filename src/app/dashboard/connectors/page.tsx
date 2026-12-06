"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { buildSoapConfigPayload, soapFieldsFromWsdl, type WsdlDiscoveryView } from "@/lib/connectors/soap-form";
import {
  classifyConnectorError,
  retryAdvice,
  summarizeConnectorRuns,
} from "@/lib/connector-run-health";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

interface Definition {
  id: string;
  label: string;
  category: string;
  status: "ready" | "requires-credentials" | "planned";
  authType: string;
  entities: string[];
  note: string;
  labelEn?: string;
  noteEn?: string;
}

interface ConnectorConfigRow {
  id: string;
  connectorId: string;
  name: string;
  configVersion: number;
  enabled: boolean;
  scheduleIntervalMinutes: number | null;
  nextRunAt: string | null;
  lastScheduledAt: string | null;
  createdAt: string;
  config: {
    kind?: "rest" | "sql" | "file" | "soap";
    endpointUrl?: string;
    operation?: string;
    driver?: "postgres" | "mssql" | "mysql";
    baseUrl?: string;
    path?: string;
    entity: string;
    authType?: string;
    connectionStringEnvVar?: string;
  };
}

interface SyncRun {
  id: string;
  status: string;
  trigger: "manual" | "scheduled";
  startedAt: string;
  finishedAt: string | null;
  pages: number;
  readCount: number;
  writtenCount: number;
  skippedCount: number;
  rejectedCount: number;
  checkpoint: string | null;
  error: string | null;
  warnings: string[];
  sourceSchema: { path: string; types: Record<string, number>; observations: number }[];
  mappingSuggestions: {
    canonicalField: string;
    sourcePath: string;
    confidence: number;
    reason: string;
  }[];
}

interface PromotionCounts {
  kpiObservations: number;
  processEvents: number;
}

interface SchedulerRunSummary {
  dueCount: number;
  succeeded: number;
  failed: number;
  skipped: number;
  outcomes: {
    configId: string;
    intelligence?: {
      status: "success" | "skipped" | "failed";
      signals?: { generated: number };
      decisionCases?: { generated: number };
    };
  }[];
}

interface SchedulerHealth {
  checkedAt: string;
  summary: {
    scheduledCount: number;
    dueCount: number;
    overdueCount: number;
    staleRunningCount: number;
    failingCount: number;
    nextRunAt: string | null;
    lastSuccessAt: string | null;
  };
  connectors: Array<{
    configId: string;
    status: string;
    overdueMinutes: number;
    consecutiveFailures: number;
  }>;
}

interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  httpStatus: number | null;
  recordsSeen: number;
  observedFields: { path: string }[];
  missingMappedFields: string[];
  warnings: string[];
  error: string | null;
}

interface MappingReview {
  configId: string;
  name: string;
  entity: string;
  currentVersion: number;
  currentFieldMap: Record<string, string>;
  currentKpiFieldMap: Record<string, string>;
  currentComputedKpiMap: Record<string, string>;
  latestRun: { id: string; status: string; finishedAt: string | null; sourceFieldCount: number } | null;
  observedFields: string[];
  suggestions: { canonicalField: string; sourcePath: string; confidence: number; reason: string }[];
  acceptedSuggestionCount: number;
  suggestedSuggestionCount: number;
  conflicts: { canonicalField: string; candidates: { sourcePath: string; confidence: number }[] }[];
  proposedFieldMap: Record<string, string>;
  unmappedObservedFields: string[];
  versions: {
    id: string;
    version: number;
    changeSummary: string;
    sourceRunId: string | null;
    approvedSuggestionCount: number;
    createdBy: string;
    createdAt: string;
  }[];
}

const STATUS_LABEL: Record<string, ShellKey> = {
  ready: "connectors.statusReady",
  "requires-credentials": "connectors.statusRequiresCredentials",
  planned: "connectors.statusPlanned",
};

const SCHEDULE_STATUS_LABEL: Record<string, ShellKey> = {
  healthy: "connectors.scheduleHealthy",
  due: "connectors.scheduleDue",
  overdue: "connectors.scheduleOverdue",
  running: "connectors.scheduleRunning",
  stale: "connectors.scheduleStale",
  failing: "connectors.scheduleFailing",
  unscheduled: "connectors.scheduleUnscheduled",
};

const RUN_STATUS_LABEL: Record<string, ShellKey> = {
  success: "connectors.runStatusSuccess",
  failed: "connectors.runStatusFailed",
  running: "connectors.runStatusRunning",
};

const STATUS_STYLE: Record<string, string> = {
  ready: "bg-abys-healthy-soft text-abys-healthy",
  "requires-credentials": "bg-abys-warning-soft text-abys-warning",
  planned: "bg-abys-cream text-abys-muted",
};

const SCHEDULE_HEALTH_STYLE: Record<string, string> = {
  healthy: "bg-abys-healthy-soft text-abys-healthy",
  due: "bg-abys-warning-soft text-abys-warning",
  overdue: "bg-abys-warning-soft text-abys-warning",
  running: "bg-abys-accent/10 text-abys-accent",
  stale: "bg-abys-warning-soft text-abys-warning",
  failing: "bg-abys-warning-soft text-abys-warning",
  unscheduled: "bg-abys-cream text-abys-muted",
};

/** Genel REST adaptörünü kullanan sağlayıcılar; REST formu yalnızca bunlarda açılır. */
const REST_PROVIDER_IDS = new Set([
  "rest-generic", "sap", "oracle", "dynamics", "salesforce", "hubspot", "netsuite", "odoo", "infor", "ifs", "sage",
]);

const ENTITIES = [
  { value: "customer", labelKey: "connectors.entityCustomer" },
  { value: "supplier", labelKey: "connectors.entitySupplier" },
  { value: "employee", labelKey: "connectors.entityEmployee" },
  { value: "product", labelKey: "connectors.entityProduct" },
  { value: "order", labelKey: "connectors.entityOrder" },
  { value: "invoice", labelKey: "connectors.entityInvoice" },
  { value: "payment", labelKey: "connectors.entityPayment" },
  { value: "account", labelKey: "connectors.entityAccount" },
  { value: "project", labelKey: "connectors.entityProject" },
  { value: "inventory", labelKey: "connectors.entityInventory" },
  { value: "order_line", labelKey: "connectors.entityOrderLine" },
  { value: "production_run", labelKey: "connectors.entityProductionRun" },
  { value: "resource_usage", labelKey: "connectors.entityResourceUsage" },
  { value: "shipment", labelKey: "connectors.entityShipment" },
  { value: "asset_failure", labelKey: "connectors.entityAssetFailure" },
  { value: "cash_movement", labelKey: "connectors.entityCashMovement" },
  { value: "shift", labelKey: "connectors.entityShift" },
  { value: "measurement", labelKey: "connectors.entityMeasurement" },
  { value: "zone_balance", labelKey: "connectors.entityZoneBalance" },
  { value: "price_history", labelKey: "connectors.entityPriceHistory" },
  { value: "event", labelKey: "connectors.entityEvent" },
  { value: "production_batch", labelKey: "connectors.entityProductionBatch" },
  { value: "trip", labelKey: "connectors.entityTrip" },
  { value: "flight_leg", labelKey: "connectors.entityFlightLeg" },
  { value: "aircraft_turnaround", labelKey: "connectors.entityAircraftTurnaround" },
  { value: "care_unit_period", labelKey: "connectors.entityCareUnitPeriod" },
  { value: "service_request", labelKey: "connectors.entityServiceRequest" },
  { value: "procurement_process", labelKey: "connectors.entityProcurementProcess" },
  { value: "budget_line", labelKey: "connectors.entityBudgetLine" },
] as const;

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

function formatMessage(
  locale: Locale,
  key: ShellKey,
  values: Record<string, string | number>
): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    t(locale, key)
  );
}

function formatScheduleInterval(minutes: number | null, locale: Locale): string {
  if (minutes === null) return t(locale, "connectors.scheduleOff");
  if (minutes < 60) return formatMessage(locale, "connectors.durationMinutes", { count: minutes });
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainingMinutes = minutes % 60;
  const parts = [
    days > 0 ? formatMessage(locale, "connectors.durationDays", { count: days }) : "",
    hours > 0 ? formatMessage(locale, "connectors.durationHours", { count: hours }) : "",
    remainingMinutes > 0
      ? formatMessage(locale, "connectors.durationMinutes", { count: remainingMinutes })
      : "",
  ].filter(Boolean);
  return parts.join(" ");
}

function formatDateTime(value: string | null, locale: Locale): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(locale);
}

export default function ConnectorsPage() {
  const locale = useLocale();
  const [definitions, setDefinitions] = useState<Definition[] | null>(null);
  const [configs, setConfigs] = useState<ConnectorConfigRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiPath, setApiPath] = useState("");
  const [sqlConnectionStringEnvVar, setSqlConnectionStringEnvVar] = useState("ERP_READONLY_DATABASE_URL");
  const [sqlQuery, setSqlQuery] = useState("");
  const [sqlCheckpointParam, setSqlCheckpointParam] = useState(false);
  const [authType, setAuthType] = useState("none");
  const [secretEnvVar, setSecretEnvVar] = useState("");
  const [oauth2TokenUrl, setOauth2TokenUrl] = useState("");
  const [oauth2ClientIdEnvVar, setOauth2ClientIdEnvVar] = useState("");
  const [oauth2Scope, setOauth2Scope] = useState("");
  const [entity, setEntity] = useState("customer");
  const [idField, setIdField] = useState("id");
  const [recordsPath, setRecordsPath] = useState("data");
  const [updatedAtField, setUpdatedAtField] = useState("updated_at");
  const [paginationType, setPaginationType] = useState("page");
  const [pageParam, setPageParam] = useState("page");
  const [limitParam, setLimitParam] = useState("limit");
  const [pageSize, setPageSize] = useState("100");
  const [nextLinkPath, setNextLinkPath] = useState("@odata.nextLink");
  const [fieldMapText, setFieldMapText] = useState('{ "name": "name", "email": "email" }');
  const [kpiFieldMapText, setKpiFieldMapText] = useState("{}");
  const [computedKpiMapText, setComputedKpiMapText] = useState("{}");
  const [kpiObservedAtField, setKpiObservedAtField] = useState("");
  const [eventTypeField, setEventTypeField] = useState("");
  const [eventSubjectField, setEventSubjectField] = useState("");
  const [eventTimeField, setEventTimeField] = useState("");
  // SOAP formu: REST alanlarından ayrı tutulur; sır değeri değil yalnızca ortam değişkeni adı girilir.
  const [soapEndpointUrl, setSoapEndpointUrl] = useState("");
  const [soapVersion, setSoapVersion] = useState("1.1");
  const [soapAction, setSoapAction] = useState("");
  const [soapOperation, setSoapOperation] = useState("");
  const [soapOperationNamespace, setSoapOperationNamespace] = useState("");
  const [soapResponseElement, setSoapResponseElement] = useState("");
  const [soapParametersText, setSoapParametersText] = useState("{}");
  const [soapAuthType, setSoapAuthType] = useState("basic");
  const [soapSecretEnvVar, setSoapSecretEnvVar] = useState("");
  const [soapApiKeyHeader, setSoapApiKeyHeader] = useState("X-Api-Key");
  const [soapRecordsPath, setSoapRecordsPath] = useState("");
  const [soapUpdatedSinceParam, setSoapUpdatedSinceParam] = useState("");
  const [soapMaxRecords, setSoapMaxRecords] = useState("");
  const [soapPaginationType, setSoapPaginationType] = useState("none");
  const [soapPageParam, setSoapPageParam] = useState("");
  const [soapPageSizeParam, setSoapPageSizeParam] = useState("");
  const [soapPageSize, setSoapPageSize] = useState("100");
  const [soapCursorParam, setSoapCursorParam] = useState("");
  const [soapCursorPath, setSoapCursorPath] = useState("");
  const [soapMaxPages, setSoapMaxPages] = useState("");
  const [soapWsseType, setSoapWsseType] = useState("none");
  // WSDL keşfi: yalnızca formu doldurur; URL/XML konnektör yapılandırmasına girmez.
  const [wsdlUrl, setWsdlUrl] = useState("");
  const [wsdlBusy, setWsdlBusy] = useState(false);
  const [wsdlError, setWsdlError] = useState("");
  const [wsdlChoices, setWsdlChoices] = useState<{ service: string; port: string; soapVersion: string }[]>([]);
  const [wsdlChoice, setWsdlChoice] = useState("");
  const [wsdlResult, setWsdlResult] = useState<WsdlDiscoveryView | null>(null);
  const [wsdlOperation, setWsdlOperation] = useState("");
  const [wsdlNotice, setWsdlNotice] = useState<string[]>([]);
  const [soapWsseUsernameEnvVar, setSoapWsseUsernameEnvVar] = useState("");
  const [soapWssePasswordEnvVar, setSoapWssePasswordEnvVar] = useState("");
  const [busy, setBusy] = useState(false);
  const [schedulerBusy, setSchedulerBusy] = useState(false);
  const [health, setHealth] = useState<SchedulerHealth | null>(null);
  const [scheduleBusyId, setScheduleBusyId] = useState<string | null>(null);
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, string>>({});
  const [mappingByConfig, setMappingByConfig] = useState<Record<string, MappingReview>>({});
  const [mappingDrafts, setMappingDrafts] = useState<Record<string, string>>({});
  const [mappingComputedDrafts, setMappingComputedDrafts] = useState<Record<string, string>>({});
  const [mappingBusyId, setMappingBusyId] = useState<string | null>(null);
  const [probesByConfig, setProbesByConfig] = useState<Record<string, ProbeResult>>({});
  const [testBusyId, setTestBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [runsByConfig, setRunsByConfig] = useState<Record<string, { runs: SyncRun[]; records: { entity: string; count: number }[]; promotion: PromotionCounts }>>({});

  async function reload() {
    const res = await fetch("/api/connectors", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(
        body.error ?? formatMessage(locale, "connectors.loadFailedHttp", { status: res.status })
      );
    }
    setDefinitions(body.definitions);
    setConfigs(body.configs);
    const healthRes = await fetch("/api/connectors/scheduler/health", { cache: "no-store" });
    if (healthRes.ok) setHealth((await healthRes.json()) as SchedulerHealth);
  }

  useEffect(() => {
    const effectLocale = readLocale();
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/connectors", { cache: "no-store" });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(
            body.error ??
              formatMessage(effectLocale, "connectors.loadFailedHttp", { status: res.status })
          );
        }
        if (cancelled) return;
        setDefinitions(body.definitions);
        setConfigs(body.configs);
        const healthRes = await fetch("/api/connectors/scheduler/health", { cache: "no-store" });
        if (healthRes.ok && !cancelled) setHealth((await healthRes.json()) as SchedulerHealth);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : t(effectLocale, "connectors.loadFailed")
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const isSqlSelected = ["postgresql", "sqlserver", "mysql"].includes(selectedId ?? "");
  const isFileSelected = selectedId === "file-import";
  const isSoapSelected = selectedId === "soap-generic";

  async function discoverWsdl(choiceKey?: string) {
    setWsdlError("");
    setWsdlNotice([]);
    setWsdlResult(null);
    setWsdlOperation("");
    if (!wsdlUrl.trim()) {
      setWsdlError(t(locale, "connectors.wsdlUrlRequired"));
      return;
    }
    const choice = choiceKey ? wsdlChoices.find((c) => `${c.service}/${c.port}` === choiceKey) : undefined;
    setWsdlBusy(true);
    try {
      const res = await fetch("/api/connectors/wsdl", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wsdlUrl: wsdlUrl.trim(), ...(choice ? { service: choice.service, port: choice.port } : {}) }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        choices?: { service: string; port: string; soapVersion: string }[];
      } & Partial<WsdlDiscoveryView>;
      if (!res.ok) {
        if (body.choices && (body.code === "ambiguous_endpoint" || body.code === "selection_not_found")) setWsdlChoices(body.choices);
        setWsdlError(body.error ?? t(locale, "api.connectors.wsdl.fetch_failed"));
        return;
      }
      const discovery = body as WsdlDiscoveryView;
      setWsdlResult(discovery);
      if (discovery.skippedOperations.length > 0) setWsdlNotice([t(locale, "connectors.wsdlSkipped", { count: discovery.skippedOperations.length })]);
    } catch {
      setWsdlError(t(locale, "api.connectors.wsdl.fetch_failed"));
    } finally {
      setWsdlBusy(false);
    }
  }

  function applyWsdlOperation(name: string) {
    setWsdlOperation(name);
    if (!wsdlResult) return;
    const fields = soapFieldsFromWsdl(wsdlResult, name);
    if (!fields) return;
    setSoapEndpointUrl(fields.endpointUrl);
    setSoapVersion(fields.soapVersion);
    setSoapAction(fields.soapAction);
    setSoapOperation(fields.operation);
    setSoapOperationNamespace(fields.operationNamespace);
    setSoapResponseElement(fields.responseElement);
    const notices = [t(locale, "connectors.wsdlFilled", { operation: fields.operation })];
    // Çıkarılamayan yol önceki seçimden kalan değeri taşımamalı: alan temizlenir, elle giriş notu gösterilir.
    setSoapRecordsPath(fields.recordsPath ?? "");
    if (fields.recordsPath === null) notices.push(t(locale, "connectors.wsdlRecordsPathManual"));
    if (fields.unqualifiedChildren) notices.push(t(locale, "connectors.wsdlUnqualified"));
    if (wsdlResult.skippedOperations.length > 0) notices.push(t(locale, "connectors.wsdlSkipped", { count: wsdlResult.skippedOperations.length }));
    setWsdlNotice(notices);
  }
  // REST formu yalnızca genel REST adaptörünü kullanan sağlayıcılarda açılır (açık liste).
  const isRestSelected = REST_PROVIDER_IDS.has(selectedId ?? "");

  async function createConfig() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!selectedId) throw new Error(t(locale, "connectors.selectConnectorFirst"));
      if (!isSqlSelected && !isFileSelected && !isSoapSelected && !isRestSelected) {
        throw new Error(t(locale, "connectors.selectConnectorFirst"));
      }
      let fieldMap: Record<string, string>;
      try {
        fieldMap = JSON.parse(fieldMapText) as Record<string, string>;
      } catch {
        throw new Error(t(locale, "connectors.fieldMapJsonInvalid"));
      }
      let kpiFieldMap: Record<string, string>;
      try {
        kpiFieldMap = JSON.parse(kpiFieldMapText) as Record<string, string>;
      } catch {
        throw new Error(t(locale, "connectors.kpiFieldMapJsonInvalid"));
      }
      let computedKpiMap: Record<string, string> = {};
      if (!isSoapSelected) {
        try {
          computedKpiMap = JSON.parse(computedKpiMapText) as Record<string, string>;
        } catch {
          throw new Error(t(locale, "connectors.computedKpiMapJsonInvalid"));
        }
      }
      let soapConfig: ReturnType<typeof buildSoapConfigPayload> | null = null;
      if (isSoapSelected) {
        soapConfig = buildSoapConfigPayload({
          endpointUrl: soapEndpointUrl,
          soapVersion,
          soapAction,
          operation: soapOperation,
          operationNamespace: soapOperationNamespace,
          responseElement: soapResponseElement,
          parametersText: soapParametersText,
          authType: soapAuthType,
          secretEnvVar: soapSecretEnvVar,
          apiKeyHeader: soapApiKeyHeader,
          entity,
          recordsPath: soapRecordsPath,
          idField,
          updatedAtField,
          updatedSinceParam: soapUpdatedSinceParam,
          maxRecords: soapMaxRecords,
          paginationType: soapPaginationType,
          pageParam: soapPageParam,
          pageSizeParam: soapPageSizeParam,
          pageSize: soapPageSize,
          cursorParam: soapCursorParam,
          cursorPath: soapCursorPath,
          maxPages: soapMaxPages,
          wsseType: soapWsseType,
          wsseUsernameEnvVar: soapWsseUsernameEnvVar,
          wssePasswordEnvVar: soapWssePasswordEnvVar,
          fieldMap,
          kpiFieldMap,
          kpiObservedAtField,
        });
        if (!soapConfig.ok) throw new Error(t(locale, soapConfig.errorKey));
      }
      const pagination =
        paginationType === "page"
          ? {
              type: "page",
              pageParam,
              limitParam: limitParam || undefined,
              pageSize: Number(pageSize) || 100,
            }
          : paginationType === "next_link"
            ? { type: "next_link", nextLinkPath: nextLinkPath.trim() || "@odata.nextLink" }
            : { type: "none" };
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectorId: selectedId,
          name: name.trim() || t(locale, "connectors.defaultConnectorName"),
          config: soapConfig?.ok
            ? soapConfig.config
            : isFileSelected
            ? {
                kind: "file",
                entity,
                idField,
                updatedAtField: updatedAtField || undefined,
                fieldMap,
                kpiFieldMap: Object.keys(kpiFieldMap).length > 0 ? kpiFieldMap : undefined,
                computedKpiMap: Object.keys(computedKpiMap).length > 0 ? computedKpiMap : undefined,
                kpiObservedAtField: kpiObservedAtField || undefined,
                eventTypeField: eventTypeField || undefined,
                eventSubjectField: eventSubjectField || undefined,
                eventTimeField: eventTimeField || undefined,
              }
            : isSqlSelected
            ? {
                kind: "sql",
                driver: selectedId === "postgresql" ? "postgres" : selectedId === "sqlserver" ? "mssql" : "mysql",
                connectionStringEnvVar: sqlConnectionStringEnvVar.trim(),
                query: sqlQuery,
                checkpointParam: sqlCheckpointParam,
                entity,
                idField,
                updatedAtField: updatedAtField || undefined,
                fieldMap,
                kpiFieldMap: Object.keys(kpiFieldMap).length > 0 ? kpiFieldMap : undefined,
                computedKpiMap: Object.keys(computedKpiMap).length > 0 ? computedKpiMap : undefined,
                kpiObservedAtField: kpiObservedAtField || undefined,
                eventTypeField: eventTypeField || undefined,
                eventSubjectField: eventSubjectField || undefined,
                eventTimeField: eventTimeField || undefined,
              }
            : {
                kind: "rest",
                baseUrl,
                path: apiPath,
                authType,
                secretEnvVar: secretEnvVar || undefined,
                oauth2TokenUrl: authType === "oauth2_client_credentials" ? oauth2TokenUrl || undefined : undefined,
                oauth2ClientIdEnvVar:
                  authType === "oauth2_client_credentials" ? oauth2ClientIdEnvVar || undefined : undefined,
                oauth2Scope: authType === "oauth2_client_credentials" ? oauth2Scope || undefined : undefined,
                entity,
                idField,
                recordsPath: recordsPath || undefined,
                updatedAtField: updatedAtField || undefined,
                fieldMap,
                kpiFieldMap: Object.keys(kpiFieldMap).length > 0 ? kpiFieldMap : undefined,
                computedKpiMap: Object.keys(computedKpiMap).length > 0 ? computedKpiMap : undefined,
                kpiObservedAtField: kpiObservedAtField || undefined,
                eventTypeField: eventTypeField || undefined,
                eventSubjectField: eventSubjectField || undefined,
                eventTimeField: eventTimeField || undefined,
                pagination,
              },
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(
          body.error ?? formatMessage(locale, "connectors.saveFailedHttp", { status: res.status })
        );
      }
      setMessage(t(locale, "connectors.connectionCreated"));
      setSelectedId(null);
      setName("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  type SyncResponse = {
    error?: string;
    fetchedCount: number;
    canonicalizedCount: number;
    kpiObservationCount: number;
    computedKpiObservationCount?: number;
    processEventCount: number;
    skippedCount: number;
    quarantinedCount?: number;
    warnings?: string[];
    intelligence?: {
      status: "success" | "skipped" | "failed";
      signals?: { generated: number };
      decisionCases?: { generated: number };
    };
  };

  /** Senkron ve dosya içe aktarma aynı yanıt biçimini ve özeti paylaşır. */
  async function applySyncResponse(id: string, res: Response) {
    const body = (await res.json()) as SyncResponse;
    if (!res.ok) {
      throw new Error(
        body.error ?? formatMessage(locale, "connectors.syncFailedHttp", { status: res.status })
      );
    }
    const syncSummary = formatMessage(locale, "connectors.syncSummary", {
      fetched: body.fetchedCount,
      canonicalized: body.canonicalizedCount,
      kpi: body.kpiObservationCount,
      computed: body.computedKpiObservationCount ?? 0,
      events: body.processEventCount,
      skipped: body.skippedCount,
      quarantined: body.quarantinedCount ?? 0,
      warnings: body.warnings?.length ?? 0,
    });
    const intelligenceSummary = body.intelligence?.status === "success"
      ? formatMessage(locale, "connectors.intelligenceGenerated", {
          signals: body.intelligence.signals?.generated ?? 0,
          cases: body.intelligence.decisionCases?.generated ?? 0,
        })
      : body.intelligence?.status === "skipped"
        ? t(locale, "connectors.intelligenceSkipped")
        : body.intelligence?.status === "failed"
          ? t(locale, "connectors.intelligenceFailed")
          : "";
    setMessage([syncSummary, intelligenceSummary].filter(Boolean).join(" "));
    const runsRes = await fetch(`/api/connectors/${id}/runs`, { cache: "no-store" });
    if (runsRes.ok) {
      const runsBody = (await runsRes.json()) as {
        runs: SyncRun[];
        records: { entity: string; count: number }[];
        promotion: PromotionCounts;
      };
      setRunsByConfig((prev) => ({ ...prev, [id]: runsBody }));
    }
  }

  async function sync(id: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await applySyncResponse(id, await fetch(`/api/connectors/${id}/sync`, { method: "POST" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.syncFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function uploadFile(id: string, file: File) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const form = new FormData();
      form.append("file", file);
      await applySyncResponse(
        id,
        await fetch(`/api/connectors/${id}/import`, { method: "POST", body: form })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.syncFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function loadRuns(id: string) {
    const res = await fetch(`/api/connectors/${id}/runs`, { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as {
      runs: SyncRun[];
      records: { entity: string; count: number }[];
      promotion: PromotionCounts;
    };
    setRunsByConfig((prev) => ({ ...prev, [id]: body }));
  }

  async function loadMapping(id: string) {
    const res = await fetch(`/api/connectors/${id}/mapping`, { cache: "no-store" });
    const body = (await res.json()) as MappingReview & { error?: string };
    if (!res.ok) {
      throw new Error(
        body.error ?? formatMessage(locale, "connectors.mappingLoadFailedHttp", { status: res.status })
      );
    }
    setMappingByConfig((prev) => ({ ...prev, [id]: body }));
    setMappingDrafts((prev) => ({
      ...prev,
      [id]: JSON.stringify(body.currentFieldMap, null, 2),
    }));
    setMappingComputedDrafts((prev) => ({
      ...prev,
      [id]: JSON.stringify(body.currentComputedKpiMap ?? {}, null, 2),
    }));
  }

  async function testConnection(id: string) {
    setTestBusyId(id);
    setError("");
    try {
      const res = await fetch(`/api/connectors/${id}/test`, { method: "POST" });
      const body = (await res.json()) as ProbeResult & { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? formatMessage(locale, "connectors.testFailedHttp", { status: res.status }));
      }
      setProbesByConfig((prev) => ({ ...prev, [id]: body }));
    } catch (err) {
      setProbesByConfig((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          latencyMs: 0,
          httpStatus: null,
          recordsSeen: 0,
          observedFields: [],
          missingMappedFields: [],
          warnings: [],
          error: err instanceof Error ? err.message : t(locale, "connectors.testConnectionFailedFallback"),
        },
      }));
    } finally {
      setTestBusyId(null);
    }
  }

  async function openMapping(id: string) {
    setError("");
    setMessage("");
    try {
      await loadMapping(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.mappingLoadFailed"));
    }
  }

  async function approveMapping(id: string) {
    const review = mappingByConfig[id];
    if (!review) return;
    setMappingBusyId(id);
    setError("");
    setMessage("");
    try {
      let fieldMap: Record<string, string>;
      try {
        fieldMap = JSON.parse(mappingDrafts[id] ?? "{}") as Record<string, string>;
      } catch {
        throw new Error(t(locale, "connectors.mappingJsonInvalid"));
      }
      let computedKpiMap: Record<string, string>;
      try {
        computedKpiMap = JSON.parse(mappingComputedDrafts[id] ?? "{}") as Record<string, string>;
      } catch {
        throw new Error(t(locale, "connectors.computedKpiMapJsonInvalid"));
      }
      const res = await fetch(`/api/connectors/${id}/mapping`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: review.currentVersion,
          fieldMap,
          computedKpiMap,
          sourceRunId: review.latestRun?.id,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        configVersion: number;
        approvedSuggestionCount: number;
        computedKpiMap?: Record<string, string>;
      };
      if (!res.ok) {
        throw new Error(
          body.error ??
            formatMessage(locale, "connectors.mappingApproveFailedHttp", { status: res.status })
        );
      }
      setConfigs((prev) =>
        prev.map((config) =>
          config.id === id ? { ...config, configVersion: body.configVersion } : config
        )
      );
      await loadMapping(id);
      setMessage(
        formatMessage(locale, "connectors.mappingApproved", {
          version: body.configVersion,
          count: body.approvedSuggestionCount,
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.mappingApproveFailed"));
    } finally {
      setMappingBusyId(null);
    }
  }

  async function saveSchedule(id: string, scheduleIntervalMinutes: number | null) {
    setScheduleBusyId(id);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/connectors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleIntervalMinutes }),
      });
      const body = (await res.json()) as {
        error?: string;
        scheduleIntervalMinutes: number | null;
        nextRunAt: string | null;
        lastScheduledAt: string | null;
      };
      if (!res.ok) {
        throw new Error(
          body.error ??
            formatMessage(locale, "connectors.scheduleUpdateFailedHttp", { status: res.status })
        );
      }
      setConfigs((prev) =>
        prev.map((config) =>
          config.id === id
            ? {
                ...config,
                scheduleIntervalMinutes: body.scheduleIntervalMinutes,
                nextRunAt: body.nextRunAt,
                lastScheduledAt: body.lastScheduledAt,
              }
            : config
        )
      );
      setScheduleDrafts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setMessage(
        body.scheduleIntervalMinutes === null
          ? t(locale, "connectors.scheduleDisabled")
          : formatMessage(locale, "connectors.scheduleSet", {
              interval: formatScheduleInterval(body.scheduleIntervalMinutes, locale),
            })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.scheduleUpdateFailed"));
    } finally {
      setScheduleBusyId(null);
    }
  }

  async function saveScheduleDraft(config: ConnectorConfigRow) {
    const raw =
      scheduleDrafts[config.id] ?? (config.scheduleIntervalMinutes === null ? "" : String(config.scheduleIntervalMinutes));
    const scheduleIntervalMinutes = Number(raw);
    if (raw.trim() === "" || !Number.isInteger(scheduleIntervalMinutes) || scheduleIntervalMinutes < 5 || scheduleIntervalMinutes > 525_600) {
      setError(t(locale, "connectors.scheduleValidation"));
      setMessage("");
      return;
    }
    await saveSchedule(config.id, scheduleIntervalMinutes);
  }

  async function runDueSchedules() {
    setSchedulerBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/connectors/scheduler/run?limit=5", { method: "POST" });
      const body = (await res.json()) as SchedulerRunSummary & { error?: string };
      if (!res.ok) {
        throw new Error(
          body.error ??
            formatMessage(locale, "connectors.schedulerRunFailedHttp", { status: res.status })
        );
      }
      const intelligenceSummary = body.outcomes.reduce(
        (summary, outcome) => {
          const intelligence = outcome.intelligence;
          if (!intelligence) return summary;
          if (intelligence.status === "success") {
            summary.signals += intelligence.signals?.generated ?? 0;
            summary.cases += intelligence.decisionCases?.generated ?? 0;
          } else if (intelligence.status === "skipped") {
            summary.skipped++;
          } else {
            summary.failed++;
          }
          return summary;
        },
        { signals: 0, cases: 0, skipped: 0, failed: 0 }
      );
      setMessage(
        [
          formatMessage(locale, "connectors.schedulerSummary", {
            due: body.dueCount,
            succeeded: body.succeeded,
            failed: body.failed,
            skipped: body.skipped,
          }),
          formatMessage(locale, "connectors.schedulerIntelligenceSummary", {
            signals: intelligenceSummary.signals,
            cases: intelligenceSummary.cases,
          }),
          intelligenceSummary.skipped > 0
            ? formatMessage(locale, "connectors.schedulerIntelligenceSkipped", {
                count: intelligenceSummary.skipped,
              })
            : "",
          intelligenceSummary.failed > 0
            ? formatMessage(locale, "connectors.schedulerIntelligenceFailed", {
                count: intelligenceSummary.failed,
              })
            : "",
        ]
          .filter(Boolean)
          .join(" ")
      );
      await reload();
      const loadedIds = Object.keys(runsByConfig);
      await Promise.all(
        loadedIds.map(async (id) => {
          const runsRes = await fetch(`/api/connectors/${id}/runs`, { cache: "no-store" });
          if (!runsRes.ok) return;
          const runsBody = (await runsRes.json()) as {
            runs: SyncRun[];
            records: { entity: string; count: number }[];
            promotion: PromotionCounts;
          };
          setRunsByConfig((prev) => ({ ...prev, [id]: runsBody }));
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, "connectors.schedulerRunFailed"));
    } finally {
      setSchedulerBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "nav.connectors").toLocaleUpperCase(locale)}
        title={t(locale, "connectors.title")}
        accent={t(locale, "connectors.titleAccent")}
        desc={t(locale, "connectors.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-5xl space-y-6">
        {error && (
          <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-xl border border-abys-healthy/40 bg-abys-healthy-soft px-4 py-3 text-sm text-abys-healthy">
            {message}
          </p>
        )}

        <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
          <p className="text-xs tracking-widest text-abys-muted font-semibold mb-3 uppercase">
            {t(locale, "connectors.catalogHeading")}
          </p>
          {definitions === null ? (
            <p className="text-sm text-abys-muted">{t(locale, "connectors.loading")}</p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 list-none p-0 m-0">
              {definitions.map((d) => {
                const disabled = d.status === "planned";
                return (
                  <li key={d.id}>
                    <button
                      disabled={disabled}
                      onClick={() => setSelectedId(d.id)}
                      className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                        selectedId === d.id
                          ? "border-abys-navy bg-white"
                          : "border-abys-cream-border bg-white/60 hover:bg-white"
                      } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm text-abys-ink">{(locale === "en" && d.labelEn) || d.label}</span>
                        <span className={`text-[10px] rounded-full px-2 py-0.5 ${STATUS_STYLE[d.status]}`}>
                          {STATUS_LABEL[d.status] ? t(locale, STATUS_LABEL[d.status]) : d.status}
                        </span>
                      </span>
                      <span className="block text-[11px] text-abys-muted mt-0.5">{(locale === "en" && d.noteEn) || d.note}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {selectedId && (
          <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
            <p className="text-xs tracking-widest text-abys-muted font-semibold uppercase">
              {t(locale, "connectors.newConnection")}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t(locale, "connectors.connectionName")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
              {isRestSelected && <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={t(locale, "connectors.baseUrlPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />}
              {isRestSelected && <input value={apiPath} onChange={(e) => setApiPath(e.target.value)} placeholder={t(locale, "connectors.apiPathPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />}
              {isSoapSelected && (
                <>
                  <p data-testid="soap-form-note" className="sm:col-span-2 rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2 text-[11px] text-abys-muted">
                    {t(locale, "connectors.soapNote")}
                  </p>
                  <div data-testid="soap-wsdl-import" className="sm:col-span-2 min-w-0 grid gap-2 grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_auto] rounded-lg border border-abys-cream-border bg-white/40 px-3 py-2">
                    <p className="sm:col-span-2 text-[11px] text-abys-muted">{t(locale, "connectors.wsdlNote")}</p>
                    <input aria-label={t(locale, "connectors.wsdlUrlLabel")} value={wsdlUrl} onChange={(e) => setWsdlUrl(e.target.value)} placeholder="https://erp.example.com/services/Customer.asmx?wsdl" autoComplete="off" className="min-w-0 w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                    <button type="button" onClick={() => discoverWsdl()} disabled={wsdlBusy} className="text-sm rounded-lg border border-abys-cream-border bg-white px-3 py-2 disabled:opacity-60">
                      {wsdlBusy ? t(locale, "connectors.wsdlDiscovering") : t(locale, "connectors.wsdlDiscover")}
                    </button>
                    {wsdlError && <p data-testid="soap-wsdl-error" className="sm:col-span-2 min-w-0 break-words text-xs text-abys-critical">{wsdlError}</p>}
                    {wsdlChoices.length > 0 && !wsdlResult && (
                      <select aria-label={t(locale, "connectors.wsdlEndpointChoiceLabel")} value={wsdlChoice} onChange={(e) => { setWsdlChoice(e.target.value); if (e.target.value) void discoverWsdl(e.target.value); }} className="min-w-0 w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                        <option value="">{t(locale, "connectors.wsdlEndpointChoicePlaceholder")}</option>
                        {wsdlChoices.map((c) => (
                          <option key={`${c.service}/${c.port}`} value={`${c.service}/${c.port}`}>{`${c.service} / ${c.port} · SOAP ${c.soapVersion}`}</option>
                        ))}
                      </select>
                    )}
                    {wsdlResult && (
                      <select aria-label={t(locale, "connectors.wsdlOperationLabel")} value={wsdlOperation} onChange={(e) => applyWsdlOperation(e.target.value)} className="min-w-0 w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                        <option value="">{t(locale, "connectors.wsdlOperationPlaceholder")}</option>
                        {wsdlResult.operations.map((op) => (
                          <option key={op.operation} value={op.operation}>{op.operation}</option>
                        ))}
                      </select>
                    )}
                    {wsdlNotice.length > 0 && (
                      <ul data-testid="soap-wsdl-notice" className="sm:col-span-2 min-w-0 break-words list-disc pl-4 text-[11px] text-abys-muted">
                        {wsdlNotice.map((notice) => <li key={notice}>{notice}</li>)}
                      </ul>
                    )}
                  </div>
                  <input aria-label={t(locale, "connectors.soapEndpointLabel")} value={soapEndpointUrl} onChange={(e) => setSoapEndpointUrl(e.target.value)} placeholder="https://erp.example.com/services/Customer.asmx" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 sm:col-span-2" />
                  <select aria-label={t(locale, "connectors.soapVersionLabel")} value={soapVersion} onChange={(e) => setSoapVersion(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                    <option value="1.1">SOAP 1.1</option>
                    <option value="1.2">SOAP 1.2</option>
                  </select>
                  <input aria-label={t(locale, "connectors.soapActionLabel")} value={soapAction} onChange={(e) => setSoapAction(e.target.value)} placeholder={t(locale, "connectors.soapActionPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input aria-label={t(locale, "connectors.soapOperationLabel")} value={soapOperation} onChange={(e) => setSoapOperation(e.target.value)} placeholder={t(locale, "connectors.soapOperationPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input aria-label={t(locale, "connectors.soapNamespaceLabel")} value={soapOperationNamespace} onChange={(e) => setSoapOperationNamespace(e.target.value)} placeholder="urn:erp:customers" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input aria-label={t(locale, "connectors.soapResponseElementLabel")} value={soapResponseElement} onChange={(e) => setSoapResponseElement(e.target.value)} placeholder={t(locale, "connectors.soapResponseElementPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input aria-label={t(locale, "connectors.soapRecordsPathLabel")} value={soapRecordsPath} onChange={(e) => setSoapRecordsPath(e.target.value)} placeholder={t(locale, "connectors.soapRecordsPathPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <select aria-label={t(locale, "connectors.soapAuthLabel")} value={soapAuthType} onChange={(e) => setSoapAuthType(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                    <option value="none">{t(locale, "connectors.authNone")}</option>
                    <option value="basic">{t(locale, "connectors.soapAuthBasic")}</option>
                    <option value="bearer_token">{t(locale, "connectors.authBearer")}</option>
                    <option value="api_key">{t(locale, "connectors.soapAuthApiKey")}</option>
                  </select>
                  {soapAuthType !== "none" && (
                    <input aria-label={t(locale, "connectors.soapSecretEnvLabel")} value={soapSecretEnvVar} onChange={(e) => setSoapSecretEnvVar(e.target.value)} placeholder="ABYS_CONN_ERP_SOAP" autoComplete="off" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  )}
                  {soapAuthType === "api_key" && (
                    <input aria-label={t(locale, "connectors.soapApiKeyHeaderLabel")} value={soapApiKeyHeader} onChange={(e) => setSoapApiKeyHeader(e.target.value)} placeholder="X-Api-Key" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  )}
                  <select aria-label={t(locale, "connectors.soapWsseLabel")} value={soapWsseType} onChange={(e) => setSoapWsseType(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                    <option value="none">{t(locale, "connectors.soapWsseNone")}</option>
                    <option value="username_token_digest">{t(locale, "connectors.soapWsseDigest")}</option>
                  </select>
                  {soapWsseType === "username_token_digest" && (
                    <>
                      <input aria-label={t(locale, "connectors.soapWsseUsernameEnvLabel")} value={soapWsseUsernameEnvVar} onChange={(e) => setSoapWsseUsernameEnvVar(e.target.value)} placeholder="ABYS_CONN_ERP_WSSE_USER" autoComplete="off" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                      <input aria-label={t(locale, "connectors.soapWssePasswordEnvLabel")} value={soapWssePasswordEnvVar} onChange={(e) => setSoapWssePasswordEnvVar(e.target.value)} placeholder="ABYS_CONN_ERP_WSSE_PASSWORD" autoComplete="off" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                      <p data-testid="soap-wsse-note" className="sm:col-span-2 text-[11px] text-abys-muted">{t(locale, "connectors.soapWsseNote")}</p>
                    </>
                  )}
                  <input aria-label={t(locale, "connectors.soapUpdatedSinceLabel")} value={soapUpdatedSinceParam} onChange={(e) => setSoapUpdatedSinceParam(e.target.value)} placeholder={t(locale, "connectors.soapUpdatedSincePlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input aria-label={t(locale, "connectors.soapMaxRecordsLabel")} value={soapMaxRecords} onChange={(e) => setSoapMaxRecords(e.target.value)} inputMode="numeric" placeholder={t(locale, "connectors.soapMaxRecordsPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <select aria-label={t(locale, "connectors.soapPaginationLabel")} value={soapPaginationType} onChange={(e) => setSoapPaginationType(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                    <option value="none">{t(locale, "connectors.soapPaginationNone")}</option>
                    <option value="page">{t(locale, "connectors.soapPaginationPage")}</option>
                    <option value="cursor">{t(locale, "connectors.soapPaginationCursor")}</option>
                  </select>
                  {soapPaginationType !== "none" && (
                    <input aria-label={t(locale, "connectors.soapMaxPagesLabel")} value={soapMaxPages} onChange={(e) => setSoapMaxPages(e.target.value)} inputMode="numeric" placeholder="10" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  )}
                  {soapPaginationType === "page" && (
                    <>
                      <input aria-label={t(locale, "connectors.soapPageParamLabel")} value={soapPageParam} onChange={(e) => setSoapPageParam(e.target.value)} placeholder="PageNumber" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                      <input aria-label={t(locale, "connectors.soapPageSizeParamLabel")} value={soapPageSizeParam} onChange={(e) => setSoapPageSizeParam(e.target.value)} placeholder="PageSize" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                      <input aria-label={t(locale, "connectors.soapPageSizeLabel")} value={soapPageSize} onChange={(e) => setSoapPageSize(e.target.value)} inputMode="numeric" placeholder="100" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                    </>
                  )}
                  {soapPaginationType === "cursor" && (
                    <>
                      <input aria-label={t(locale, "connectors.soapCursorParamLabel")} value={soapCursorParam} onChange={(e) => setSoapCursorParam(e.target.value)} placeholder="Cursor" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                      <input aria-label={t(locale, "connectors.soapCursorPathLabel")} value={soapCursorPath} onChange={(e) => setSoapCursorPath(e.target.value)} placeholder="Paging.NextCursor" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                    </>
                  )}
                  <label className="sm:col-span-2 block text-xs text-abys-muted">
                    {t(locale, "connectors.soapParametersLabel")}
                    <textarea value={soapParametersText} onChange={(e) => setSoapParametersText(e.target.value)} rows={2} className="mt-1 w-full text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  </label>
                </>
              )}
              <select value={entity} onChange={(e) => setEntity(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                {ENTITIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {t(locale, item.labelKey)}
                  </option>
                ))}
              </select>
              {isRestSelected && <select value={authType} onChange={(e) => setAuthType(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                <option value="none">{t(locale, "connectors.authNone")}</option>
                <option value="bearer_token">{t(locale, "connectors.authBearer")}</option>
                <option value="api_key">{t(locale, "connectors.authApiKey")}</option>
                <option value="basic">{t(locale, "connectors.authBasic")}</option>
                <option value="oauth2_client_credentials">{t(locale, "connectors.authOAuth2")}</option>
              </select>}
              {isRestSelected && <input value={secretEnvVar} onChange={(e) => setSecretEnvVar(e.target.value)} placeholder={authType === "oauth2_client_credentials" ? t(locale, "connectors.secretOAuthPlaceholder") : t(locale, "connectors.secretEnvPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />}
              {isRestSelected && authType === "oauth2_client_credentials" && (
                <>
                  <input value={oauth2TokenUrl} onChange={(e) => setOauth2TokenUrl(e.target.value)} placeholder="https://login.example.com/oauth2/token" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 sm:col-span-2" />
                  <input value={oauth2ClientIdEnvVar} onChange={(e) => setOauth2ClientIdEnvVar(e.target.value)} placeholder={t(locale, "connectors.oauthClientIdPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input value={oauth2Scope} onChange={(e) => setOauth2Scope(e.target.value)} placeholder={t(locale, "connectors.oauthScopePlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                </>
              )}
              <input value={idField} onChange={(e) => setIdField(e.target.value)} placeholder={t(locale, "connectors.idFieldPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
              <input value={updatedAtField} onChange={(e) => setUpdatedAtField(e.target.value)} placeholder={t(locale, "connectors.updatedAtFieldPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
              {isSqlSelected ? (
                <>
                  <input aria-label={t(locale, "connectors.sqlConnectionEnvLabel")} value={sqlConnectionStringEnvVar} onChange={(e) => setSqlConnectionStringEnvVar(e.target.value)} placeholder="ERP_READONLY_DATABASE_URL" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 sm:col-span-2" />
                  <textarea aria-label={t(locale, "connectors.sqlQueryLabel")} value={sqlQuery} onChange={(e) => setSqlQuery(e.target.value)} rows={5} placeholder={selectedId === "sqlserver" ? "SELECT id, name, updated_at FROM dbo.source_table WHERE updated_at > @p1" : selectedId === "mysql" ? "SELECT id, name, updated_at FROM source_table WHERE updated_at > ?" : "SELECT id, name, updated_at FROM source_table WHERE updated_at > $1"} className="text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 sm:col-span-2" />
                  <label className="sm:col-span-2 flex items-center gap-2 text-xs text-abys-muted">
                    <input type="checkbox" checked={sqlCheckpointParam} onChange={(e) => setSqlCheckpointParam(e.target.checked)} />
                    {t(locale, "connectors.sqlCheckpointHelp")}
                  </label>
                  <p className="sm:col-span-2 text-[11px] text-abys-muted">{t(locale, "connectors.sqlSecurityHelp")}</p>
                </>
              ) : isFileSelected ? (
                <p className="sm:col-span-2 text-[11px] text-abys-muted">{t(locale, "connectors.fileHelp")}</p>
              ) : isSoapSelected ? null : (
                <input value={recordsPath} onChange={(e) => setRecordsPath(e.target.value)} placeholder={t(locale, "connectors.recordsPathPlaceholder")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
              )}
              {isRestSelected && <select value={paginationType} onChange={(e) => setPaginationType(e.target.value)} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
                <option value="page">{t(locale, "connectors.paginationPage")}</option>
                <option value="none">{t(locale, "connectors.paginationNone")}</option>
                <option value="next_link">{t(locale, "connectors.paginationNextLink")}</option>
              </select>}
              {isRestSelected && paginationType === "next_link" && (
                <input value={nextLinkPath} onChange={(e) => setNextLinkPath(e.target.value)} placeholder="@odata.nextLink" aria-label={t(locale, "connectors.nextLinkPathAria")} className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
              )}
              {isRestSelected && paginationType === "page" && (
                <>
                  <input value={pageParam} onChange={(e) => setPageParam(e.target.value)} placeholder="page" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input value={limitParam} onChange={(e) => setLimitParam(e.target.value)} placeholder="limit" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  <input value={pageSize} onChange={(e) => setPageSize(e.target.value)} placeholder="100" className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                </>
              )}
            </div>
            <label className="block text-xs text-abys-muted">
              {t(locale, "connectors.fieldMapLabel")}
              <textarea
                value={fieldMapText}
                onChange={(e) => setFieldMapText(e.target.value)}
                rows={4}
                className="mt-1 w-full text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block text-xs text-abys-muted">
                {t(locale, "connectors.kpiFieldMapLabel")}
                <textarea
                  value={kpiFieldMapText}
                  onChange={(e) => setKpiFieldMapText(e.target.value)}
                  rows={3}
                  className="mt-1 w-full text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                />
              </label>
              {!isSoapSelected && <label className="block text-xs text-abys-muted">
                {t(locale, "connectors.computedKpiMapLabel")}
                <textarea
                  value={computedKpiMapText}
                  onChange={(e) => setComputedKpiMapText(e.target.value)}
                  rows={3}
                  placeholder={t(locale, "connectors.computedKpiPlaceholder")}
                  className="mt-1 w-full text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                />
              </label>}
              <div className="space-y-2">
                <input value={kpiObservedAtField} onChange={(e) => setKpiObservedAtField(e.target.value)} placeholder={t(locale, "connectors.kpiObservedAtPlaceholder")} className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                {!isSoapSelected && (
                  <>
                    <input value={eventTypeField} onChange={(e) => setEventTypeField(e.target.value)} placeholder={t(locale, "connectors.eventTypePlaceholder")} className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                    <input value={eventSubjectField} onChange={(e) => setEventSubjectField(e.target.value)} placeholder={t(locale, "connectors.eventSubjectPlaceholder")} className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                    <input value={eventTimeField} onChange={(e) => setEventTimeField(e.target.value)} placeholder={t(locale, "connectors.eventTimePlaceholder")} className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2" />
                  </>
                )}
              </div>
            </div>
            <button onClick={createConfig} disabled={busy} className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40">
              {busy ? t(locale, "connectors.saving") : t(locale, "connectors.saveConnection")}
            </button>
          </div>
        )}

        <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs tracking-widest text-abys-muted font-semibold uppercase">
              {t(locale, "connectors.scheduleHealthHeading")}
            </p>
            <span className="text-[10px] text-abys-muted">
              {health
                ? formatMessage(locale, "connectors.checkedAt", {
                    date: formatDateTime(health.checkedAt, locale),
                  })
                : t(locale, "connectors.notMeasured")}
            </span>
          </div>
          {health ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-lg bg-white/60 px-2 py-2">
                  <p className="font-serif text-lg text-abys-navy">{health.summary.scheduledCount}</p>
                  <p className="text-[10px] text-abys-muted">{t(locale, "connectors.scheduledConnections")}</p>
                </div>
                <div className="rounded-lg bg-white/60 px-2 py-2">
                  <p className="font-serif text-lg text-abys-navy">{health.summary.dueCount}</p>
                  <p className="text-[10px] text-abys-muted">{t(locale, "connectors.due")}</p>
                </div>
                <div className="rounded-lg bg-white/60 px-2 py-2">
                  <p className="font-serif text-lg text-abys-navy">{health.summary.staleRunningCount}</p>
                  <p className="text-[10px] text-abys-muted">{t(locale, "connectors.staleRunning")}</p>
                </div>
                <div className="rounded-lg bg-white/60 px-2 py-2">
                  <p className="font-serif text-lg text-abys-navy">{health.summary.failingCount}</p>
                  <p className="text-[10px] text-abys-muted">{t(locale, "connectors.consecutiveFailures")}</p>
                </div>
              </div>
              <p className="text-[11px] text-abys-muted mt-2">
                {formatMessage(locale, "connectors.healthNextLast", {
                  next: formatDateTime(health.summary.nextRunAt, locale),
                  last: formatDateTime(health.summary.lastSuccessAt, locale),
                })}
              </p>
              {health.connectors.some((connector) => connector.status !== "healthy" && connector.status !== "unscheduled") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {health.connectors
                    .filter((connector) => connector.status !== "healthy" && connector.status !== "unscheduled")
                    .map((connector) => {
                      const config = configs.find((item) => item.id === connector.configId);
                      return (
                        <span
                          key={connector.configId}
                          className={`rounded-full px-2 py-1 text-[10px] ${SCHEDULE_HEALTH_STYLE[connector.status] ?? SCHEDULE_HEALTH_STYLE.unscheduled}`}
                        >
                          {config?.name ?? connector.configId}:{" "}
                          {SCHEDULE_STATUS_LABEL[connector.status]
                            ? t(locale, SCHEDULE_STATUS_LABEL[connector.status])
                            : connector.status}
                          {connector.overdueMinutes > 0
                            ? formatMessage(locale, "connectors.healthDelay", {
                                minutes: connector.overdueMinutes,
                              })
                            : ""}
                          {connector.consecutiveFailures > 0
                            ? formatMessage(locale, "connectors.healthErrors", {
                                count: connector.consecutiveFailures,
                              })
                            : ""}
                        </span>
                      );
                    })}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-abys-muted">{t(locale, "connectors.schedulerNotRun")}</p>
          )}
        </div>

        <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs tracking-widest text-abys-muted font-semibold uppercase">
              {t(locale, "connectors.connectionsHeading")}
            </p>
            <button
              onClick={() => void runDueSchedules()}
              disabled={schedulerBusy || configs.length === 0}
              className="text-xs rounded-full border border-abys-cream-border bg-white/70 px-3 py-1 text-abys-muted hover:text-abys-ink disabled:opacity-40"
            >
              {schedulerBusy ? t(locale, "connectors.schedulerRunning") : t(locale, "connectors.runDue")}
            </button>
          </div>
          {configs.length === 0 ? (
            <p className="text-sm text-abys-muted">{t(locale, "connectors.noConnections")}</p>
          ) : (
            <ul className="space-y-3 list-none p-0 m-0">
              {configs.map((c) => {
                const detail = runsByConfig[c.id];
                return (
                  <li key={c.id} className="rounded-lg border border-abys-cream-border bg-white/60 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 max-w-full">
                        <p className="text-sm text-abys-ink wrap-anywhere">{c.name}</p>
                        <p className="text-[11px] text-abys-muted wrap-anywhere">
                          {c.connectorId} · v{c.configVersion} · {c.config.entity} · {c.config.kind === "file" ? t(locale, "connectors.fileKindLabel") : c.config.kind === "sql" ? (c.config.driver || "SQL") : c.config.kind === "soap" ? `SOAP · ${c.config.operation ?? ""} · ${c.config.endpointUrl ?? ""}` : `${c.config.baseUrl || "REST/OData"}${c.config.path || ""}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {c.config.kind !== "file" && <button
                          onClick={() => void testConnection(c.id)}
                          disabled={testBusyId !== null}
                          className="text-xs rounded-full border border-abys-cream-border px-3 py-1 text-abys-muted hover:text-abys-ink disabled:opacity-40"
                        >
                          {testBusyId === c.id
                            ? t(locale, "connectors.testingConnection")
                            : t(locale, "connectors.testConnection")}
                        </button>}
                        <button onClick={() => void loadRuns(c.id)} className="text-xs rounded-full border border-abys-cream-border px-3 py-1 text-abys-muted hover:text-abys-ink">
                          {t(locale, "connectors.history")}
                        </button>
                        <button onClick={() => void openMapping(c.id)} className="text-xs rounded-full border border-abys-cream-border px-3 py-1 text-abys-muted hover:text-abys-ink">
                          {t(locale, "connectors.mappingApproval")}
                        </button>
                        {c.config.kind === "file" ? (
                          <label
                            className={`text-xs rounded-full bg-abys-accent text-white px-3 py-1 hover:opacity-90 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-abys-accent ${busy ? "pointer-events-none opacity-40" : ""}`}
                          >
                            {t(locale, "connectors.uploadFile")}
                            <input
                              type="file"
                              accept=".csv,.tsv,.txt,.xlsx,.xls,.json,text/csv,application/json"
                              className="sr-only"
                              disabled={busy}
                              onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (file) void uploadFile(c.id, file);
                              }}
                            />
                          </label>
                        ) : (
                          <button onClick={() => void sync(c.id)} disabled={busy} className="text-xs rounded-full bg-abys-accent text-white px-3 py-1 hover:opacity-90 disabled:opacity-40">
                            {t(locale, "connectors.syncNow")}
                          </button>
                        )}
                      </div>
                    </div>
                    {probesByConfig[c.id] && (
                      <div
                        className={`mt-3 rounded-lg border px-3 py-2 text-[11px] ${
                          probesByConfig[c.id].ok
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-red-200 bg-red-50 text-red-700"
                        }`}
                      >
                        {probesByConfig[c.id].ok ? (
                          <>
                            <p>
                              {formatMessage(locale, "connectors.testSucceeded", {
                                records: probesByConfig[c.id].recordsSeen,
                                fields: probesByConfig[c.id].observedFields.length,
                                latency: probesByConfig[c.id].latencyMs,
                              })}
                            </p>
                            {probesByConfig[c.id].missingMappedFields.length > 0 && (
                              <p className="mt-0.5">
                                {formatMessage(locale, "connectors.testMissingFields", {
                                  fields: probesByConfig[c.id].missingMappedFields.join(", "),
                                })}
                              </p>
                            )}
                          </>
                        ) : (
                          <p>
                            {formatMessage(locale, "connectors.testFailed", {
                              error: probesByConfig[c.id].error ?? "",
                            })}
                          </p>
                        )}
                      </div>
                    )}
                    {c.config.kind !== "file" && (
                    <div className="mt-3 rounded-lg border border-abys-cream-border bg-abys-cream/60 px-3 py-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="text-[11px] text-abys-muted space-y-0.5">
                          <p>
                            <span className="font-semibold text-abys-ink">{t(locale, "connectors.scheduleLabel")}:</span>{" "}
                            {c.scheduleIntervalMinutes === null
                              ? t(locale, "connectors.scheduleOff")
                              : formatMessage(locale, "connectors.scheduleIntervalWithMinutes", {
                                  interval: formatScheduleInterval(c.scheduleIntervalMinutes, locale),
                                  minutes: c.scheduleIntervalMinutes,
                                })}
                          </p>
                          {c.scheduleIntervalMinutes !== null && (
                            <p>
                              {formatMessage(locale, "connectors.nextScheduled", {
                                next: formatDateTime(c.nextRunAt, locale),
                                last: formatDateTime(c.lastScheduledAt, locale),
                              })}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor={`connector-schedule-${c.id}`} className="sr-only">
                            {t(locale, "connectors.scheduleIntervalMinutesAria")}
                          </label>
                          <input
                            id={`connector-schedule-${c.id}`}
                            type="number"
                            min={5}
                            max={525_600}
                            step={1}
                            value={
                              scheduleDrafts[c.id] ??
                              (c.scheduleIntervalMinutes === null ? "" : String(c.scheduleIntervalMinutes))
                            }
                            onChange={(event) =>
                              setScheduleDrafts((prev) => ({ ...prev, [c.id]: event.target.value }))
                            }
                            placeholder={t(locale, "connectors.minutesPlaceholder")}
                            disabled={scheduleBusyId !== null}
                            className="w-28 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2 py-1"
                          />
                          <button
                            onClick={() => void saveScheduleDraft(c)}
                            disabled={scheduleBusyId !== null}
                            className="text-xs rounded-full bg-abys-navy text-white px-3 py-1 hover:opacity-90 disabled:opacity-40"
                          >
                            {scheduleBusyId === c.id
                              ? t(locale, "connectors.saving")
                              : t(locale, "connectors.saveInterval")}
                          </button>
                          <button
                            onClick={() => void saveSchedule(c.id, null)}
                            disabled={scheduleBusyId !== null || c.scheduleIntervalMinutes === null}
                            className="text-xs rounded-full border border-abys-cream-border px-3 py-1 text-abys-muted hover:text-abys-ink disabled:opacity-40"
                          >
                            {t(locale, "connectors.close")}
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] text-abys-muted">
                        {t(locale, "connectors.scheduleHelp")}
                      </p>
                    </div>
                    )}
                    {detail && (
                      <div className="mt-2 text-[11px] text-abys-muted space-y-1">
                        {(() => {
                          const health = summarizeConnectorRuns(detail.runs);
                          if (health.consecutiveFailures === 0) return null;
                          const kind = classifyConnectorError(health.lastErrorMessage);
                          const advice = retryAdvice(kind);
                          const adviceKey =
                            kind === "rate_limit"
                              ? "connectors.retryAdviceRateLimit"
                              : advice === "backoff"
                                ? "connectors.retryAdviceTransient"
                                : advice === "fix_config"
                                  ? "connectors.retryAdviceAuth"
                                  : "connectors.retryAdviceManual";
                          const note = health.lastErrorMessage
                            ? formatMessage(locale, "connectors.syncIssue", {
                                count: health.consecutiveFailures,
                                error: health.lastErrorMessage,
                              })
                            : formatMessage(locale, "connectors.syncIssueNoError", {
                                count: health.consecutiveFailures,
                              });
                          return (
                            <div
                              role="alert"
                              className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-red-700"
                            >
                              <span>{note}</span>
                              <span className="basis-full text-[10px] text-red-600/90">
                                {t(locale, adviceKey)}
                              </span>
                              {advice === "backoff" && (
                                <button
                                  onClick={() => void sync(c.id)}
                                  disabled={busy}
                                  className="rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                                >
                                  {t(locale, "connectors.retry")}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                        <p>
                          {t(locale, "connectors.records")}:{" "}
                          {detail.records.length === 0
                            ? t(locale, "connectors.none")
                            : detail.records.map((r) => `${r.entity}=${r.count}`).join(", ")}
                        </p>
                        <p>
                          {formatMessage(locale, "connectors.intelligenceTransfer", {
                            kpi: detail.promotion.kpiObservations,
                            events: detail.promotion.processEvents,
                          })}
                        </p>
                        {detail.runs.length === 0 ? (
                          <p>{t(locale, "connectors.noRunHistory")}</p>
                        ) : (
                          <ul className="space-y-0.5 list-none p-0 m-0">
                            {detail.runs.slice(0, 5).map((r) => (
                              <li key={r.id}>
                                {new Date(r.startedAt).toLocaleString(locale)} ·{" "}
                                <span
                                  className={`rounded-full px-1.5 py-0.5 ${
                                    r.trigger === "scheduled"
                                      ? "bg-abys-accent/10 text-abys-accent"
                                      : "bg-abys-cream text-abys-muted"
                                  }`}
                                >
                                  {r.trigger === "scheduled"
                                    ? t(locale, "connectors.runTriggerScheduled")
                                    : t(locale, "connectors.runTriggerManual")}
                                </span>{" "}
                                ·{" "}
                                {RUN_STATUS_LABEL[r.status] ? t(locale, RUN_STATUS_LABEL[r.status]) : r.status} ·{" "}
                                {formatMessage(locale, "connectors.runHistoryLine", {
                                  written: r.writtenCount,
                                  read: r.readCount,
                                  rejected: r.rejectedCount ?? 0,
                                })}{" "}
                                {r.error ? `· ${r.error}` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                        {detail.runs[0]?.sourceSchema?.length ? (
                          <details className="pt-1">
                            <summary className="cursor-pointer text-abys-accent">
                              {formatMessage(locale, "connectors.sourceSchemaSummary", {
                                count: detail.runs[0].sourceSchema.length,
                              })}
                            </summary>
                            <p className="mt-1">
                              {formatMessage(locale, "connectors.sourceFields", {
                                fields: detail.runs[0].sourceSchema
                                  .slice(0, 12)
                                  .map((f) => f.path)
                                  .join(", "),
                              })}
                              {detail.runs[0].sourceSchema.length > 12 ? "…" : ""}
                            </p>
                            {detail.runs[0].mappingSuggestions?.length ? (
                              <p>
                                {formatMessage(locale, "connectors.suggestions", {
                                  suggestions: detail.runs[0].mappingSuggestions
                                    .slice(0, 8)
                                    .map((s) => `${s.canonicalField} ← ${s.sourcePath}`)
                                    .join(", "),
                                })}
                              </p>
                            ) : (
                              <p>{t(locale, "connectors.noSafeSuggestion")}</p>
                            )}
                          </details>
                        ) : null}
                      </div>
                    )}
                    {mappingByConfig[c.id] && (
                      <div className="mt-3 rounded-lg border border-abys-accent/30 bg-abys-cream/60 px-3 py-3 text-[11px] text-abys-muted space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-abys-ink">
                              {formatMessage(locale, "connectors.mappingApprovedVersion", {
                                version: mappingByConfig[c.id].currentVersion,
                              })}
                            </p>
                            <p>
                              {mappingByConfig[c.id].latestRun
                                ? formatMessage(locale, "connectors.mappingSchemaSummary", {
                                    count: mappingByConfig[c.id].latestRun?.sourceFieldCount ?? 0,
                                    accepted: mappingByConfig[c.id].acceptedSuggestionCount,
                                    suggested: mappingByConfig[c.id].suggestedSuggestionCount,
                                  })
                                : t(locale, "connectors.noSchemaObservation")}
                            </p>
                          </div>
                          <button
                            onClick={() => {
                              const review = mappingByConfig[c.id];
                              setMappingDrafts((prev) => ({
                                ...prev,
                                [c.id]: JSON.stringify(review.proposedFieldMap, null, 2),
                              }));
                            }}
                            className="rounded-full border border-abys-cream-border px-3 py-1 text-abys-muted hover:text-abys-ink"
                          >
                            {t(locale, "connectors.addSuggestionsToDraft")}
                          </button>
                        </div>
                        {mappingByConfig[c.id].conflicts.length > 0 && (
                          <p className="rounded-lg bg-abys-warning-soft px-2 py-1 text-abys-warning">
                            {formatMessage(locale, "connectors.mappingConflicts", {
                              count: mappingByConfig[c.id].conflicts.length,
                            })}
                          </p>
                        )}
                        <label htmlFor={`connector-mapping-${c.id}`} className="block font-semibold text-abys-ink">
                          {t(locale, "connectors.mappingFieldLabel")}
                        </label>
                        <textarea
                          id={`connector-mapping-${c.id}`}
                          value={mappingDrafts[c.id] ?? JSON.stringify(mappingByConfig[c.id].currentFieldMap, null, 2)}
                          onChange={(event) =>
                            setMappingDrafts((prev) => ({ ...prev, [c.id]: event.target.value }))
                          }
                          rows={7}
                          spellCheck={false}
                          className="w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 font-mono text-[11px] text-abys-ink"
                        />
                        {mappingByConfig[c.id].suggestions.length > 0 && (
                          <p className="text-[10px]">
                            {formatMessage(locale, "connectors.suggestions", {
                              suggestions: mappingByConfig[c.id].suggestions
                                .slice(0, 8)
                                .map(
                                  (suggestion) =>
                                    `${suggestion.canonicalField} ← ${suggestion.sourcePath} (${Math.round(suggestion.confidence * 100)}%)`
                                )
                                .join(", "),
                            })}
                          </p>
                        )}
                        <label htmlFor={"connector-computed-kpi-map-" + c.id} className="block font-semibold text-abys-ink">
                          {t(locale, "connectors.computedKpiMapLabel")}
                        </label>
                        <textarea
                          id={"connector-computed-kpi-map-" + c.id}
                          value={mappingComputedDrafts[c.id] ?? JSON.stringify(mappingByConfig[c.id].currentComputedKpiMap ?? {}, null, 2)}
                          onChange={(event) => setMappingComputedDrafts((prev) => ({ ...prev, [c.id]: event.target.value }))}
                          rows={4}
                          spellCheck={false}
                          placeholder={t(locale, "connectors.computedKpiPlaceholder")}
                          className="w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 font-mono text-[11px] text-abys-ink"
                        />
                        <p>{t(locale, "connectors.computedKpiMapHelp")}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => void approveMapping(c.id)}
                            disabled={mappingBusyId !== null}
                            className="rounded-full bg-abys-navy px-3 py-1 text-white hover:opacity-90 disabled:opacity-40"
                          >
                            {mappingBusyId === c.id
                              ? t(locale, "connectors.approving")
                              : t(locale, "connectors.approveNewVersion")}
                          </button>
                          <span>
                            v{mappingByConfig[c.id].currentVersion} → v{mappingByConfig[c.id].currentVersion + 1}
                          </span>
                        </div>
                        {mappingByConfig[c.id].versions.length > 0 && (
                          <details>
                            <summary className="cursor-pointer text-abys-accent">
                              {formatMessage(locale, "connectors.mappingVersionHistory", {
                                count: mappingByConfig[c.id].versions.length,
                              })}
                            </summary>
                            <ul className="mt-1 space-y-0.5 list-none p-0 m-0">
                              {mappingByConfig[c.id].versions.slice(0, 5).map((version) => (
                                <li key={version.id}>
                                  v{version.version} · {formatDateTime(version.createdAt, locale)} · {version.createdBy} ·{" "}
                                  {version.changeSummary}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[11px] text-abys-muted mt-3">
            {t(locale, "connectors.footnote")}
          </p>
        </div>
      </div>
    </div>
  );
}
