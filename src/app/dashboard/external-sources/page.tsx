"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_LOCALE, readLocale, subscribeLocale } from "@/lib/i18n";
import { secondaryFailures, showIntelEmpty } from "@/lib/external-intel-view";

/**
 * Global Industry Intelligence. Sayfa açılışı DIŞ API ÇAĞIRMAZ: yalnızca saklanan gözlemleri ve durum kayıtlarını okur.
 * Yenileme yalnızca yetkili kullanıcının düğmesiyle veya zamanlayıcıyla yapılır.
 */

interface ConfigField { key: string; label: string; kind: "list" | "locations" | "number" | "checklist" | "text"; help?: string; options?: { value: string; label: string }[] }
interface RunRow { status: string; startedAt: string; errorCode: string | null; errorMessage: string | null; ingested: number; duplicates: number; apiCalls: number; cacheHits: number; trigger: string; provider?: string }
interface ProviderStatus {
  id: string; label: string; domain: string;
  state: "not_configured" | "disabled" | "ok" | "error" | "rate_limited" | "never_run" | "license_review" | "blocked";
  health: "healthy" | "degraded" | "down" | "unknown";
  activation: string; activationAllowed: boolean; activationReason: string | null;
  missing: string[]; enabled: boolean; intervalMinutes: number; nextRunAt: string | null;
  config: Record<string, unknown>; configFields: ConfigField[];
  lastRun: RunRow | null; lastSuccessAt: string | null; lastObservedAt: string | null;
  observationCounts: { total: number; candidate: number; accepted: number; rejected: number };
  quota: { monthCalls: number; monthlyLimit: number | null; dailyLimit: number | null; providerCallsToday: number; providerCallsMonth: number; backoffUntil: string | null };
  access: { free: string; keyRequired: string; freeQuota: string; rateLimit: string; cost: string };
  catalogLicense: { commercialUse: string; licenseName: string };
  updateFrequency: string;
  license: { licenseId: string; licenseUrl: string; attributionText: string; note: string };
  envKeys: { name: string; present: boolean }[];
}
interface SignalView {
  id: string; provider: string; category: string;
  what: { headline: string; sourceStatement: string; evidenceLabel: string; disclaimer: string };
  when: { eventAt: string | null; eventTimeKnown: boolean; publishedAt: string; retrievedAt: string; freshness: string; frequency: string };
  where: { geography: string; countries: string[] };
  abysInference: { direction: string; channels: string[]; sectors: { sector: string; label: string; direction: string; channels: string[]; note: string; affectsOrg: boolean }[]; whyItMatters: string[]; impactNote: string; relevance: number; note: string };
  confidence: number; reviewStatus: string; source: { name: string; url: string; attribution: string };
}
interface Scenario { id: string; label: string; status: "assessed" | "insufficient_data"; orgRelevant: boolean; riskLevel: string | null; missing: string[]; channels: string[]; filledSlots: { id: string; label: string; evidence: { id: string; headline: string; url: string; evidenceLevel: string; freshness: string }[] }[]; alternatives: { name: string; description: string }[] | null; uncertainty: string[] }
interface CatalogEntry { id: string; name: string; domain: string; implementation: string; activation: string; status: string; access: { free: string; keyRequired: string; freeQuota: string; cost: string }; license: { commercialUse: string; licenseName: string }; verifiedAt: string; evidence: string[]; notes: string }
interface Exposure { countries: string[]; regions: string[]; inputs: string[]; products: string[]; suppliers: { name: string; country: string }[]; customers: { segment: string; country: string }[]; softwareComponents: { ecosystem: string; name: string; version: string | null }[]; vendors: string[]; extraSectors: string[]; updatedAt?: string | null }

const T = {
  tr: {
    eyebrow: "GLOBAL INDUSTRY INTELLIGENCE", title: "Küresel sektör", accent: "istihbaratı",
    subtitle: "İşletmenizin kararını etkileyebilecek dış gelişmeler: sektörünüze, ülkelerinize, girdilerinize ve yazılım envanterinize göre önem sırasına konur. Karar BAĞLAMIDIR: sayısal tahmine girmez, otomatik kabul edilmez. Bu sayfa açıldığında dış API çağrılmaz.",
    tabs: { intel: "İstihbarat", sources: "Kaynaklar", exposure: "Maruziyet profili", catalog: "Kaynak kataloğu" },
    top: "En önemli gelişmeler", none: "Gösterilecek gelişme yok. Kaynaklar kapalı olabilir veya profilinizle eşleşen veri yok; ABYS iç verilerinizle çalışmaya devam eder.",
    filters: "Filtre", country: "Ülke (ISO)", sector: "Sektör", topic: "Konu", provider: "Kaynak", all: "Tümü", apply: "Uygula",
    sourceSays: "Kaynak bildiriyor", abysInfers: "ABYS çıkarımı", why: "Neden önemli", when: "Zaman", sectors: "Etkilenen sektörler",
    scenarios: "Sektör etki senaryoları", insufficient: "Yetersiz veri — sonuç üretilmedi", missing: "Eksik kanıt",
    refreshAll: "Etkin kaynakları yenile", refresh: "Şimdi senkronla", refreshing: "Yenileniyor…", save: "Kaydet", saved: "Kaydedildi.", enabled: "Etkin", interval: "Aralık (dk)",
    state: { not_configured: "Yapılandırılmamış", disabled: "Kapalı", ok: "Çalışıyor", error: "Hata", rate_limited: "Hız sınırı / bekleme", never_run: "Henüz çalışmadı", license_review: "Hukuki inceleme gerekli", internal_only: "Yalnızca tanımlı iç kurum", blocked: "Engelli" },
    health: { healthy: "Sağlıklı", degraded: "Kısmi sorun", down: "Erişilemiyor", unknown: "Bilinmiyor" },
    lastSuccess: "Son başarılı senkron", lastData: "Son veri zamanı", quota: "Kota", cost: "Maliyet / ücretsiz kota", counts: "Gözlem (aday/kabul/red)", key: "Anahtar",
    readOnly: "Yalnızca görüntüleme yetkiniz var; yenileme ve ayar için veri yükleme yetkisi gerekir.", errLoad: "Veri okunamadı.", loading: "Yükleniyor…", retry: "Yeniden dene",
    expHelp: "Kurumunuzun beyan ettiği maruziyet. İlgililik buna göre hesaplanır; boş alanlar 'bilinmiyor' sayılır.",
    exp: { countries: "Faaliyet ülkeleri (ISO, virgülle)", regions: "İzlenen bölgeler (virgülle)", inputs: "Kritik/ithal girdiler (ör. steel, aluminium, wheat, diesel, jet_fuel, natural_gas)", products: "Ürünler (virgülle)", suppliers: "Tedarikçiler (satır başına: Ad | ülke)", customers: "Müşteri segmentleri (satır başına: Segment | ülke)", software: "Yazılım bileşenleri (satır başına: ekosistem | paket | sürüm)", vendors: "Yazılım/donanım satıcı ve ürünleri (virgülle; ör. Fortinet FortiOS)", sectors: "Ek sektörler" },
    catalogNote: "Ücretsiz erişim ve kullanım hakkı ayrıdır. internal_only kaynaklar yalnızca tanımlı tek iç kuruma açıktır; müşteri/harici tenant, dışa aktarım ve ticari ürün kullanımı yasaktır.",
    apilayer: "APILayer Marketplace: 178/178 API tarandı; ücretsiz-ticari doğrulanmış 0, entegre 0 (ayrıntı: docs/APILAYER_CATALOG.md).",
    notice: "Etki yönü, kanalı ve ilgililik ABYS'nin kural tabanlı çıkarımıdır. Haber başlıkları doğrulanmamıştır; hava bir tahmindir; istatistikler dönemseldir.",
    candidate: "aday", eventTimeUnknown: "olay zamanı bilinmiyor", perDay: "gün", today: "bugün", perMonth: "ay", evidenceLink: "kanıt",
    impl: { adapter: "adaptör", fx_module: "kur modülü", none: "entegre değil" },
    cols: { source: "Kaynak", domain: "Alan", status: "Statü", activation: "Etkinleştirme", access: "Ücretsiz / anahtar", commercial: "Ticari kullanım", verified: "Doğrulama" },
  },
  en: {
    eyebrow: "GLOBAL INDUSTRY INTELLIGENCE", title: "Global industry", accent: "intelligence",
    subtitle: "External developments that may affect your decisions, ranked by your sector, countries, inputs and software inventory. Decision CONTEXT only: never enters numeric forecasts, never auto-accepted. Opening this page makes no external API call.",
    tabs: { intel: "Intelligence", sources: "Sources", exposure: "Exposure profile", catalog: "Source catalog" },
    top: "Top developments", none: "Nothing to show. Sources may be off or no data matches your profile; ABYS keeps working on internal data.",
    filters: "Filter", country: "Country (ISO)", sector: "Sector", topic: "Topic", provider: "Source", all: "All", apply: "Apply",
    sourceSays: "Source reports", abysInfers: "ABYS inference", why: "Why it matters", when: "Time", sectors: "Affected sectors",
    scenarios: "Sector impact scenarios", insufficient: "Insufficient data — no result", missing: "Missing evidence",
    refreshAll: "Refresh enabled sources", refresh: "Sync now", refreshing: "Refreshing…", save: "Save", saved: "Saved.", enabled: "Enabled", interval: "Interval (min)",
    state: { not_configured: "Not configured", disabled: "Off", ok: "Working", error: "Error", rate_limited: "Rate limited", never_run: "Never run", license_review: "Legal review required", internal_only: "Internal organisation only", blocked: "Blocked" },
    health: { healthy: "Healthy", degraded: "Degraded", down: "Down", unknown: "Unknown" },
    lastSuccess: "Last successful sync", lastData: "Last data time", quota: "Quota", cost: "Cost / free quota", counts: "Observations (candidate/accepted/rejected)", key: "Key",
    readOnly: "View-only access; refresh and settings need the data-ingest permission.", errLoad: "Could not load data.", loading: "Loading…", retry: "Try again",
    expHelp: "Exposure declared by your organisation. Relevance is computed from it; empty fields count as unknown.",
    exp: { countries: "Operating countries (ISO, comma separated)", regions: "Watched regions", inputs: "Critical/imported inputs (e.g. steel, aluminium, wheat, diesel, jet_fuel, natural_gas)", products: "Products", suppliers: "Suppliers (per line: Name | country)", customers: "Customer segments (per line: Segment | country)", software: "Software components (per line: ecosystem | package | version)", vendors: "Software/hardware vendors and products (e.g. Fortinet FortiOS)", sectors: "Extra sectors" },
    catalogNote: "Free access and usage rights are separate. internal_only sources are limited to one configured internal organisation; no customer/external tenant, redistribution or commercial product use.",
    apilayer: "APILayer Marketplace: 178/178 APIs reviewed; verified free-commercial 0, integrated 0 (see docs/APILAYER_CATALOG.md).",
    notice: "Impact direction, channel and relevance are ABYS rule-based inferences. Headlines are unverified; weather is a forecast; statistics are periodic.",
    candidate: "candidate", eventTimeUnknown: "event time unknown", perDay: "day", today: "today", perMonth: "month", evidenceLink: "evidence",
    impl: { adapter: "adapter", fx_module: "FX module", none: "not integrated" },
    cols: { source: "Source", domain: "Domain", status: "Status", activation: "Activation", access: "Free / key", commercial: "Commercial use", verified: "Verification" },
  },
} as const;

const fmt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : "—");
const csv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const card = "rounded-xl border border-abys-cream-border bg-abys-cream p-5";
const btn = "rounded-full bg-abys-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50";
const btn2 = "rounded-full border border-abys-navy px-4 py-2 text-sm font-medium text-abys-navy disabled:opacity-50";
const input = "mt-1 block w-full rounded-lg border border-abys-cream-border bg-white px-3 py-2 text-sm";

function fieldText(f: ConfigField, v: unknown): string {
  if (f.kind === "locations") return (Array.isArray(v) ? v : []).map((l: { label?: string; query?: string }) => `${l.label ?? ""} | ${l.query ?? ""}`).join("\n");
  if (f.kind === "list") return (Array.isArray(v) ? v : []).join(", ");
  if (f.kind === "number" || f.kind === "text") return v === undefined || v === null ? "" : String(v);
  return "";
}

export default function ExternalSourcesPage() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const L = T[locale === "en" ? "en" : "tr"];
  const [tab, setTab] = useState<"intel" | "sources" | "exposure" | "catalog">("intel");
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [highlights, setHighlights] = useState<SignalView[]>([]);
  const [signals, setSignals] = useState<SignalView[]>([]);
  const [facets, setFacets] = useState<{ sectors?: Record<string, number>; countries?: Record<string, number>; categories?: Record<string, number>; providers?: Record<string, number> }>({});
  const [orgSectors, setOrgSectors] = useState<{ id: string; label: string }[]>([]);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [exposure, setExposure] = useState<Exposure | null>(null);
  const [sectorList, setSectorList] = useState<{ id: string; label: string }[]>([]);
  const [filter, setFilter] = useState({ country: "", sector: "", category: "", provider: "" });
  const [applied, setApplied] = useState(filter);
  const [error, setError] = useState<string | null>(null);
  // Yükleme hatası işlem hatasından (yenile/kaydet) ayrı tutulur: başarılı yeniden
  // yükleme yalnız yükleme hatasını temizler, işlem mesajını silmez.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, { enabled: boolean; interval: number; values: Record<string, string | string[]> }>>({});
  const [expDraft, setExpDraft] = useState<Record<string, string | string[]> | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    // Ana yükleme (durum/sinyaller) başarısızsa eski sonuçlar hata kutusunun yanında
    // güncelmiş gibi gösterilmez.
    const clearMain = () => {
      setProviders([]);
      setRuns([]);
      setHighlights([]);
      setSignals([]);
      setFacets({});
      setOrgSectors([]);
    };
    (async () => {
      // Her yeniden yüklemede (yenile, kaydet, filtre) önceki sonuç ve hata
      // geçerliliğini yitirir: eski "gelişme yok" yeni istek sürerken görünmez.
      setLoaded(false);
      setLoadError(null);
      const qs = new URLSearchParams(Object.entries(applied).filter(([, v]) => v) as [string, string][]).toString();
      const [st, sg, sc, ct, ex] = await Promise.all([
        fetch("/api/external-intel/status", { cache: "no-store" }),
        fetch(`/api/external-intel/signals${qs ? `?${qs}` : ""}`, { cache: "no-store" }),
        fetch("/api/external-intel/scenarios", { cache: "no-store" }),
        fetch("/api/external-intel/catalog", { cache: "no-store" }),
        fetch("/api/external-intel/exposure", { cache: "no-store" }),
      ]);
      if (cancelled) return;
      if (!st.ok || !sg.ok) { clearMain(); setLoadError(L.errLoad); return; }
      const status = (await st.json()) as { providers: ProviderStatus[]; runs: RunRow[] };
      const sig = (await sg.json()) as { highlights: SignalView[]; signals: SignalView[]; facets: typeof facets; orgSectors: { id: string; label: string }[] };
      if (cancelled) return;
      setProviders(status.providers);
      setRuns(status.runs);
      setHighlights(sig.highlights);
      setSignals(sig.signals);
      setFacets(sig.facets ?? {});
      setOrgSectors(sig.orgSectors ?? []);
      if (sc.ok) setScenarios(((await sc.json()) as { scenarios: Scenario[] }).scenarios);
      if (ct.ok) setCatalog(((await ct.json()) as { sources: CatalogEntry[] }).sources);
      if (ex.ok) {
        const e = (await ex.json()) as { exposure: Exposure; sectors: { id: string; label: string }[] };
        setExposure(e.exposure);
        setSectorList(e.sectors);
      } else {
        // Maruziyet okunamadıysa form eski/boş temelle gösterilmez (yanlışlıkla boş kayıt olmasın).
        setExposure(null);
      }
      if (cancelled) return;
      setLoadError(secondaryFailures({ scenarios: sc.ok, catalog: ct.ok, exposure: ex.ok }).length > 0 ? L.errLoad : null);
      setLoaded(true);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const p of status.providers) {
          if (next[p.id]) continue;
          const values: Record<string, string | string[]> = {};
          for (const f of p.configFields) values[f.key] = f.kind === "checklist" ? ((Array.isArray(p.config[f.key]) ? p.config[f.key] : []) as string[]) : fieldText(f, p.config[f.key]);
          next[p.id] = { enabled: p.enabled, interval: p.intervalMinutes, values };
        }
        return next;
      });
    })().catch(() => { if (!cancelled) { clearMain(); setLoadError(L.errLoad); } });
    return () => { cancelled = true; };
  }, [tick, applied, L.errLoad]);

  async function refresh(provider?: string) {
    setBusy(provider ?? "all"); setError(null); setNotice(null);
    const res = await fetch("/api/external-intel/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(provider ? { provider } : {}) }).catch(() => null);
    if (!res) { setError(L.errLoad); setBusy(null); return; }
    if (res.status === 403) { setCanWrite(false); setError(L.readOnly); }
    else if (!res.ok) setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? L.errLoad);
    reload();
    setBusy(null);
  }

  async function save(p: ProviderStatus) {
    const d = drafts[p.id];
    if (!d) return;
    setBusy(`save-${p.id}`); setError(null); setNotice(null);
    const config: Record<string, unknown> = {};
    for (const f of p.configFields) {
      const v = d.values[f.key];
      if (f.kind === "locations") config[f.key] = lines(String(v ?? "")).map((l) => { const [label, query] = l.includes("|") ? l.split("|").map((x) => x.trim()) : [l, l]; return { label, query }; });
      else if (f.kind === "list") config[f.key] = csv(String(v ?? ""));
      else if (f.kind === "number") { if (String(v ?? "").trim() !== "") config[f.key] = Number(v); }
      else if (f.kind === "text") { if (String(v ?? "").trim() !== "") config[f.key] = String(v).trim(); }
      else config[f.key] = v;
    }
    const res = await fetch("/api/external-intel/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: p.id, enabled: d.enabled, intervalMinutes: d.interval, config }) }).catch(() => null);
    if (!res) { setError(L.errLoad); setBusy(null); return; }
    if (res.status === 403) { setCanWrite(false); setError(L.readOnly); }
    else if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }; setError([b.error, ...(b.details ?? [])].filter(Boolean).join(" ")); }
    else { setNotice(L.saved); setDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; }); reload(); }
    setBusy(null);
  }

  const ex = expDraft ?? (exposure ? {
    countries: exposure.countries.join(", "), regions: exposure.regions.join(", "), inputs: exposure.inputs.join(", "), products: exposure.products.join(", "),
    suppliers: exposure.suppliers.map((s) => `${s.name} | ${s.country}`).join("\n"), customers: exposure.customers.map((c) => `${c.segment} | ${c.country}`).join("\n"),
    software: exposure.softwareComponents.map((c) => `${c.ecosystem} | ${c.name}${c.version ? ` | ${c.version}` : ""}`).join("\n"), vendors: exposure.vendors.join(", "), sectors: exposure.extraSectors,
  } : null);

  async function saveExposure() {
    if (!ex) return;
    setBusy("exposure"); setError(null); setNotice(null);
    const pair = (s: string, a: string, b: string) => lines(s).map((l) => { const [x, y] = l.split("|").map((t) => t.trim()); return { [a]: x, [b]: y ?? "" }; });
    const body = {
      countries: csv(String(ex.countries)), regions: csv(String(ex.regions)), inputs: csv(String(ex.inputs)), products: csv(String(ex.products)),
      suppliers: pair(String(ex.suppliers), "name", "country"), customers: pair(String(ex.customers), "segment", "country"),
      softwareComponents: lines(String(ex.software)).map((l) => { const [ecosystem, name, version] = l.split("|").map((t) => t.trim()); return { ecosystem, name, version: version || null }; }),
      vendors: csv(String(ex.vendors)), extraSectors: Array.isArray(ex.sectors) ? ex.sectors : [],
    };
    const res = await fetch("/api/external-intel/exposure", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) { setError(L.errLoad); setBusy(null); return; }
    if (res.status === 403) { setCanWrite(false); setError(L.readOnly); }
    else if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }; setError([b.error, ...(b.details ?? [])].filter(Boolean).join(" ")); }
    else { setNotice(L.saved); setExpDraft(null); reload(); }
    setBusy(null);
  }

  const SignalCard = ({ s }: { s: SignalView }) => (
    <li className="rounded-xl border border-abys-cream-border bg-white/70 px-4 py-3 text-sm" data-testid="intel-signal">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium text-abys-ink break-words">{s.what.headline}</p>
        <span className={`rounded-full px-2 py-0.5 text-xs ${s.abysInference.direction === "opportunity" ? "bg-abys-healthy-soft text-abys-healthy" : s.abysInference.direction === "risk" ? "bg-abys-critical-soft text-abys-critical" : "bg-abys-cream text-abys-muted"}`}>{s.abysInference.direction}</span>
      </div>
      <p className="mt-1 text-xs text-abys-muted">{s.what.evidenceLabel} · %{Math.round(s.confidence * 100)} · {s.reviewStatus === "accepted" ? "✓" : L.candidate} · {L.when}: {s.when.eventTimeKnown ? fmt(s.when.eventAt) : `${fmt(s.when.publishedAt)} (${L.eventTimeUnknown})`} · {s.when.freshness} · <a className="text-abys-accent underline" href={s.source.url} target="_blank" rel="noreferrer noopener">{s.source.name}</a></p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div><p className="text-[11px] font-semibold uppercase tracking-wider text-abys-muted">{L.sourceSays}</p><p className="text-xs text-abys-ink break-words">{s.what.sourceStatement}</p></div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-abys-muted">{L.abysInfers}</p>
          <p className="text-xs text-abys-ink">{s.abysInference.impactNote} · {s.abysInference.channels.join(", ")}</p>
          <p className="text-xs text-abys-ink">{L.why}: {s.abysInference.whyItMatters.join("; ") || "—"}</p>
          <p className="text-xs text-abys-muted">{L.sectors}: {s.abysInference.sectors.slice(0, 6).map((x) => `${x.label}${x.affectsOrg ? " ★" : ""}`).join(", ") || "—"}</p>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-abys-muted">{s.what.disclaimer}</p>
    </li>
  );

  return (
    <div>
      <PageHeader eyebrow={L.eyebrow} title={L.title} accent={L.accent} desc={L.subtitle} />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-6xl space-y-6">
        {!loaded && !loadError && <p role="status" className="text-sm text-abys-muted">{L.loading}</p>}
        {loadError && (
          <div role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            <p>{loadError}</p>
            <button type="button" onClick={reload} className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60 transition-colors">{L.retry}</button>
          </div>
        )}
        {error && error !== loadError && <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-abys-healthy/40 bg-abys-healthy-soft px-4 py-3 text-sm text-abys-healthy">{notice}</p>}
        <div role="tablist" className="flex flex-wrap gap-2">
          {(Object.keys(L.tabs) as (keyof typeof L.tabs)[]).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)} className={tab === k ? btn : btn2}>{L.tabs[k]}</button>
          ))}
        </div>

        {tab === "intel" && (
          <>
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg text-abys-navy">{L.top}</h2>
                <p className="text-xs text-abys-muted">{orgSectors.map((s) => s.label).join(", ")}</p>
              </div>
              {highlights.length === 0 ? (showIntelEmpty({ loaded, loadError, count: 0 }) ? <p className="mt-2 text-sm text-abys-muted">{L.none}</p> : null) : <ol className="m-0 mt-3 list-none space-y-3 p-0">{highlights.map((s) => <SignalCard key={s.id} s={s} />)}</ol>}
              <p className="mt-3 text-xs text-abys-muted">{L.notice}</p>
            </section>
            <section className={card}>
              <h2 className="font-serif text-lg text-abys-navy">{L.filters}</h2>
              <div className="mt-2 grid gap-2 sm:grid-cols-5">
                <label className="text-sm">{L.country}<input value={filter.country} maxLength={3} onChange={(e) => setFilter({ ...filter, country: e.target.value.toUpperCase() })} className={input} /></label>
                {([["sector", L.sector, facets.sectors], ["category", L.topic, facets.categories], ["provider", L.provider, facets.providers]] as const).map(([k, label, f]) => (
                  <label key={k} className="text-sm">{label}
                    <select value={filter[k]} onChange={(e) => setFilter({ ...filter, [k]: e.target.value })} className={input}>
                      <option value="">{L.all}</option>
                      {Object.entries(f ?? {}).map(([v, n]) => <option key={v} value={v}>{(k === "sector" ? sectorList.find((x) => x.id === v)?.label : undefined) ?? v} ({n})</option>)}
                    </select>
                  </label>
                ))}
                <div className="flex items-end"><button type="button" className={btn} onClick={() => setApplied(filter)}>{L.apply}</button></div>
              </div>
              <ul className="m-0 mt-3 list-none space-y-2 p-0">{signals.slice(0, 30).map((s) => <SignalCard key={s.id} s={s} />)}</ul>
            </section>
            <section className={card}>
              <h2 className="font-serif text-lg text-abys-navy">{L.scenarios}</h2>
              <ul className="m-0 mt-3 list-none space-y-3 p-0">
                {scenarios.map((sc) => (
                  <li key={sc.id} className="rounded-xl border border-abys-cream-border bg-white/70 px-4 py-3 text-sm" data-testid={`scenario-${sc.id}`}>
                    <p className="font-medium text-abys-ink">{sc.label}{sc.orgRelevant ? " ★" : ""}</p>
                    {sc.status === "insufficient_data" ? (
                      <p className="text-xs text-abys-muted">{L.insufficient}. {L.missing}: {sc.missing.join(", ")}</p>
                    ) : (
                      <>
                        <p className="text-xs text-abys-ink">Risk: {sc.riskLevel} · {sc.channels.join(", ")}</p>
                        <ul className="m-0 list-disc pl-5 text-xs">{sc.filledSlots.map((f) => <li key={f.id}>{f.label}: {f.evidence.map((e) => <a key={e.id} href={e.url} target="_blank" rel="noreferrer noopener" className="text-abys-accent underline mr-2">{e.headline.slice(0, 80)}</a>)}</li>)}</ul>
                        <ul className="m-0 mt-1 list-none p-0 text-xs text-abys-ink">{sc.alternatives?.map((a) => <li key={a.name}><strong>{a.name}:</strong> {a.description}</li>)}</ul>
                        <p className="mt-1 text-[11px] text-abys-muted">{sc.uncertainty.join(" ")}</p>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {tab === "sources" && (
          <>
            {!canWrite && <p className="text-sm text-abys-muted">{L.readOnly}</p>}
            <button type="button" disabled={busy !== null} onClick={() => void refresh()} className={btn}>{busy === "all" ? L.refreshing : L.refreshAll}</button>
            <div className="grid gap-4 lg:grid-cols-2">
              {providers.map((p) => {
                const d = drafts[p.id];
                return (
                  <section key={p.id} className={`${card} space-y-2`} data-testid={`external-provider-${p.id}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-serif text-base text-abys-navy">{p.label}</h2>
                      <span className="rounded-full border border-abys-cream-border px-3 py-1 text-xs text-abys-ink">{L.state[p.state]} · {L.health[p.health]}</span>
                    </div>
                    {p.activationReason && <p className="text-xs text-abys-critical">{p.activationReason}</p>}
                    {p.missing.length > 0 && <p className="text-xs text-abys-critical">{p.missing.join("; ")}</p>}
                    {p.envKeys.length > 0 && <p className="text-xs text-abys-muted">{L.key}: {p.envKeys.map((k) => `${k.name} ${k.present ? "✓" : "✗"}`).join(", ")}</p>}
                    <dl className="grid grid-cols-1 gap-x-4 text-xs sm:grid-cols-2">
                      <div><dt className="inline text-abys-muted">{L.lastSuccess}: </dt><dd className="inline">{fmt(p.lastSuccessAt)}</dd></div>
                      <div><dt className="inline text-abys-muted">{L.lastData}: </dt><dd className="inline">{fmt(p.lastObservedAt)}</dd></div>
                      <div><dt className="inline text-abys-muted">{L.counts}: </dt><dd className="inline">{p.observationCounts.candidate}/{p.observationCounts.accepted}/{p.observationCounts.rejected}</dd></div>
                      <div><dt className="inline text-abys-muted">{L.quota}: </dt><dd className="inline">{p.quota.providerCallsToday}{p.quota.dailyLimit ? `/${p.quota.dailyLimit} ${L.perDay}` : ` ${L.today}`} · {p.quota.providerCallsMonth}{p.quota.monthlyLimit ? `/${p.quota.monthlyLimit} ${L.perMonth}` : ` ${L.perMonth}`}</dd></div>
                      <div className="sm:col-span-2"><dt className="inline text-abys-muted">{L.cost}: </dt><dd className="inline">{p.access.cost} — {p.access.freeQuota} · {p.updateFrequency}</dd></div>
                      {p.quota.backoffUntil && <div className="sm:col-span-2 text-abys-critical">Backoff: {fmt(p.quota.backoffUntil)}</div>}
                      {p.lastRun?.errorMessage && <div className="sm:col-span-2 text-abys-critical break-words">{p.lastRun.errorCode}: {p.lastRun.errorMessage}</div>}
                    </dl>
                    <p className="text-[11px] text-abys-muted break-words">{p.license.licenseId} — {p.license.attributionText} · {p.catalogLicense.commercialUse}</p>
                    {d && (
                      <div className="space-y-2 border-t border-abys-cream-border pt-2">
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          <label className="flex items-center gap-2"><input type="checkbox" checked={d.enabled} disabled={!canWrite || !p.activationAllowed} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, enabled: e.target.checked } }))} /> {L.enabled}</label>
                          <label>{L.interval}<input type="number" min={15} max={43200} value={d.interval} disabled={!canWrite} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, interval: Number(e.target.value) || p.intervalMinutes } }))} className="ml-2 w-24 rounded-lg border border-abys-cream-border bg-white px-2 py-1" /></label>
                        </div>
                        {p.configFields.map((f) => (
                          <div key={f.key} className="text-sm">
                            {f.kind === "checklist" ? (
                              <fieldset><legend className="text-abys-muted">{f.label}</legend>
                                <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                                  {(f.options ?? []).map((o) => {
                                    const cur = (d.values[f.key] as string[]) ?? [];
                                    return <label key={o.value} className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={!canWrite} checked={cur.includes(o.value)} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, values: { ...d.values, [f.key]: e.target.checked ? [...cur, o.value] : cur.filter((c) => c !== o.value) } } }))} /> {o.label}</label>;
                                  })}
                                </div>
                              </fieldset>
                            ) : (
                              <label className="block">{f.label}
                                {f.kind === "locations" ? (
                                  <textarea rows={3} disabled={!canWrite} value={String(d.values[f.key] ?? "")} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, values: { ...d.values, [f.key]: e.target.value } } }))} className={input} />
                                ) : (
                                  <input type={f.kind === "number" ? "number" : "text"} disabled={!canWrite} value={String(d.values[f.key] ?? "")} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, values: { ...d.values, [f.key]: e.target.value } } }))} className={input} />
                                )}
                              </label>
                            )}
                            {f.help && <p className="text-[11px] text-abys-muted">{f.help}</p>}
                          </div>
                        ))}
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={!canWrite || busy !== null} onClick={() => void save(p)} className={btn}>{L.save}</button>
                          <button type="button" disabled={!canWrite || busy !== null || !p.activationAllowed} onClick={() => void refresh(p.id)} className={btn2}>{busy === p.id ? L.refreshing : L.refresh}</button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
            {runs.length > 0 && (
              <section className={card}>
                <ul className="m-0 list-none space-y-1 p-0 text-xs text-abys-ink">
                  {runs.map((r, i) => <li key={i} className="break-words">{fmt(r.startedAt)} · {r.provider} · {r.trigger} · {r.status} · +{r.ingested} / dup {r.duplicates} · API {r.apiCalls} / cache {r.cacheHits}{r.errorCode ? ` · ${r.errorCode}` : ""}</li>)}
                </ul>
              </section>
            )}
          </>
        )}

        {tab === "exposure" && ex && (
          <section className={`${card} space-y-3`}>
            <p className="text-sm text-abys-muted">{L.expHelp}{exposure?.updatedAt ? ` (${fmt(exposure.updatedAt)})` : ""}</p>
            {(["countries", "regions", "inputs", "products", "vendors"] as const).map((k) => (
              <label key={k} className="block text-sm">{L.exp[k]}<input disabled={!canWrite} value={String(ex[k] ?? "")} onChange={(e) => setExpDraft({ ...ex, [k]: e.target.value })} className={input} /></label>
            ))}
            {(["suppliers", "customers", "software"] as const).map((k) => (
              <label key={k} className="block text-sm">{L.exp[k]}<textarea rows={3} disabled={!canWrite} value={String(ex[k] ?? "")} onChange={(e) => setExpDraft({ ...ex, [k]: e.target.value })} className={input} /></label>
            ))}
            <fieldset className="text-sm"><legend className="text-abys-muted">{L.exp.sectors}</legend>
              <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-3">
                {sectorList.map((s) => {
                  const cur = (Array.isArray(ex.sectors) ? ex.sectors : []) as string[];
                  return <label key={s.id} className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={!canWrite} checked={cur.includes(s.id)} onChange={(e) => setExpDraft({ ...ex, sectors: e.target.checked ? [...cur, s.id] : cur.filter((c) => c !== s.id) })} /> {s.label}</label>;
                })}
              </div>
            </fieldset>
            <button type="button" disabled={!canWrite || busy !== null} onClick={() => void saveExposure()} className={btn}>{L.save}</button>
          </section>
        )}

        {tab === "catalog" && (
          <section className={card}>
            <p className="text-sm text-abys-ink">{L.catalogNote}</p>
            <p className="mt-1 text-sm text-abys-ink">{L.apilayer}</p>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead><tr className="text-left text-abys-muted"><th className="p-1">{L.cols.source}</th><th className="p-1">{L.cols.domain}</th><th className="p-1">{L.cols.status}</th><th className="p-1">{L.cols.activation}</th><th className="p-1">{L.cols.access}</th><th className="p-1">{L.cols.commercial}</th><th className="p-1">{L.cols.verified}</th></tr></thead>
                <tbody>
                  {catalog.map((c) => (
                    <tr key={c.id} className="border-t border-abys-cream-border align-top">
                      <td className="p-1 font-medium">{c.name}<div className="text-abys-muted">{c.implementation === "adapter" ? L.impl.adapter : c.implementation === "fx_module" ? L.impl.fx_module : L.impl.none}</div></td>
                      <td className="p-1">{c.domain}</td>
                      <td className="p-1"><code>{c.status}</code></td>
                      <td className="p-1">{c.activation}</td>
                      <td className="p-1">{c.access.free} / {c.access.keyRequired}<div className="text-abys-muted">{c.access.freeQuota}</div></td>
                      <td className="p-1">{c.license.commercialUse}<div className="text-abys-muted">{c.license.licenseName}</div></td>
                      <td className="p-1">{c.verifiedAt}<div>{c.evidence.slice(0, 2).map((u) => <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="mr-1 text-abys-accent underline">{L.evidenceLink}</a>)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
