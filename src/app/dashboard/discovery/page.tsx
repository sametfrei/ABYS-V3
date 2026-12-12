"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import { localizeServerText } from "@/lib/server-text-i18n";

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

function availabilityLabel(locale: Locale, code: string): string {
  const key = `discovery.availability.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

interface Ranking {
  packId: string;
  label: string;
  score: number;
  subsector: { id: string; label: string } | null;
  evidence: { signal: string; kind: string }[];
}

interface KpiAvailability {
  kpi: {
    id: string;
    name: string;
    nameEn?: string;
    category: string;
    formula: string;
    formulaEn?: string;
    unit: string;
    priority: string;
  };
  availability: "available" | "partial" | "unavailable";
  matchedFields: string[];
  missingFields: string[];
  entity: string | null;
  partialEntities: string[];
  nonNumericFields: string[];
  scope: "entity" | "organization";
  observed: {
    label: string;
    observationCount: number;
    numericCount: number;
    latestValue: string | null;
    latestObservedAt: string | null;
    sourceLabels: string[];
    definitionSource: string | null;
    definitionSourceRef: string | null;
    formulaText: string | null;
  } | null;
}

interface DetectedConcept {
  id: string;
  label: string;
  labelEn?: string;
  kind: string;
  confidence: number;
  entityCount: number;
  recordCount: number;
  matchedFields: { entity: string; field: string; source: "field" | "entity" }[];
}

interface BusinessModelHint {
  id: string;
  label: string;
  labelEn?: string;
  confidence: number;
  requiredConceptIds: string[];
  supportingConceptIds: string[];
  evidence: string[];
  evidenceEn?: string[];
  note: string;
}

interface ConfirmedProfile {
  id: string;
  version: number;
  industryPackId: string;
  industryPackVersion: number;
  subsectorId: string | null;
  confidence: number;
  createdAt: string;
  sourceFingerprint: string;
}

interface GoldenRecordSummary {
  canonicalEntityId: string;
  entity: string;
  label: string;
  sourceCount: number;
  recordCount: number;
  conflictCount: number;
  policyApplied: boolean;
}

interface SurvivorshipPolicy {
  entity: string;
  sourceConfigId: string;
  priority: number;
  updatedBy: string;
  updatedAt: string;
}

interface ConnectorSource {
  id: string;
  name: string;
  configVersion: number;
  config: { entity: string };
}

interface DigitalTwinState {
  financials: {
    byCurrency: Array<{ currency: string; orderValue: number; invoiceValue: number }>;
    unclassifiedValueCount: number;
    policy: string;
  };
  operations: {
    inventoryQuantity: number;
    orderCount: number;
    invoiceCount: number;
    eventCount: number;
  };
  risks: Array<{ code: string; severity: string; title: string; evidence: string }>;
  freshness: { ageMinutes: number | null; stale: boolean; thresholdHours: number };
  coverage: {
    mode: "current" | "historical";
    asOf: string;
    canonicalEntities: number;
    sourceCount: number;
    multiSourceEntities: number;
  };
}

interface ObservedEntitySchema {
  entity: string;
  records: number;
  fields: { field: string; types: Record<string, number>; observations: number; nulls: number }[];
}

interface Discovery {
  primary: Ranking | null;
  rankings: Ranking[];
  confidence: number;
  requiresConfirmation: boolean;
  diversified: boolean;
  kpis: KpiAvailability[];
  concepts: DetectedConcept[];
  businessModelHints: BusinessModelHint[];
  missingInformation: string[];
  note: string;
  inputs: { entities: Record<string, number>; fieldCount: number; kpiLabelCount: number; sectorId: string | null };
  fingerprint: string;
  observedSchema: ObservedEntitySchema[];
  confirmedProfile: ConfirmedProfile | null;
  profileIsStale: boolean;
  draftProfile: {
    id: string;
    version: number;
    confidence: number;
    createdAt: string;
    sourceFingerprint: string;
    proposal: {
      suggestedPackIds: string[];
      conceptIds: string[];
      businessModelHintIds: string[];
      fieldCount: number;
      entityCount: number;
    } | null;
  } | null;
  draftIsStale: boolean;
  kpiDrafts?: {
    pendingCount: number;
    /** Önceki sektör paketinden kalan, onaylı profile ait olmayan taslaklar. */
    otherPackCount?: number;
    items: {
      id: string;
      name: string;
      conceptId: string | null;
      provenance: {
        source: "business_profile" | "industry_pack";
        packId: string;
        packVersion: number;
        profileVersion: number | null;
      } | null;
    }[];
  };
  graphSummary: {
    coverage: {
      recordsRead: number;
      nodeCount: number;
      edgeCount: number;
      unresolvedNodeCount: number;
      truncated: boolean;
      linkedRecordCount: number;
      multiSourceNodeCount: number;
    };
    resolution: {
      linkStrategy: string;
      strongLinkRecords: number;
      sourceScopedRecords: number;
    };
    entities: { entity: string; count: number }[];
    provenance: { source: string; note: string };
  };
  catalog: {
    id: string;
    label: string;
    labelEn?: string | null;
    version: number;
    naceCodes?: string[];
    subsectors: { id: string; label: string; labelEn?: string }[];
    kpis: number;
  }[];
  provenance: { engine: string; note: string };
}

/** Paket/alt sektör adını katalogdaki resmî EN karşılığıyla gösterir (yoksa TR ad). */
function packName(catalog: Discovery["catalog"], packId: string, label: string, locale: Locale): string {
  if (locale !== "en") return label;
  return catalog.find((pack) => pack.id === packId)?.labelEn || label;
}

function subsectorName(
  catalog: Discovery["catalog"],
  packId: string,
  sub: { id: string; label: string },
  locale: Locale
): string {
  if (locale !== "en") return sub.label;
  return catalog.find((pack) => pack.id === packId)?.subsectors.find((s) => s.id === sub.id)?.labelEn || sub.label;
}

const AVAILABILITY_STYLE: Record<string, string> = {
  available: "bg-abys-healthy-soft text-abys-healthy",
  partial: "bg-abys-warning-soft text-abys-warning",
  unavailable: "bg-abys-cream text-abys-muted",
};

const POLICY_ENTITIES = [
  "customer",
  "supplier",
  "employee",
  "product",
  "order",
  "invoice",
  "payment",
  "account",
  "project",
  "inventory",
  "event",
];

function formatDateTime(locale: Locale, value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(locale);
}

export default function DiscoveryPage() {
  const locale = useLocale();
  const [data, setData] = useState<Discovery | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [packId, setPackId] = useState("");
  const [subsectorId, setSubsectorId] = useState("");
  const [draftAcknowledge, setDraftAcknowledge] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [goldenRecords, setGoldenRecords] = useState<GoldenRecordSummary[]>([]);
  const [goldenRecordsError, setGoldenRecordsError] = useState(false);
  const [digitalTwin, setDigitalTwin] = useState<DigitalTwinState | null>(null);
  const [digitalTwinError, setDigitalTwinError] = useState(false);
  const [sourcesError, setSourcesError] = useState(false);
  const [twinAsOf, setTwinAsOf] = useState("");
  const [sources, setSources] = useState<ConnectorSource[]>([]);
  const [policies, setPolicies] = useState<SurvivorshipPolicy[]>([]);
  const [policyEntity, setPolicyEntity] = useState("customer");
  const [policyDrafts, setPolicyDrafts] = useState<Record<string, string>>({});
  const [policyBusy, setPolicyBusy] = useState(false);
  // Güven sırası sonucu bölümün içinde gösterilir; sayfa başındaki genel mesaj alanı bu bölümden görünmez.
  const [policyFeedback, setPolicyFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const entitySources = sources.filter((source) => source.config.entity === policyEntity);

  async function loadDiscovery() {
    const res = await fetch("/api/discovery", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) throw new Error(
        body.error ??
          formatMessage(readLocale(), "discovery.loadFailedHttp", { status: res.status })
      );
    const discovery = body as Discovery;
    setData(discovery);
    setPackId(discovery.confirmedProfile?.industryPackId ?? discovery.primary?.packId ?? "");
    setSubsectorId(
      discovery.confirmedProfile?.subsectorId ?? discovery.primary?.subsector?.id ?? ""
    );
  }

  async function loadDigitalTwin(asOf: string) {
    const query = asOf ? `?asOf=${encodeURIComponent(new Date(asOf).toISOString())}` : "";
    const res = await fetch(`/api/digital-twin${query}`, { cache: "no-store" });
    if (!res.ok) {
      setDigitalTwinError(true);
      return;
    }
    setDigitalTwin((await res.json()) as DigitalTwinState);
    setDigitalTwinError(false);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/discovery", { cache: "no-store" });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? formatMessage(readLocale(), "discovery.loadFailedHttp", { status: res.status }));
        if (!cancelled) {
          const discovery = body as Discovery;
          setData(discovery);
          setPackId(discovery.confirmedProfile?.industryPackId ?? discovery.primary?.packId ?? "");
          setSubsectorId(
            discovery.confirmedProfile?.subsectorId ?? discovery.primary?.subsector?.id ?? ""
          );
        }
      } catch (err) {
        if (!cancelled)
            setError(
              clientErrorMessage(err, t(readLocale(), "discovery.loadFailed"))
            );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [res, twinRes, connectorRes] = await Promise.all([
          fetch("/api/canonical-entities?limit=5", { cache: "no-store" }),
          fetch("/api/digital-twin", { cache: "no-store" }),
          fetch("/api/connectors", { cache: "no-store" }),
        ]);
        if (res.ok) {
          const body = (await res.json()) as { records?: GoldenRecordSummary[] };
          if (!Array.isArray(body.records)) throw new Error("Invalid canonical records response");
          if (!cancelled) {
            setGoldenRecords(body.records);
            setGoldenRecordsError(false);
          }
        } else if (!cancelled) {
          setGoldenRecordsError(true);
        }
        if (twinRes.ok) {
          const twinBody = (await twinRes.json()) as DigitalTwinState;
          if (!cancelled) {
            setDigitalTwin(twinBody);
            setDigitalTwinError(false);
          }
        } else if (!cancelled) {
          setDigitalTwinError(true);
        }
        if (connectorRes.ok) {
          const connectorBody = (await connectorRes.json()) as { configs?: ConnectorSource[] };
          if (!Array.isArray(connectorBody.configs)) throw new Error("Invalid connector sources response");
          if (!cancelled) setSources(connectorBody.configs);
        } else if (!cancelled) {
          setSourcesError(true);
        }
      } catch {
        if (!cancelled) {
          setGoldenRecordsError(true);
          setDigitalTwinError(true);
          setSourcesError(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/survivorship-policies?entity=${encodeURIComponent(policyEntity)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as { policies?: SurvivorshipPolicy[] };
        if (cancelled) return;
        const loaded = body.policies ?? [];
        setPolicies(loaded);
        setPolicyDrafts(
          Object.fromEntries(loaded.map((policy) => [policy.sourceConfigId, String(policy.priority)]))
        );
      } catch {
        // Altın kayıt kontrolü politika servisi olmadan da görünür kalır.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [policyEntity]);

  async function saveSurvivorshipPolicy() {
    if (entitySources.length === 0) {
      setPolicyFeedback({ kind: "error", text: t(readLocale(), "discovery.policyNoSources") });
      return;
    }
    setPolicyBusy(true);
    setPolicyFeedback(null);
    try {
      const priorities = entitySources.map((source, index) => {
        const raw = policyDrafts[source.id] ?? String(index + 1);
        const priority = Number(raw);
        if (!Number.isInteger(priority) || priority < 1 || priority > 1000) {
          throw new Error(t(readLocale(), "discovery.priorityRange"));
        }
        return { sourceConfigId: source.id, priority };
      });
      if (new Set(priorities.map((item) => item.priority)).size !== priorities.length) {
        throw new Error(t(readLocale(), "discovery.priorityUnique"));
      }
      const res = await fetch("/api/survivorship-policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity: policyEntity, priorities }),
      });
      const body = (await res.json()) as { error?: string; policies?: SurvivorshipPolicy[] };
      if (!res.ok) throw new Error(body.error ?? t(readLocale(), "discovery.policySaveFailed", { status: res.status }));
      setPolicies(body.policies ?? []);
      setPolicyFeedback({ kind: "ok", text: t(readLocale(), "discovery.policySaved", { entity: policyEntity }) });
      const [goldenRes, twinRes] = await Promise.all([
        fetch("/api/canonical-entities?limit=5", { cache: "no-store" }),
        fetch("/api/digital-twin", { cache: "no-store" }),
      ]);
      if (goldenRes.ok) {
        setGoldenRecords(((await goldenRes.json()) as { records?: GoldenRecordSummary[] }).records ?? []);
      }
      if (twinRes.ok) setDigitalTwin((await twinRes.json()) as DigitalTwinState);
    } catch (err) {
      setPolicyFeedback({ kind: "error", text: clientErrorMessage(err, t(readLocale(), "discovery.policySaveFailed", { status: "-" })) });
    } finally {
      setPolicyBusy(false);
    }
  }

  async function confirmProfile() {
    if (!packId) {
      setError(t(readLocale(), "discovery.selectPack"));
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packId,
          subsectorId: subsectorId || null,
          acknowledgeConfidence: true,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? formatMessage(readLocale(), "discovery.confirmFailedHttp", { status: res.status }));
      setMessage(
        body.idempotent
          ? t(readLocale(), "discovery.profileCurrent")
          : formatMessage(readLocale(), "kpiDrafts.confirmedMessage", {
              version: body.profile.version,
              created: body.activation.createdCount,
              preserved: body.activation.preservedCount,
            })
      );
      await loadDiscovery();
    } catch (err) {
      setError(
          clientErrorMessage(err, t(readLocale(), "discovery.confirmFailed"))
        );
    } finally {
      setBusy(false);
    }
  }

  async function createDraftProfile() {
    if (!draftAcknowledge) {
      setError(t(readLocale(), "discovery.draftNeedAck"));
      return;
    }
    setDraftBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/discovery/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acknowledgeEvidence: true }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? formatMessage(readLocale(), "discovery.draftFailedHttp", { status: res.status }));
      setMessage(
        body.idempotent
          ? t(readLocale(), "discovery.draftCurrent")
          : formatMessage(readLocale(), "discovery.draftCreated", {
              version: body.profile.version,
            })
      );
      setDraftAcknowledge(false);
      await loadDiscovery();
    } catch (err) {
      setError(
        clientErrorMessage(err, t(readLocale(), "discovery.draftFailed"))
      );
    } finally {
      setDraftBusy(false);
    }
  }

  const draftEligible =
    data !== null &&
    !data.confirmedProfile &&
    (data.requiresConfirmation || !data.primary) &&
    data.inputs.fieldCount > 0;

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "discovery.eyebrow")}
        title={t(locale, "discovery.title")}
        accent={t(locale, "discovery.titleAccent")}
        desc={t(locale, "discovery.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-4xl space-y-5">
        {error && (
          <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-xl border border-abys-healthy/30 bg-abys-healthy-soft px-4 py-3 text-sm text-abys-healthy">
            {message}
          </p>
        )}
        {!data && !error && <p className="text-sm text-abys-muted">{t(locale, "discovery.analyzing")}</p>}

        {data && (
          <>
            <div className="rounded-xl border border-abys-accent/25 bg-white/70 p-5">
              {data.primary ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs tracking-widest text-abys-accent font-semibold">
                      {t(locale, "discovery.primaryHeading")}
                    </p>
                    <span className="text-[11px] text-abys-muted">
                      {formatMessage(locale, "discovery.confidence", { value: data.confidence })}
                    </span>
                  </div>
                  <p className="font-serif text-2xl text-abys-navy mt-1">
                    {packName(data.catalog, data.primary.packId, data.primary.label, locale)}
                  </p>
                  <p className="text-sm text-abys-muted">
                    {data.primary.subsector
                      ? formatMessage(locale, "discovery.subsectorPrefix", {
                          label: subsectorName(data.catalog, data.primary.packId, data.primary.subsector, locale),
                        })
                      : ""}
                    {formatMessage(locale, "discovery.score", { score: data.primary.score })}
                  </p>
                  {data.requiresConfirmation && (
                    <p className="mt-2 rounded-lg bg-abys-warning-soft px-3 py-2 text-xs text-abys-warning">
                      {t(locale, "discovery.requiresConfirmation")}
                    </p>
                  )}
                  {data.diversified && (
                    <p className="mt-2 text-xs text-abys-muted">
                      {t(locale, "discovery.diversified")}
                    </p>
                  )}
                  <p className="text-[11px] tracking-widest text-abys-muted font-semibold mt-4 mb-1">
                    {t(locale, "discovery.evidenceHeading")}
                  </p>
                  <ul className="space-y-0.5 list-none p-0 m-0">
                    {data.primary.evidence.length === 0 ? (
                      <li className="text-xs text-abys-muted">
                        {t(locale, "discovery.noEvidence")}
                      </li>
                    ) : (
                      data.primary.evidence.map((e, i) => (
                        <li key={i} className="text-xs text-abys-ink">
                          • {localizeServerText(e.signal, locale)}
                        </li>
                      ))
                    )}
                  </ul>
                </>
              ) : (
                <>
                  <p className="text-sm text-abys-ink">
                    {t(locale, "discovery.noSignal")}
                  </p>
                  <p className="text-xs text-abys-muted mt-1">
                    <Link href="/dashboard/connectors" className="text-abys-accent hover:underline">
                      {t(locale, "discovery.connectLink")}
                    </Link>{" "}
                    {t(locale, "discovery.connectHintBefore")}{" "}
                    <Link href="/dashboard/kpi" className="text-abys-accent hover:underline">
                      {t(locale, "discovery.kpiLink")}
                    </Link>{" "}
                    {t(locale, "discovery.connectHintAfter")}
                  </p>
                </>
              )}
            </div>

            <div className="rounded-xl border border-abys-accent/25 bg-white/70 p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs tracking-widest text-abys-accent font-semibold">
                    {t(locale, "discovery.contextHeading")}
                  </p>
                  <p className="text-sm text-abys-ink mt-1">
                    {data.confirmedProfile
                      ? formatMessage(locale, "discovery.confirmedProfile", {
                          version: data.confirmedProfile.version,
                          pack: data.confirmedProfile.industryPackId,
                          packVersion: data.confirmedProfile.industryPackVersion,
                        })
                      : t(locale, "discovery.noConfirmedProfile")}
                  </p>
                  {data.confirmedProfile && (
                    <p className="text-[11px] text-abys-muted mt-1">
                      {formatMessage(locale, "discovery.confirmedAt", {
                        at: new Date(data.confirmedProfile.createdAt).toLocaleString(locale),
                        confidence: data.confirmedProfile.confidence,
                        subsector: data.confirmedProfile.subsectorId
                          ? formatMessage(locale, "discovery.confirmedSubsector", {
                              id: data.confirmedProfile.subsectorId,
                            })
                          : "",
                      })}
                    </p>
                  )}
                  {(data.kpiDrafts?.pendingCount ?? 0) > 0 && (
                    <div
                      data-testid="kpi-drafts-pending"
                      className="mt-2 rounded-lg bg-abys-accent-soft px-3 py-2 text-xs text-abys-accent space-y-1"
                    >
                      <p className="font-semibold">
                        {formatMessage(locale, "kpiDrafts.pending", {
                          count: data.kpiDrafts?.pendingCount ?? 0,
                        })}
                      </p>
                      <p className="text-[11px] text-abys-muted">
                        {t(locale, "kpiDrafts.provenanceNote")}
                      </p>
                      <Link href="/dashboard/kpi" className="text-abys-accent hover:underline">
                        {t(locale, "kpiDrafts.reviewLink")}
                      </Link>
                    </div>
                  )}
                  {(data.kpiDrafts?.otherPackCount ?? 0) > 0 && (
                    <p
                      data-testid="kpi-drafts-other-pack"
                      className="mt-2 rounded-lg bg-abys-cream px-3 py-2 text-[11px] text-abys-muted"
                    >
                      {formatMessage(locale, "kpiDrafts.otherPack", { count: data.kpiDrafts?.otherPackCount ?? 0 })}
                    </p>
                  )}
                  {data.profileIsStale && (
                    <p className="mt-2 rounded-lg bg-abys-warning-soft px-3 py-2 text-xs text-abys-warning">
                      {t(locale, "discovery.profileStale")}
                    </p>
                  )}
                </div>
                <span className="text-[10px] rounded-full bg-abys-accent-soft px-2 py-1 text-abys-accent">
                  {t(locale, "discovery.versionedBadge")}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-xs text-abys-muted">
                  {t(locale, "discovery.packLabel")}
                  <select
                    value={packId}
                    onChange={(event) => {
                      setPackId(event.target.value);
                      setSubsectorId("");
                    }}
                    className="mt-1 w-full text-sm rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2"
                  >
                    <option value="">{t(locale, "discovery.packPlaceholder")}</option>
                    {data.catalog.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {(locale === "en" && pack.labelEn) || pack.label} · v{pack.version}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-abys-muted">
                  {t(locale, "discovery.subsectorLabel")}
                  <select
                    value={subsectorId}
                    onChange={(event) => setSubsectorId(event.target.value)}
                    className="mt-1 w-full text-sm rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2"
                  >
                    <option value="">{t(locale, "discovery.subsectorGeneral")}</option>
                    {(data.catalog.find((pack) => pack.id === packId)?.subsectors ?? []).map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {(locale === "en" && sub.labelEn) || sub.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-abys-muted">
                  {t(locale, "discovery.confirmHint")}
                </p>
                <button
                  onClick={() => void confirmProfile()}
                  disabled={busy || !packId}
                  className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40"
                >
                  {busy ? t(locale, "discovery.confirming") : t(locale, "discovery.confirm")}
                </button>
              </div>
            </div>

            {(data.draftProfile || draftEligible) && (
              <div className="rounded-xl border border-abys-warning/30 bg-white/70 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs tracking-widest text-abys-warning font-semibold">
                      {t(locale, "discovery.draftHeading")}
                    </p>
                    <p className="text-sm text-abys-ink mt-1">
                      {t(locale, "discovery.draftHint")}
                    </p>
                  </div>
                  <span className="text-[10px] rounded-full bg-abys-warning-soft px-2 py-1 text-abys-warning">
                    {t(locale, "discovery.draftBadge")}
                  </span>
                </div>

                {data.draftProfile && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-abys-muted">
                      {formatMessage(locale, "discovery.draftExists", {
                        version: data.draftProfile.version,
                        confidence: data.draftProfile.confidence,
                        at: new Date(data.draftProfile.createdAt).toLocaleString(locale),
                      })}
                    </p>
                    {data.draftProfile.proposal && (
                      <p className="text-[11px] text-abys-muted">
                        {formatMessage(locale, "discovery.draftProposal", {
                          fields: data.draftProfile.proposal.fieldCount,
                          entities: data.draftProfile.proposal.entityCount,
                          concepts: data.draftProfile.proposal.conceptIds.length,
                          models: data.draftProfile.proposal.businessModelHintIds.length,
                        })}
                      </p>
                    )}
                    {data.draftIsStale && (
                      <p className="rounded-lg bg-abys-warning-soft px-3 py-2 text-xs text-abys-warning">
                        {t(locale, "discovery.draftStale")}
                      </p>
                    )}
                  </div>
                )}

                {(!data.draftProfile || data.draftIsStale) && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-abys-muted">{t(locale, "discovery.draftEmpty")}</p>
                    <label className="flex items-start gap-2 text-xs text-abys-ink">
                      <input
                        type="checkbox"
                        checked={draftAcknowledge}
                        onChange={(event) => setDraftAcknowledge(event.target.checked)}
                        className="mt-0.5"
                      />
                      <span>{t(locale, "discovery.draftAck")}</span>
                    </label>
                    <button
                      onClick={() => void createDraftProfile()}
                      disabled={draftBusy || !draftAcknowledge}
                      className="text-sm rounded-full border border-abys-warning px-4 py-1.5 text-abys-warning hover:bg-abys-warning-soft disabled:opacity-40"
                    >
                      {draftBusy
                        ? t(locale, "discovery.draftCreating")
                        : t(locale, "discovery.draftCreate")}
                    </button>
                  </div>
                )}
              </div>
            )}

            {data.rankings.length > 1 && (
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                  {t(locale, "discovery.alternativesHeading")}
                </p>
                <ul className="space-y-1 list-none p-0 m-0">
                  {data.rankings.map((r) => (
                    <li key={r.packId} className="flex items-center justify-between text-sm text-abys-ink">
                      <span>{packName(data.catalog, r.packId, r.label, locale)}</span>
                      <span className="font-mono text-abys-muted">{r.score}/100</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 overflow-x-auto">
              <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                {t(locale, "discovery.kpiHeading")}
              </p>
              {data.kpis.length === 0 ? (
                <p className="text-sm text-abys-muted">{t(locale, "discovery.kpiEmpty")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-abys-muted">
                      <th className="py-1 font-medium">KPI</th>
                      <th className="py-1 font-medium">{t(locale, "discovery.colStatus")}</th>
                      <th className="py-1 font-medium">{t(locale, "discovery.colFormula")}</th>
                      <th className="py-1 font-medium">{t(locale, "discovery.colObserved")}</th>
                      <th className="py-1 font-medium">{t(locale, "discovery.colMissing")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.kpis.map((k) => (
                      <tr key={k.kpi.id} className="text-abys-ink align-top">
                        <td className="py-1">
                          {(locale === "en" && k.kpi.nameEn) || k.kpi.name}
                          <span className="block text-[10px] text-abys-muted">
                            {k.kpi.category} · {k.kpi.priority}
                          </span>
                        </td>
                        <td className="py-1">
                          <span className={`text-[10px] rounded-full px-2 py-0.5 ${AVAILABILITY_STYLE[k.availability]}`}>
                            {availabilityLabel(locale, k.availability)}
                          </span>
                          {k.entity ? (
                            <span className="block text-[10px] text-abys-muted mt-0.5">
                              {formatMessage(locale, "discovery.kpiEntityScope", { entity: k.entity })}
                            </span>
                          ) : k.availability === "partial" && k.partialEntities.length > 0 ? (
                            <span className="block text-[10px] text-abys-muted mt-0.5">
                              {formatMessage(locale, "discovery.kpiSplitScope", {
                                entities: k.partialEntities.join(", "),
                              })}
                            </span>
                          ) : null}
                          {k.nonNumericFields.length > 0 ? (
                            <span className="block text-[10px] text-abys-warning mt-0.5">
                              {formatMessage(locale, "discovery.kpiNonNumeric", {
                                fields: k.nonNumericFields.join(", "),
                              })}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-1 text-xs text-abys-muted max-w-[220px]">{(locale === "en" && k.kpi.formulaEn) || k.kpi.formula}</td>
                        <td className="py-1 text-xs text-abys-muted max-w-[180px]">
                          {k.observed ? (
                            <>
                              <span className="block text-abys-ink">
                                {formatMessage(locale, "discovery.observedLine", {
                                  count: k.observed.observationCount,
                                  value: k.observed.latestValue ?? "—",
                                })}
                              </span>
                              <span className="block text-[10px]">
                                {k.observed.sourceLabels.join(", ")}
                              </span>
                              {(k.observed.definitionSourceRef ||
                                k.observed.definitionSource === "manual") && (
                                <span className="block text-[10px] font-mono">
                                  {k.observed.definitionSourceRef ??
                                    t(locale, "discovery.observedManual")}
                                </span>
                              )}
                              {k.observed.numericCount < k.observed.observationCount && (
                                <span className="block text-[10px] text-abys-warning">
                                  {formatMessage(locale, "discovery.observedInvalid", {
                                    count: k.observed.observationCount - k.observed.numericCount,
                                  })}
                                </span>
                              )}
                            </>
                          ) : (
                            <span>{t(locale, "discovery.observedNone")}</span>
                          )}
                        </td>
                        <td className="py-1 text-xs text-abys-muted">
                          {k.missingFields.length === 0 ? "—" : k.missingFields.join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {data.concepts.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                  <p className="text-xs tracking-widest text-abys-muted font-semibold mb-1">
                    {t(locale, "discovery.conceptsHeading")}
                  </p>
                  <p className="text-[10px] text-abys-muted mb-3">{t(locale, "discovery.conceptsHint")}</p>
                  <div className="flex flex-wrap gap-2">
                    {data.concepts.slice(0, 8).map((concept) => (
                      <span
                        key={concept.id}
                        className="rounded-full border border-abys-cream-border bg-white/60 px-2.5 py-1 text-xs text-abys-ink"
                        title={`${concept.entityCount} · ${concept.recordCount}`}
                      >
                        {(locale === "en" && concept.labelEn) || concept.label}
                        <span className="ml-1.5 text-[10px] text-abys-muted">{locale === "en" ? `${concept.confidence}%` : `%${concept.confidence}`}</span>
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-[10px] text-abys-muted">
                    {formatMessage(locale, "discovery.conceptsCoverage", {
                      count: data.concepts.length,
                      evidence: data.concepts.reduce((sum, concept) => sum + concept.matchedFields.length, 0),
                    })}
                  </p>
                </div>

                <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                  <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                    {t(locale, "discovery.modelsHeading")}
                  </p>
                  {data.businessModelHints.length === 0 ? (
                    <p className="text-sm text-abys-muted">{t(locale, "discovery.modelsEmpty")}</p>
                  ) : (
                    <ul className="space-y-2">
                      {data.businessModelHints.slice(0, 3).map((hint) => (
                        <li key={hint.id} className="text-sm text-abys-ink">
                          <div className="flex items-center justify-between gap-2">
                            <span>{(locale === "en" && hint.labelEn) || hint.label}</span>
                            <span className="font-mono text-[10px] text-abys-muted">{locale === "en" ? `${hint.confidence}%` : `%${hint.confidence}`}</span>
                          </div>
                          <p className="text-[10px] text-abys-muted">{(locale === "en" && hint.evidenceEn ? hint.evidenceEn : hint.evidence).join(" · ")}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-[10px] text-abys-muted">{t(locale, "discovery.modelNote")}</p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                  {t(locale, "discovery.schemaHeading")}
                </p>
                {data.observedSchema.length === 0 ? (
                  <p className="text-sm text-abys-muted">{t(locale, "discovery.schemaEmpty")}</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {data.observedSchema.map((entity) => (
                      <div key={entity.entity}>
                        <p className="text-sm text-abys-ink">
                          {entity.entity} <span className="text-[11px] text-abys-muted">
                          {formatMessage(locale, "discovery.recordCount", { count: entity.records })}
                        </span>
                        </p>
                        <p className="text-[11px] text-abys-muted">
                          {entity.fields
                            .map(
                              (field) =>
                                `${field.field}:${Object.entries(field.types)
                                  .map(([type, count]) => `${type}×${count}`)
                                  .join("|")}`
                            )
                            .join(" · ")}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                  {t(locale, "discovery.graphHeading")}
                </p>
                <p className="font-serif text-2xl text-abys-navy">
                  {formatMessage(locale, "discovery.graphCounts", {
                    nodes: data.graphSummary.coverage.nodeCount,
                    edges: data.graphSummary.coverage.edgeCount,
                  })}
                </p>
                <p className="text-xs text-abys-muted mt-1">
                  {formatMessage(locale, "discovery.unresolved", {
                    count: data.graphSummary.coverage.unresolvedNodeCount,
                  })}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white/60 px-2 py-2">
                    <p className="font-serif text-lg text-abys-navy">{data.graphSummary.coverage.multiSourceNodeCount}</p>
                    <p className="text-[10px] text-abys-muted">{t(locale, "discovery.multiSource")}</p>
                  </div>
                  <div className="rounded-lg bg-white/60 px-2 py-2">
                    <p className="font-serif text-lg text-abys-navy">{data.graphSummary.resolution.strongLinkRecords}</p>
                    <p className="text-[10px] text-abys-muted">{t(locale, "discovery.strongIdentity")}</p>
                  </div>
                  <div className="rounded-lg bg-white/60 px-2 py-2">
                    <p className="font-serif text-lg text-abys-navy">{data.graphSummary.resolution.sourceScopedRecords}</p>
                    <p className="text-[10px] text-abys-muted">{t(locale, "discovery.sourceScoped")}</p>
                  </div>
                </div>
                <p className="text-[10px] text-abys-muted mt-2">{localizeServerText(data.graphSummary.resolution.linkStrategy, locale)}</p>
                <p className="text-[11px] text-abys-muted mt-3">
                  {data.graphSummary.entities.length === 0
                    ? t(locale, "discovery.graphEmpty")
                    : data.graphSummary.entities.map((entity) => `${entity.entity}=${entity.count}`).join(" · ")}
                </p>
                <p className="text-[10px] text-abys-muted mt-2">{localizeServerText(data.graphSummary.provenance.note, locale)}</p>
              </div>
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
                  {t(locale, "discovery.goldenHeading")}
                </p>
                {goldenRecordsError ? (
                  <p role="alert" className="text-sm text-abys-critical">{t(locale, "discovery.loadFailed")}</p>
                ) : goldenRecords.length === 0 ? (
                  <p className="text-sm text-abys-muted">{t(locale, "discovery.goldenEmpty")}</p>
                ) : (
                  <div className="space-y-3">
                    {goldenRecords.map((record) => (
                      <div key={`${record.entity}:${record.canonicalEntityId}`} className="rounded-lg bg-white/60 px-3 py-2">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm text-abys-ink">{record.label}</p>
                            <p className="text-[10px] text-abys-muted">
                              {formatMessage(locale, "discovery.goldenMeta", {
                                entity: record.entity,
                                sources: record.sourceCount,
                                records: record.recordCount,
                              })}
                            </p>
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${
                            record.conflictCount > 0
                              ? "bg-abys-warning-soft text-abys-warning"
                              : "bg-abys-healthy-soft text-abys-healthy"
                          }`}>
                            {record.conflictCount > 0
                              ? formatMessage(locale, "discovery.conflicts", {
                                  count: record.conflictCount,
                                })
                              : t(locale, "discovery.consistent")}
                          </span>
                        </div>
                        <p className="text-[10px] text-abys-muted mt-1">
                          {record.policyApplied
                            ? t(locale, "discovery.policyApplied")
                            : t(locale, "discovery.freshnessApplied")}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-abys-muted mt-3">
                  {t(locale, "discovery.goldenNote")}
                </p>
              </div>
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs tracking-widest text-abys-muted font-semibold">
                      {t(locale, "discovery.policyHeading")}
                    </p>
                    <p className="text-[11px] text-abys-muted mt-1">
                      {t(locale, "discovery.policyHint")}
                    </p>
                  </div>
                  <select
                    value={policyEntity}
                    onChange={(event) => { setPolicyEntity(event.target.value); setPolicyFeedback(null); }}
                    className="rounded-lg border border-abys-cream-border bg-white/70 px-2 py-1 text-xs text-abys-ink"
                    aria-label={t(locale, "discovery.policyEntityAria")}
                  >
                    {POLICY_ENTITIES.map((entity) => (
                      <option key={entity} value={entity}>
                        {entity}
                      </option>
                    ))}
                  </select>
                </div>
                {sourcesError ? (
                  <p role="alert" className="mt-3 text-sm text-abys-critical">{t(locale, "discovery.loadFailed")}</p>
                ) : entitySources.length === 0 ? (
                  <p className="text-sm text-abys-muted mt-3">
                    {t(locale, "discovery.policyNoSources")}
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {entitySources.map((source, index) => {
                      const existingPolicy = policies.find((policy) => policy.sourceConfigId === source.id);
                      return (
                        <div key={source.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/60 px-3 py-2">
                          <div>
                            <p className="text-sm text-abys-ink">{source.name}</p>
                            <p className="text-[10px] text-abys-muted">
                              {formatMessage(locale, "discovery.sourceMeta", {
                                id: source.id,
                                version: source.configVersion,
                                policy: existingPolicy
                                  ? formatMessage(locale, "discovery.sourcePolicyUpdated", {
                                      by: existingPolicy.updatedBy,
                                      at: formatDateTime(locale, existingPolicy.updatedAt),
                                    })
                                  : t(locale, "discovery.sourceNoPolicy"),
                              })}
                            </p>
                          </div>
                          <label className="flex items-center gap-2 text-[11px] text-abys-muted">
                            {t(locale, "discovery.priorityLabel")}
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              step={1}
                              value={policyDrafts[source.id] ?? String(index + 1)}
                              onChange={(event) =>
                                setPolicyDrafts((prev) => ({ ...prev, [source.id]: event.target.value }))
                              }
                              className="w-20 rounded-lg border border-abys-cream-border bg-white/80 px-2 py-1 text-xs text-abys-ink"
                            />
                          </label>
                        </div>
                      );
                    })}
                    <button
                      onClick={() => void saveSurvivorshipPolicy()}
                      disabled={policyBusy}
                      className="rounded-full bg-abys-navy px-4 py-1.5 text-xs text-white hover:opacity-90 disabled:opacity-40"
                    >
                      {policyBusy ? t(locale, "discovery.policySaving") : t(locale, "discovery.policySave")}
                    </button>
                    {policyFeedback && (
                      <p
                        role={policyFeedback.kind === "error" ? "alert" : "status"}
                        className={policyFeedback.kind === "error" ? "text-xs text-abys-critical" : "text-xs text-abys-healthy"}
                      >
                        {policyFeedback.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <p className="text-xs tracking-widest text-abys-muted font-semibold">
                    {t(locale, "discovery.twinHeading")}
                  </p>
                  <label className="text-[10px] text-abys-muted">
                    {t(locale, "discovery.twinAsOf")}{" "}
                    <input
                      type="datetime-local"
                      value={twinAsOf}
                      onChange={(event) => {
                        const value = event.target.value;
                        setTwinAsOf(value);
                        void loadDigitalTwin(value);
                      }}
                      className="rounded-lg border border-abys-cream-border bg-white/70 px-2 py-1 text-[10px]"
                    />
                  </label>
                </div>
                {!digitalTwin ? (
                  <p role={digitalTwinError ? "alert" : "status"} className={digitalTwinError ? "text-sm text-abys-critical" : "text-sm text-abys-muted"}>
                    {digitalTwinError ? t(locale, "discovery.loadFailed") : t(locale, "discovery.twinEmpty")}
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-white/60 px-2 py-2">
                        <p className="font-serif text-lg text-abys-navy">{digitalTwin.coverage.canonicalEntities}</p>
                        <p className="text-[10px] text-abys-muted">{t(locale, "discovery.twinCanonical")}</p>
                      </div>
                      <div className="rounded-lg bg-white/60 px-2 py-2">
                        <p className="font-serif text-lg text-abys-navy">{digitalTwin.operations.orderCount}</p>
                        <p className="text-[10px] text-abys-muted">{t(locale, "discovery.twinOrders")}</p>
                      </div>
                      <div className="rounded-lg bg-white/60 px-2 py-2">
                        <p className="font-serif text-lg text-abys-navy">{digitalTwin.risks.length}</p>
                        <p className="text-[10px] text-abys-muted">{t(locale, "discovery.twinRisks")}</p>
                      </div>
                    </div>
                    <div className="mt-3 space-y-1">
                      {digitalTwin.financials.byCurrency.length === 0 ? (
                        <p className="text-[11px] text-abys-muted">{t(locale, "discovery.twinNoFinancials")}</p>
                      ) : (
                        digitalTwin.financials.byCurrency.map((currency) => (
                          <p key={currency.currency} className="text-[11px] text-abys-muted">
                            {formatMessage(locale, "discovery.twinFinancialLine", {
                              currency: currency.currency,
                              orders: currency.orderValue.toLocaleString(locale),
                              invoices: currency.invoiceValue.toLocaleString(locale),
                            })}
                          </p>
                        ))
                      )}
                      {digitalTwin.financials.unclassifiedValueCount > 0 && (
                        <p className="text-[10px] text-abys-warning">
                          {formatMessage(locale, "discovery.twinUnclassified", {
                            count: digitalTwin.financials.unclassifiedValueCount,
                          })}
                        </p>
                      )}
                    </div>
                    <p className="text-[10px] text-abys-muted mt-2">
                      {digitalTwin.coverage.mode === "historical"
                        ? formatMessage(locale, "discovery.twinHistorical", {
                            at: formatDateTime(locale, digitalTwin.coverage.asOf),
                          })
                        : t(locale, "discovery.twinCurrent")}
                      {formatMessage(locale, "discovery.twinAge", {
                        age:
                          digitalTwin.freshness.ageMinutes === null
                            ? "—"
                            : formatMessage(locale, "discovery.twinMinutes", {
                                value: digitalTwin.freshness.ageMinutes,
                              }),
                      })}
                      {digitalTwin.freshness.stale
                        ? t(locale, "discovery.twinStale")
                        : t(locale, "discovery.twinFresh")}
                    </p>
                    {digitalTwin.risks.slice(0, 3).map((risk) => (
                      <p key={`${risk.code}:${risk.title}`} className={`text-[10px] mt-1 ${risk.severity === "critical" ? "text-abys-warning" : "text-abys-muted"}`}>
                        {localizeServerText(risk.title, locale)} — {localizeServerText(risk.evidence, locale)}
                      </p>
                    ))}
                    <p className="text-[10px] text-abys-muted mt-2">{localizeServerText(digitalTwin.financials.policy, locale)}</p>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 text-xs text-abys-muted space-y-1">
              <p className="text-[11px] tracking-widest font-semibold">
                {t(locale, "discovery.inputsHeading")}
              </p>
              <p>
                {t(locale, "discovery.inputsEntities")}{" "}
                {Object.keys(data.inputs.entities).length === 0
                  ? t(locale, "discovery.inputsNone")
                  : Object.entries(data.inputs.entities)
                      .map(([e, n]) => `${e}=${n}`)
                      .join(", ")}
              </p>
              <p>
                {formatMessage(locale, "discovery.inputsSummary", {
                  fields: data.inputs.fieldCount,
                  labels: data.inputs.kpiLabelCount,
                  sector: data.inputs.sectorId ?? "—",
                })}
              </p>
              {data.missingInformation.length > 0 && (
                <>
                  <p className="pt-2 text-[11px] tracking-widest font-semibold">
                    {t(locale, "discovery.missingHeading")}
                  </p>
                  <ul className="space-y-0.5">
                    {data.missingInformation.map((m, i) => (
                      <li key={i}>• {localizeServerText(m, locale)}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="pt-2">{localizeServerText(data.note, locale)}</p>
              <p>{localizeServerText(data.provenance.note, locale)}</p>
              <p>
                {formatMessage(locale, "discovery.catalogLine", {
                  list: data.catalog.map((c) => `${(locale === "en" && c.labelEn) || c.label} v${c.version}`).join(" · "),
                })}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
