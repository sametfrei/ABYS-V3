"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { useEffect, useState, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, type Locale } from "@/lib/i18n";
import { localizeServerText } from "@/lib/server-text-i18n";
import { hasPermission } from "@/lib/auth/permissions";
import { useSession } from "@/lib/use-session";

interface Evidence {
  source: string;
  summary: string;
  reliability: "high" | "medium" | "low";
}

interface Brief {
  headline: string;
  whyItMatters: string;
  whatNext: string;
  recommendation: { label: string; rationale: string; expected: string | null } | null;
  confidence: number;
  evidenceCoverage?: { present: number; total: number };
  confidenceRationale: string[];
  evidence: Evidence[];
  context: Evidence[];
  caveats: string[];
}

interface Payload {
  brief: Brief;
  sources: {
    metricLabel: string | null;
    forecastUsed: boolean;
    anomalyCount: number;
    causalCount: number;
    outcomeCount: number;
    externalContextCount: number;
    caseSignalCount: number;
    openSignalCount: number;
    openSignalScope?: "organization";
    caseSignalScope?: "case";
    outcomeScope?: "case";
  };
}

interface SignalOption {
  id: string;
  title: string;
  severity: string;
  status?: string;
}

interface ExternalContextOption {
  id: string;
  provider: string;
  sourceName: string;
  topic: string;
  geography: string;
  summary: string;
  publishedAt: string;
  observedAt: string;
  retrievedAt: string;
  relevanceScore: number;
  confidence: number;
  licenseId: string;
  attributionText: string;
  sourceObservationUri: string;
  reviewStatus: "candidate" | "accepted" | "rejected";
}

const TEXT = {
  tr: {
    rel: { high: "Yüksek", medium: "Orta", low: "Düşük" } as Record<string, string>,
    src: {
      vaka: "Vaka kanıtı", sinyal: "Vaka sinyali", bağlam: "Kurum bağlamı", tahmin: "Tahmin",
      anomali: "Anomali", nedensel: "Nedensel bağ", sonuç: "Geçmiş sonuç", external_context: "Dış bağlam",
    } as Record<string, string>,
    loadFailed: "Karar zekâsı yüklenemedi.",
    loadFailedHttp: "Karar zekâsı yüklenemedi (HTTP {status}).",
    pickSignal: "Bir sinyal seçin ve en az 3 karakterlik gerekçe yazın.",
    linkFailed: "Sinyal bağlanamadı.",
    reviewFailed: "Dış bağlam incelemesi başarısız.",
    externalLinkFailed: "Dış bağlam vakaya bağlanamadı.",
    loading: "Karar zekâsı hesaplanıyor…",
    heading: "KARAR ZEKÂSI — KANIT ÖZETİ",
    confidence: "Güven %{n}",
    coverage: "Kanıt kapsamı {p}/{t} kaynak türü",
    recommended: "ÖNERİLEN AKSİYON",
    expected: "Beklenen: ",
    evidence: "KANITLAR",
    noEvidence: "Kayıtlı kanıt yok.",
    context: "KURUM BAĞLAMI",
    external: "DIŞ BAĞLAM — KAYNAK VE LİSANS İZİ",
    externalNote: "Dış gözlemler iç KPI/muhasebe verisinden ayrı tutulur. Önce insan incelemesi, sonra vakaya açık bağlantı gerekir.",
    published: "Yayın", observed: "Gözlem", license: "Lisans", relevance: "İlgi", retrieved: "Alınma", source: "Kaynak",
    accept: "Kabul et", reject: "Reddet", linkToCase: "Bu vakaya bağla",
    linkSignal: "KANIT SİNYALİ BAĞLA", chooseSignal: "Sinyal seçin…", reasonPlaceholder: "Bu sinyal neden bu vakaya ait?",
    linking: "Bağlanıyor…", linkAsEvidence: "Kanıt olarak bağla",
    rationale: "GÜVEN GEREKÇESİ", limits: "SINIRLAR",
    sources: "Kaynaklar: {a} vakaya bağlı sinyal · {b} kurum bağlamı sinyali · {f} · {an} anomali · {c} nedensel bağ · {o} vakaya bağlı sonuç · {e} lisanslı dış bağlam gözlemi",
    forecastYes: "tahmin var", forecastNo: "tahmin yok",
    externalReason: "İnsan tarafından kabul edilmiş dış bağlam gözlemi; karar vakasına açıkça bağlandı.",
  },
  en: {
    rel: { high: "High", medium: "Medium", low: "Low" } as Record<string, string>,
    src: {
      vaka: "Case evidence", sinyal: "Case signal", bağlam: "Organisation context", tahmin: "Forecast",
      anomali: "Anomaly", nedensel: "Causal link", sonuç: "Past outcome", external_context: "External context",
    } as Record<string, string>,
    loadFailed: "Decision intelligence could not be loaded.",
    loadFailedHttp: "Decision intelligence could not be loaded (HTTP {status}).",
    pickSignal: "Choose a signal and write a reason of at least 3 characters.",
    linkFailed: "The signal could not be linked.",
    reviewFailed: "External context review failed.",
    externalLinkFailed: "External context could not be linked to the case.",
    loading: "Computing decision intelligence…",
    heading: "DECISION INTELLIGENCE — EVIDENCE SUMMARY",
    confidence: "Confidence {n}%",
    coverage: "Evidence coverage {p}/{t} source types",
    recommended: "RECOMMENDED ACTION",
    expected: "Expected: ",
    evidence: "EVIDENCE",
    noEvidence: "No recorded evidence.",
    context: "ORGANISATION CONTEXT",
    external: "EXTERNAL CONTEXT — SOURCE AND LICENCE TRAIL",
    externalNote: "External observations are kept separate from internal KPI/accounting data. Human review comes first, then an explicit link to the case.",
    published: "Published", observed: "Observed", license: "Licence", relevance: "Relevance", retrieved: "Retrieved", source: "Source",
    accept: "Accept", reject: "Reject", linkToCase: "Link to this case",
    linkSignal: "LINK AN EVIDENCE SIGNAL", chooseSignal: "Choose a signal…", reasonPlaceholder: "Why does this signal belong to this case?",
    linking: "Linking…", linkAsEvidence: "Link as evidence",
    rationale: "CONFIDENCE RATIONALE", limits: "LIMITS",
    sources: "Sources: case-linked signals {a} · organisation context signals {b} · {f} · anomalies {an} · causal links {c} · case-linked outcomes {o} · licensed external context observations {e}",
    forecastYes: "forecast available", forecastNo: "no forecast",
    externalReason: "Human-accepted external context observation; explicitly linked to the decision case.",
  },
} as const;

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] !== undefined ? String(params[k]) : m));
}

/**
 * Karar Zekâsı paneli — `/api/decision-cases/[id]/intelligence` çıktısını
 * gösterir. Veri yoksa panel boş durum metni gösterir; sahte içerik üretmez.
 */
export function DecisionIntelligencePanel({ caseId }: { caseId: string }) {
  const session = useSession();
  const locale: Locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const L = TEXT[locale];
  const tx = (text: string | null | undefined) => localizeServerText(text, locale);
  const dt = (v: string) => new Date(v).toLocaleString(locale === "tr" ? "tr-TR" : "en-GB");
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signals, setSignals] = useState<SignalOption[]>([]);
  const [acceptedExternal, setAcceptedExternal] = useState<ExternalContextOption[]>([]);
  const [candidateExternal, setCandidateExternal] = useState<ExternalContextOption[]>([]);
  const [linkedExternalIds, setLinkedExternalIds] = useState<string[]>([]);
  const [externalActionError, setExternalActionError] = useState<string | null>(null);
  const [selectedSignal, setSelectedSignal] = useState("");
  const [reason, setReason] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [res, signalRes, acceptedRes, candidateRes, linkedRes] = await Promise.all([
          fetch(`/api/decision-cases/${caseId}/intelligence`, { cache: "no-store" }),
          fetch("/api/signals", { cache: "no-store" }),
          fetch("/api/external-context?status=accepted&limit=20", { cache: "no-store" }),
          fetch("/api/external-context?status=candidate&limit=20", { cache: "no-store" }),
          fetch(`/api/decision-cases/${caseId}/external-context`, { cache: "no-store" }),
        ]);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? fill(TEXT[readLocale()].loadFailedHttp, { status: res.status }));
        if (!cancelled) {
          setData(body as Payload);
          setError(null);
          if (signalRes.ok) {
            const signalBody = (await signalRes.json()) as { signals?: SignalOption[] };
            // Normale dönüp otomatik çözülen sinyaller yeni kanıt olarak önerilmez (geçmiş korunur).
            setSignals(Array.isArray(signalBody.signals) ? signalBody.signals.filter((x) => x.status !== "resolved") : []);
          }
          if (acceptedRes.ok) {
            const externalBody = (await acceptedRes.json()) as { observations?: ExternalContextOption[] };
            setAcceptedExternal(Array.isArray(externalBody.observations) ? externalBody.observations : []);
          }
          if (candidateRes.ok) {
            const candidateBody = (await candidateRes.json()) as { observations?: ExternalContextOption[] };
            setCandidateExternal(Array.isArray(candidateBody.observations) ? candidateBody.observations : []);
          }
          if (linkedRes.ok) {
            const linkedBody = (await linkedRes.json()) as { observations?: ExternalContextOption[] };
            setLinkedExternalIds((linkedBody.observations ?? []).map((item) => item.id));
          }
        }
      } catch (err) {
        if (!cancelled) setError(clientErrorMessage(err, TEXT[readLocale()].loadFailed));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [caseId, reloadKey]);

  async function linkSignal() {
    if (!selectedSignal || reason.trim().length < 3) {
      setLinkError(L.pickSignal);
      return;
    }
    setLinking(true);
    setLinkError(null);
    try {
      const res = await fetch(`/api/decision-cases/${caseId}/signals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signalId: selectedSignal, reason: reason.trim() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? L.linkFailed);
      setSelectedSignal("");
      setReason("");
      setReloadKey((key) => key + 1);
    } catch (err) {
      setLinkError(clientErrorMessage(err, L.linkFailed));
    } finally {
      setLinking(false);
    }
  }

  async function reviewExternalContext(observationId: string, decision: "accepted" | "rejected") {
    setExternalActionError(null);
    try {
      const response = await fetch(`/api/external-context/${observationId}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? L.reviewFailed);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setExternalActionError(clientErrorMessage(err, L.reviewFailed));
    }
  }

  async function linkExternalContext(observationId: string) {
    setExternalActionError(null);
    try {
      const response = await fetch(`/api/decision-cases/${caseId}/external-context`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ observationId, reason: L.externalReason }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? L.externalLinkFailed);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setExternalActionError(clientErrorMessage(err, L.externalLinkFailed));
    }
  }

  if (error) {
    return (
      <p role="alert" className="text-xs" style={{ color: "var(--abys-critical)" }}>
        {error}
      </p>
    );
  }
  if (!data) {
    return <p className="text-sm text-abys-muted">{L.loading}</p>;
  }

  const { brief, sources } = data;
  const canLinkSignal = session ? hasPermission(session.role, "record_decision") : false;
  const canReviewExternal = session ? hasPermission(session.role, "approve_external_context") : false;
  const unlinkedAcceptedExternal = acceptedExternal.filter((item) => !linkedExternalIds.includes(item.id));
  const confidenceColor =
    brief.confidence >= 75
      ? "var(--abys-healthy)"
      : brief.confidence >= 50
        ? "var(--abys-warning)"
        : "var(--abys-critical)";

  return (
    <div className="rounded-xl border border-abys-accent/25 bg-white/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-xs tracking-widest text-abys-accent font-semibold">{L.heading}</p>
        <span className="flex flex-wrap items-center gap-2">
          {/* Güven = vakanın güveni (vaka kartıyla aynı sayı); kapsam ayrı gösterge. */}
          {brief.evidenceCoverage && (
            <span className="text-[11px] text-abys-muted" data-testid="brief-coverage">
              {fill(L.coverage, { p: brief.evidenceCoverage.present, t: brief.evidenceCoverage.total })}
            </span>
          )}
          <span
            className="text-[11px] font-semibold rounded-full px-2 py-0.5"
            style={{ color: confidenceColor, background: "rgba(255,255,255,0.7)" }}
          >
            {fill(L.confidence, { n: brief.confidence })}
          </span>
        </span>
      </div>

      <p className="text-sm font-medium text-abys-ink">{tx(brief.headline)}</p>
      <p className="text-sm text-abys-ink mt-1">{tx(brief.whyItMatters)}</p>
      <p className="text-sm text-abys-muted mt-1">{tx(brief.whatNext)}</p>

      {brief.recommendation && (
        <div className="mt-3 rounded-lg bg-abys-cream px-3 py-2">
          <p className="text-[11px] tracking-widest text-abys-muted font-semibold">{L.recommended}</p>
          <p className="text-sm text-abys-navy font-medium">{tx(brief.recommendation.label)}</p>
          <p className="text-xs text-abys-muted mt-0.5">{tx(brief.recommendation.rationale)}</p>
          {brief.recommendation.expected && (
            <p className="text-xs text-abys-ink mt-1">{L.expected}{tx(brief.recommendation.expected)}</p>
          )}
        </div>
      )}

      <p className="text-[11px] tracking-widest text-abys-muted font-semibold mt-4 mb-1">{L.evidence}</p>
      <ul className="space-y-1 list-none p-0 m-0">
        {brief.evidence.length === 0 ? (
          <li className="text-xs text-abys-muted">{L.noEvidence}</li>
        ) : (
          brief.evidence.map((e, i) => (
            <li key={i} className="text-xs text-abys-ink flex flex-wrap gap-1.5">
              <span className="text-abys-muted">[{L.src[e.source] ?? e.source}]</span>
              <span className="flex-1">{tx(e.summary)}</span>
              <span className="self-start text-[10px] rounded-full bg-abys-cream px-1.5 py-0.5 text-abys-muted">
                {L.rel[e.reliability] ?? e.reliability}
              </span>
            </li>
          ))
        )}
      </ul>

      {brief.context.length > 0 && (
        <>
          <p className="text-[11px] tracking-widest text-abys-muted font-semibold mt-4 mb-1">{L.context}</p>
          <ul className="space-y-1 list-none p-0 m-0">
            {brief.context.map((e, i) => (
              <li key={i} className="text-xs text-abys-muted flex flex-wrap gap-1.5">
                <span>[{L.src[e.source] ?? e.source}]</span>
                <span className="flex-1">{tx(e.summary)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {(canReviewExternal && candidateExternal.length > 0 || canLinkSignal && unlinkedAcceptedExternal.length > 0) && (
        <div className="mt-4 rounded-lg border border-abys-cream-border bg-abys-cream/70 px-3 py-2 space-y-3">
          <div>
            <p className="text-[11px] tracking-widest text-abys-muted font-semibold">{L.external}</p>
            <p className="text-[11px] text-abys-muted">{L.externalNote}</p>
          </div>
          {externalActionError && <p role="alert" className="text-[11px]" style={{ color: "var(--abys-critical)" }}>{externalActionError}</p>}
          {canReviewExternal && candidateExternal.map((item) => (
            <div key={item.id} className="border-t border-abys-ink/10 pt-2">
              <p className="text-xs font-medium text-abys-ink">{item.sourceName} · {item.topic} / {item.geography}</p>
              <p className="text-xs text-abys-muted">{item.summary}</p>
              <p className="text-[10px] text-abys-muted">{L.published}: {dt(item.publishedAt)} · {L.observed}: {dt(item.observedAt)} · {L.license}: {item.licenseId} · {L.relevance}: {Math.round(item.relevanceScore * 100)}%</p>
              <p className="text-[10px] text-abys-muted">{item.attributionText} · <a href={item.sourceObservationUri} target="_blank" rel="noreferrer" className="underline">{L.source}</a></p>
              <div className="flex gap-2 mt-1">
                <button type="button" onClick={() => void reviewExternalContext(item.id, "accepted")} className="text-[10px] rounded-full border px-2 py-0.5">{L.accept}</button>
                <button type="button" onClick={() => void reviewExternalContext(item.id, "rejected")} className="text-[10px] rounded-full border px-2 py-0.5">{L.reject}</button>
              </div>
            </div>
          ))}
          {canLinkSignal && unlinkedAcceptedExternal.map((item) => (
            <div key={item.id} className="border-t border-abys-ink/10 pt-2">
              <p className="text-xs font-medium text-abys-ink">{item.sourceName} · {item.topic} / {item.geography}</p>
              <p className="text-xs text-abys-muted">{item.summary}</p>
              <p className="text-[10px] text-abys-muted">{L.published}: {dt(item.publishedAt)} · {L.observed}: {dt(item.observedAt)} · {L.retrieved}: {dt(item.retrievedAt)}</p>
              <p className="text-[10px] text-abys-muted">{L.license}: {item.licenseId} · {item.attributionText} · <a href={item.sourceObservationUri} target="_blank" rel="noreferrer" className="underline">{L.source}</a></p>
              <button type="button" onClick={() => void linkExternalContext(item.id)} className="mt-1 text-[10px] rounded-full border border-abys-accent/40 text-abys-accent px-2.5 py-0.5">{L.linkToCase}</button>
            </div>
          ))}
        </div>
      )}

      {canLinkSignal && signals.length > 0 && (
        <div className="mt-4 rounded-lg border border-abys-cream-border bg-abys-cream/70 px-3 py-2">
          <p className="text-[11px] tracking-widest text-abys-muted font-semibold">{L.linkSignal}</p>
          <div className="mt-2 grid gap-2">
            <select
              value={selectedSignal}
              onChange={(event) => setSelectedSignal(event.target.value)}
              className="text-xs rounded-md border border-abys-cream-border bg-white px-2 py-1.5 text-abys-ink"
            >
              <option value="">{L.chooseSignal}</option>
              {signals.map((signal) => (
                <option key={signal.id} value={signal.id}>
                  {tx(signal.title)} · {signal.severity}
                </option>
              ))}
            </select>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              placeholder={L.reasonPlaceholder}
              className="text-xs rounded-md border border-abys-cream-border bg-white px-2 py-1.5 text-abys-ink"
            />
            {linkError && (
              <p role="alert" className="text-[11px]" style={{ color: "var(--abys-critical)" }}>
                {linkError}
              </p>
            )}
            <button
              type="button"
              onClick={linkSignal}
              disabled={linking}
              className="justify-self-start text-[11px] rounded-full border border-abys-accent/40 text-abys-accent px-3 py-1 hover:bg-abys-accent-soft disabled:opacity-50"
            >
              {linking ? L.linking : L.linkAsEvidence}
            </button>
          </div>
        </div>
      )}

      <p className="text-[11px] tracking-widest text-abys-muted font-semibold mt-4 mb-1">{L.rationale}</p>
      <ul className="space-y-0.5 list-none p-0 m-0">
        {brief.confidenceRationale.map((r, i) => (
          <li key={i} className="text-xs text-abys-muted">
            • {tx(r)}
          </li>
        ))}
      </ul>

      <p className="text-[11px] tracking-widest text-abys-muted font-semibold mt-4 mb-1">{L.limits}</p>
      <ul className="space-y-0.5 list-none p-0 m-0">
        {brief.caveats.map((c, i) => (
          <li key={i} className="text-xs text-abys-muted">
            • {tx(c)}
          </li>
        ))}
      </ul>

      <p className="text-[11px] text-abys-muted mt-3">
        {fill(L.sources, {
          a: sources.caseSignalCount,
          b: sources.openSignalCount,
          f: sources.forecastUsed ? L.forecastYes : L.forecastNo,
          an: sources.anomalyCount,
          c: sources.causalCount,
          o: sources.outcomeCount,
          e: sources.externalContextCount,
        })}
      </p>
    </div>
  );
}
