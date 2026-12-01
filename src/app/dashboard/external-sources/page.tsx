"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_LOCALE, readLocale, subscribeLocale } from "@/lib/i18n";

interface RunRow { status: string; finishedAt: string | null; startedAt: string; errorCode: string | null; errorMessage: string | null; ingested: number; duplicates: number; apiCalls: number; cacheHits: number; trigger: string }
interface ProviderStatus {
  id: "weatherapi" | "gdelt" | "worldbank";
  label: string;
  state: "not_configured" | "disabled" | "ok" | "error" | "rate_limited" | "never_run";
  missing: string[];
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  config: { locations?: { label: string; query: string }[]; categories?: string[]; watchRegions?: string[]; countries?: string[]; indicators?: string[] };
  lastRun: RunRow | null;
  lastSuccessAt: string | null;
  lastObservedAt: string | null;
  lastRetrievedAt: string | null;
  observationCounts: { total: number; candidate: number; accepted: number; rejected: number };
  quota: { monthCalls: number; monthlyLimit: number | null; backoffUntil: string | null; lastStatus: number | null };
  license: { licenseId: string; licenseUrl: string; attributionText: string; note: string };
  requiredEnv: string | null;
  keyPresent: boolean | null;
}
interface WeatherItem { id: string; topic: string; summary: string; stale: boolean; validTo: string | null; retrievedAt: string; kind: string | null }

const TEXT = {
  tr: {
    eyebrow: "DIŞ VERİ KAYNAKLARI", title: "Dış veri", accent: "kaynakları",
    subtitle: "Hava, haber ve makro göstergeler karar BAĞLAMIDIR: sayısal tahminlere girmez, otomatik kabul edilmez. Bu sayfa açıldığında dış API çağrılmaz.",
    refreshAll: "Tümünü yenile", refresh: "Yenile", refreshing: "Yenileniyor…", save: "Kaydet", saved: "Kaydedildi.",
    state: { not_configured: "Yapılandırılmamış", disabled: "Kapalı", ok: "Çalışıyor", error: "Hata", rate_limited: "Hız sınırı / bekleme", never_run: "Henüz çalışmadı" },
    enabled: "Etkin", interval: "Aralık (dk)", lastSuccess: "Son başarılı alım", lastData: "Son veri zamanı", lastRun: "Son çalışma", never: "—", missing: "Eksik", keyMissing: "Sunucuda WEATHERAPI_API_KEY tanımlı değil (yönetici ortam değişkeni olarak ayarlamalı).", keyPresent: "Anahtar sunucuda tanımlı (değeri gösterilmez).",
    license: "Lisans / atıf", counts: "Gözlemler (aday / kabul / red)", quota: "Bu ay API çağrısı", backoff: "Geri çekilme bitişi",
    weatherLocs: "Lokasyonlar (satır başına: Etiket | şehir veya enlem,boylam)", gdeltRegions: "İzlenen bölgeler (virgülle)", gdeltCats: "Haber kategorileri", wbCountries: "Ülkeler (ISO kodu, virgülle)", noLoc: "Lokasyon tanımlı değil: hava verisi gösterilmez.",
    weatherTitle: "Hava (saklanan tahminler)", weatherNotice: "Bu bir hava TAHMİNİDİR; tek başına iş güvenliği veya operasyonel güvenlik kararı kaynağı olamaz.", stale: "BAYAT", noWeather: "Saklanmış hava gözlemi yok.",
    recent: "Son çalışmalar", readOnly: "Yalnızca görüntüleme yetkiniz var; yenileme ve ayar için veri yükleme yetkisi gerekir.", errLoad: "Durum okunamadı.", annual: "Makro göstergeler YILLIKTIR (dönemsel); günlük veri değildir.",
  },
  en: {
    eyebrow: "EXTERNAL DATA SOURCES", title: "External data", accent: "sources",
    subtitle: "Weather, news and macro indicators are decision CONTEXT: they never enter numeric forecasts and are never auto-accepted. Opening this page makes no external API call.",
    refreshAll: "Refresh all", refresh: "Refresh", refreshing: "Refreshing…", save: "Save", saved: "Saved.",
    state: { not_configured: "Not configured", disabled: "Off", ok: "Working", error: "Error", rate_limited: "Rate limited / backing off", never_run: "Never run" },
    enabled: "Enabled", interval: "Interval (min)", lastSuccess: "Last successful fetch", lastData: "Last data time", lastRun: "Last run", never: "—", missing: "Missing", keyMissing: "WEATHERAPI_API_KEY is not set on the server (an administrator must set it as an environment variable).", keyPresent: "Key is set on the server (value never shown).",
    license: "License / attribution", counts: "Observations (candidate / accepted / rejected)", quota: "API calls this month", backoff: "Backoff until",
    weatherLocs: "Locations (one per line: Label | city or lat,lon)", gdeltRegions: "Watched regions (comma separated)", gdeltCats: "News categories", wbCountries: "Countries (ISO code, comma separated)", noLoc: "No location configured: no weather data is shown.",
    weatherTitle: "Weather (stored forecasts)", weatherNotice: "This is a weather FORECAST; it must not be the sole source for workplace or operational safety decisions.", stale: "STALE", noWeather: "No stored weather observations.",
    recent: "Recent runs", readOnly: "You have view-only access; refresh and settings need the data-ingest permission.", errLoad: "Could not read status.", annual: "Macro indicators are ANNUAL (periodic); not daily data.",
  },
} as const;

const CATS = [["armed_conflict", "Silahlı çatışma / savaş"], ["military_activity", "Askeri hareket / saldırı"], ["ceasefire_peace", "Ateşkes / barış görüşmesi"], ["sanctions_embargo", "Yaptırım / ambargo"], ["border_closure", "Sınır kapanışı"], ["trade_route_disruption", "Liman / boğaz / ticaret yolu"], ["energy_supply", "Enerji / petrol arzı"], ["terror_security", "Terör / güvenlik"], ["cyber_attack", "Siber saldırı"], ["disaster_supply_chain", "Afet / tedarik zinciri"]] as const;

const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleString() : "—");

export default function ExternalSourcesPage() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const L = TEXT[locale === "en" ? "en" : "tr"];
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [weather, setWeather] = useState<WeatherItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, { enabled: boolean; interval: number; text: string; cats: string[] }>>({});

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/external-intel/status", { cache: "no-store" });
      if (cancelled) return;
      if (!res.ok) { setError(L.errLoad); return; }
      const body = (await res.json()) as { providers: ProviderStatus[]; runs: RunRow[] };
      if (cancelled) return;
      setProviders(body.providers);
      setRuns(body.runs);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const p of body.providers) {
          if (next[p.id]) continue;
          const c = p.config;
          const text = p.id === "weatherapi" ? (c.locations ?? []).map((l) => `${l.label} | ${l.query}`).join("\n") : p.id === "gdelt" ? (c.watchRegions ?? []).join(", ") : (c.countries ?? []).join(", ");
          next[p.id] = { enabled: p.enabled, interval: p.intervalMinutes, text, cats: c.categories ?? CATS.map((x) => x[0]) };
        }
        return next;
      });
      const w = await fetch("/api/external-intel/weather", { cache: "no-store" });
      if (!cancelled && w.ok) setWeather(((await w.json()) as { items: WeatherItem[] }).items);
    })().catch(() => { if (!cancelled) setError(L.errLoad); });
    return () => { cancelled = true; };
  }, [tick, L.errLoad]);

  async function refresh(provider?: string) {
    setBusy(provider ?? "all"); setError(null); setNotice(null);
    const res = await fetch("/api/external-intel/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(provider ? { provider } : {}) });
    if (res.status === 403) { setCanWrite(false); setError(L.readOnly); }
    else if (!res.ok) setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? L.errLoad);
    load();
    setBusy(null);
  }

  async function save(p: ProviderStatus) {
    const d = drafts[p.id];
    if (!d) return;
    setBusy(`save-${p.id}`); setError(null); setNotice(null);
    const config = p.id === "weatherapi"
      ? { locations: d.text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [label, query] = l.includes("|") ? l.split("|").map((x) => x.trim()) : [l, l]; return { label, query }; }) }
      : p.id === "gdelt" ? { categories: d.cats, watchRegions: d.text.split(",").map((x) => x.trim()).filter(Boolean) }
      : { countries: d.text.split(",").map((x) => x.trim()).filter(Boolean) };
    const res = await fetch("/api/external-intel/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: p.id, enabled: d.enabled, intervalMinutes: d.interval, config }) });
    if (res.status === 403) { setCanWrite(false); setError(L.readOnly); }
    else if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }; setError([b.error, ...(b.details ?? [])].filter(Boolean).join(" ")); }
    else { setNotice(L.saved); setDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; }); load(); }
    setBusy(null);
  }

  return (
    <div>
      <PageHeader eyebrow={L.eyebrow} title={L.title} accent={L.accent} desc={L.subtitle} />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-5xl space-y-6">
        {error && <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-abys-healthy/40 bg-abys-healthy-soft px-4 py-3 text-sm text-abys-healthy">{notice}</p>}
        {!canWrite && <p className="text-sm text-abys-muted">{L.readOnly}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy !== null} onClick={() => void refresh()} className="rounded-full bg-abys-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy === "all" ? L.refreshing : L.refreshAll}</button>
        </div>

        {(providers ?? []).map((p) => {
          const d = drafts[p.id];
          return (
            <section key={p.id} className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3" data-testid={`external-provider-${p.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg text-abys-navy">{p.label}</h2>
                <span className="rounded-full border border-abys-cream-border px-3 py-1 text-xs text-abys-ink">{L.state[p.state]}</span>
              </div>
              {p.missing.length > 0 && <p className="text-sm text-abys-critical">{L.missing}: {p.missing.join("; ")}</p>}
              {p.requiredEnv && <p className="text-xs text-abys-muted">{p.keyPresent ? L.keyPresent : L.keyMissing}</p>}
              <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="inline text-abys-muted">{L.lastSuccess}: </dt><dd className="inline">{fmtDate(p.lastSuccessAt)}</dd></div>
                <div><dt className="inline text-abys-muted">{L.lastData}: </dt><dd className="inline">{fmtDate(p.lastObservedAt)}</dd></div>
                <div><dt className="inline text-abys-muted">{L.counts}: </dt><dd className="inline">{p.observationCounts.candidate} / {p.observationCounts.accepted} / {p.observationCounts.rejected}</dd></div>
                <div><dt className="inline text-abys-muted">{L.quota}: </dt><dd className="inline">{p.quota.monthCalls}{p.quota.monthlyLimit ? ` / ${p.quota.monthlyLimit}` : ""}</dd></div>
                {p.quota.backoffUntil && <div><dt className="inline text-abys-muted">{L.backoff}: </dt><dd className="inline">{fmtDate(p.quota.backoffUntil)}</dd></div>}
                {p.lastRun?.errorMessage && <div className="sm:col-span-2 text-abys-critical break-words">{p.lastRun.errorCode}: {p.lastRun.errorMessage}</div>}
              </dl>
              {p.id === "worldbank" && <p className="text-xs text-abys-muted">{L.annual}</p>}
              <p className="text-xs text-abys-muted break-words">{L.license}: {p.license.licenseId} — {p.license.attributionText} <a className="text-abys-accent underline" href={p.license.licenseUrl} target="_blank" rel="noreferrer noopener">{p.license.licenseUrl}</a></p>
              <p className="text-xs text-abys-muted">{p.license.note}</p>

              {d && (
                <div className="space-y-2 border-t border-abys-cream-border pt-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.enabled} disabled={!canWrite} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, enabled: e.target.checked } }))} /> {L.enabled}</label>
                  <label className="block text-sm">{L.interval}
                    <input type="number" min={15} max={10080} value={d.interval} disabled={!canWrite} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, interval: Number(e.target.value) || p.intervalMinutes } }))} className="ml-2 w-28 rounded-lg border border-abys-cream-border bg-white px-2 py-1" />
                  </label>
                  {p.id === "gdelt" && (
                    <fieldset className="text-sm"><legend className="text-abys-muted">{L.gdeltCats}</legend>
                      <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {CATS.map(([id, label]) => (
                          <label key={id} className="flex items-center gap-2"><input type="checkbox" disabled={!canWrite} checked={d.cats.includes(id)} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, cats: e.target.checked ? [...d.cats, id] : d.cats.filter((c) => c !== id) } }))} /> {label}</label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <label className="block text-sm">{p.id === "weatherapi" ? L.weatherLocs : p.id === "gdelt" ? L.gdeltRegions : L.wbCountries}
                    <textarea value={d.text} rows={p.id === "weatherapi" ? 4 : 2} disabled={!canWrite} onChange={(e) => setDrafts((s) => ({ ...s, [p.id]: { ...d, text: e.target.value } }))} className="mt-1 block w-full rounded-lg border border-abys-cream-border bg-white px-3 py-2 text-sm" />
                  </label>
                  {p.id === "weatherapi" && d.text.trim() === "" && <p className="text-xs text-abys-muted">{L.noLoc}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={!canWrite || busy !== null} onClick={() => void save(p)} className="rounded-full bg-abys-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{L.save}</button>
                    <button type="button" disabled={!canWrite || busy !== null} onClick={() => void refresh(p.id)} className="rounded-full border border-abys-navy px-4 py-2 text-sm font-medium text-abys-navy disabled:opacity-50">{busy === p.id ? L.refreshing : L.refresh}</button>
                  </div>
                </div>
              )}
            </section>
          );
        })}

        <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-2">
          <h2 className="font-serif text-lg text-abys-navy">{L.weatherTitle}</h2>
          <p className="text-sm text-abys-ink">{L.weatherNotice}</p>
          {weather.length === 0 ? <p className="text-sm text-abys-muted">{L.noWeather}</p> : (
            <ul className="m-0 list-none space-y-2 p-0">
              {weather.slice(0, 12).map((w) => (
                <li key={w.id} className="rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2 text-sm break-words">
                  <span className="font-medium">{w.topic}</span> {w.stale && <span className="ml-1 rounded bg-abys-critical-soft px-1.5 text-xs text-abys-critical">{L.stale}</span>}
                  <p className="text-xs text-abys-muted">{w.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {runs.length > 0 && (
          <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
            <h2 className="font-serif text-lg text-abys-navy mb-2">{L.recent}</h2>
            <ul className="m-0 list-none space-y-1 p-0 text-xs text-abys-ink">
              {runs.map((r, i) => (
                <li key={i} className="break-words">{fmtDate(r.startedAt)} · {r.trigger} · {r.status} · +{r.ingested} / dup {r.duplicates} · API {r.apiCalls} / cache {r.cacheHits}{r.errorCode ? ` · ${r.errorCode}` : ""}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
