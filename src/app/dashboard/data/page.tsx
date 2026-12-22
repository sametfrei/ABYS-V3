"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { clientErrorMessage } from "@/lib/client-error-message";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { DATED_ENTITIES, fieldLabel, orderFields, SORTABLE } from "@/lib/source-record-fields";

interface SourceSummary {
  configId: string;
  name: string;
  connectorId: string;
  entities: { entity: string; count: number; lastSyncedAt: string | null }[];
}

interface SourceRecord {
  externalId: string;
  entity: string;
  fields: Record<string, unknown>;
  sourceUpdatedAt: string | null;
  syncedAt: string;
}

interface Page {
  sources?: SourceSummary[];
  records?: SourceRecord[];
  hasMore?: boolean;
  productNames?: Record<string, string>;
}

const PAGE_SIZE = 50;
const ENTITY_KEYS = new Set([
  "product", "inventory", "order_line", "order", "measurement", "customer",
  "supplier", "invoice", "payment", "cash_movement", "price_history",
]);

function fill(text: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((out, [k, v]) => out.replace(`{${k}}`, String(v)), text);
}

function entityLabel(locale: Locale, entity: string): string {
  return ENTITY_KEYS.has(entity) ? t(locale, `erpData.entity.${entity}` as ShellKey) : entity;
}

/** İpucu için ham metin. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** Ekranda okunur biçim: tarihler yerel tarih, sayılar binlik ayraçlı. */
function cellDisplay(locale: Locale, value: unknown): string {
  const tag = locale === "en" ? "en-GB" : "tr-TR";
  if (typeof value === "number" && Number.isFinite(value)) return value.toLocaleString(tag, { maximumFractionDigits: 2 });
  if (typeof value === "string" && ISO_DATE.test(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
      return midnight ? d.toLocaleDateString(tag, { timeZone: "UTC" }) : d.toLocaleString(tag);
    }
  }
  return cellText(value);
}

interface Request {
  configId: string;
  entity: string;
  query: string;
  from: string;
  to: string;
  sort: string;
  dir: "asc" | "desc";
  offset: number;
}

const START: Request = { configId: "", entity: "", query: "", from: "", to: "", sort: "", dir: "desc", offset: 0 };

function toParams(r: Request): URLSearchParams {
  const params = new URLSearchParams({ configId: r.configId, entity: r.entity });
  if (r.query) params.set("q", r.query);
  if (r.from) params.set("from", r.from);
  if (r.to) params.set("to", r.to);
  if (r.sort) {
    params.set("sort", r.sort);
    params.set("dir", r.dir);
  }
  return params;
}

/** ERP ve diğer kaynaklardan gelen kayıtların işlenmemiş, salt okunur görünümü. */
export default function SourceDataPage() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const [sources, setSources] = useState<SourceSummary[] | null>(null);
  const [request, setRequest] = useState<Request>(START);
  const { configId, entity, query, offset } = request;
  const [queryInput, setQueryInput] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState<{ records: SourceRecord[]; hasMore: boolean; productNames: Record<string, string> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const dateFmt = useCallback(
    (value: string | null) => (value ? new Date(value).toLocaleString(locale === "en" ? "en-GB" : "tr-TR") : "—"),
    [locale]
  );

  const fetchPage = useCallback(async (params: URLSearchParams): Promise<Page> => {
    const res = await fetch(`/api/source-records?${params.toString()}`, { cache: "no-store" });
    const body = (await res.json().catch(() => null)) as (Page & { error?: string }) | null;
    if (!res.ok || !body) throw new Error(body?.error ?? "");
    return body;
  }, []);

  // İlk açılış: kaynak özetleri ve en çok kaydı olan türün ilk sayfası.
  useEffect(() => {
    let cancelled = false;
    fetchPage(new URLSearchParams())
      .then(async (body) => {
        if (cancelled) return;
        const list = body.sources ?? [];
        setSources(list);
        const best = list
          .flatMap((s) => s.entities.map((e) => ({ configId: s.configId, ...e })))
          .sort((a, b) => b.count - a.count)[0];
        if (!best) return setLoading(false);
        setRequest({ ...START, configId: best.configId, entity: best.entity });
        const first = await fetchPage(new URLSearchParams({ configId: best.configId, entity: best.entity, limit: String(PAGE_SIZE) }));
        if (!cancelled) setPage({ records: first.records ?? [], hasMore: Boolean(first.hasMore), productNames: first.productNames ?? {} });
      })
      .catch((err) => !cancelled && setError(clientErrorMessage(err, t(locale, "erpData.failed"))))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // Dil değişince yeniden yüklemeye gerek yok; yalnızca ilk açılış.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage]);

  const load = useCallback(
    (next: Request) => {
      setRequest(next);
      setLoading(true);
      setError(null);
      const params = toParams(next);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(next.offset));
      fetchPage(params)
        .then((body) => {
          setPage({ records: body.records ?? [], hasMore: Boolean(body.hasMore), productNames: body.productNames ?? {} });
        })
        .catch((err) => setError(clientErrorMessage(err, t(locale, "erpData.failed"))))
        .finally(() => setLoading(false));
    },
    [fetchPage, locale]
  );

  const current = sources?.find((s) => s.configId === configId);
  const currentEntity = current?.entities.find((e) => e.entity === entity);
  const columns = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of page?.records ?? []) for (const k of Object.keys(r.fields)) counts.set(k, (counts.get(k) ?? 0) + 1);
    return orderFields(counts).slice(0, 14);
  }, [page]);

  const show = (record: SourceRecord, field: string) => {
    const raw = record.fields[field];
    const name = field === "productId" && raw !== null && raw !== undefined ? page?.productNames[String(raw)] : undefined;
    return name ? `${name} (${cellText(raw)})` : cellDisplay(locale, raw);
  };

  const downloadCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const params = toParams(request);
      params.set("format", "csv");
      const res = await fetch(`/api/source-records?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `abys-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(clientErrorMessage(err, t(locale, "erpData.failed")));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "nav.erpData").toLocaleUpperCase(locale)}
        title={t(locale, "erpData.title")}
        accent={t(locale, "erpData.titleAccent")}
        desc={t(locale, "erpData.subtitle")}
      />
      <div className="px-4 sm:px-6 lg:px-10 pb-10 space-y-4">
        {sources && sources.length === 0 && !error && (
          <p className="rounded-lg border border-abys-cream-border bg-white/60 p-4 text-sm text-abys-muted">{t(locale, "erpData.empty")}</p>
        )}

        {sources && sources.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label={t(locale, "erpData.type")}>
              {sources.flatMap((s) =>
                s.entities.map((e) => {
                  const active = s.configId === configId && e.entity === entity;
                  return (
                    <button
                      key={`${s.configId}:${e.entity}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setQueryInput("");
                        setRange({ from: "", to: "" });
                        load({ ...START, configId: s.configId, entity: e.entity });
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-left text-xs transition-colors ${
                        active ? "border-abys-navy bg-abys-navy text-white" : "border-abys-cream-border bg-white/70 text-abys-ink hover:border-abys-navy/40"
                      }`}
                    >
                      <span className="font-medium">{entityLabel(locale, e.entity)}</span>
                      <span className={active ? "text-white/80" : "text-abys-muted"}>
                        {" · "}
                        {fill(t(locale, "erpData.count"), { count: e.count.toLocaleString(locale === "en" ? "en-US" : "tr-TR") })}
                        {sources.length > 1 ? ` · ${s.name}` : ""}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (configId && entity) load({ ...request, ...range, query: queryInput.trim().slice(0, 80), offset: 0 });
              }}
            >
              <label className="text-xs text-abys-muted">
                {t(locale, "erpData.search")}
                <input
                  type="search"
                  value={queryInput}
                  maxLength={80}
                  onChange={(event) => setQueryInput(event.target.value)}
                  placeholder={t(locale, "erpData.searchPlaceholder")}
                  className="mt-1 block w-64 rounded-lg border border-abys-cream-border bg-white px-3 py-1.5 text-sm text-abys-ink"
                />
              </label>
              {DATED_ENTITIES.has(entity) &&
                (["from", "to"] as const).map((side) => (
                  <label key={side} className="text-xs text-abys-muted">
                    {t(locale, side === "from" ? "erpData.from" : "erpData.to")}
                    <input
                      type="date"
                      value={range[side]}
                      min={side === "to" ? range.from || undefined : undefined}
                      max={side === "from" ? range.to || undefined : undefined}
                      onChange={(event) => setRange((r) => ({ ...r, [side]: event.target.value }))}
                      className="mt-1 block rounded-lg border border-abys-cream-border bg-white px-3 py-1.5 text-sm text-abys-ink"
                    />
                  </label>
                ))}
              <button type="submit" disabled={loading} className="rounded-lg bg-abys-navy px-3 py-1.5 text-sm text-white disabled:opacity-50">
                {t(locale, "erpData.apply")}
              </button>
              {currentEntity && (
                <span className="ml-auto text-xs text-abys-muted">
                  {current?.name} · {fill(t(locale, "erpData.lastSync"), { date: dateFmt(currentEntity.lastSyncedAt) })}
                </span>
              )}
            </form>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-abys-critical">{error}</p>}
        {loading && <p className="text-sm text-abys-muted">{t(locale, "erpData.loading")}</p>}

        {page && !loading && page.records.length === 0 && (query || request.from || request.to) && <p className="text-sm text-abys-muted">{t(locale, "erpData.noMatch")}</p>}

        {page && page.records.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-lg border border-abys-cream-border bg-white/70">
              <table className="min-w-full text-xs">
                <thead className="bg-abys-cream/60 text-abys-muted">
                  <tr>
                    <th className="px-2 py-2 text-left font-medium">{t(locale, "erpData.id")}</th>
                    {columns.map((c) => (
                      <th key={c} scope="col" className="px-2 py-2 text-left font-medium" title={c} aria-sort={request.sort === c ? (request.dir === "asc" ? "ascending" : "descending") : undefined}>
                        {SORTABLE.has(c) ? (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => load({ ...request, sort: c, dir: request.sort === c && request.dir === "desc" ? "asc" : "desc", offset: 0 })}
                            className="whitespace-nowrap font-medium hover:text-abys-navy"
                          >
                            {fieldLabel(locale, c)} <span aria-hidden>{request.sort === c ? (request.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                          </button>
                        ) : (
                          fieldLabel(locale, c)
                        )}
                      </th>
                    ))}
                    <th className="px-2 py-2 text-left font-medium">{t(locale, "erpData.updated")}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.records.map((r) => (
                    <tr key={r.externalId} className="border-t border-abys-ink/5">
                      <td className="px-2 py-1.5 font-mono text-[11px] text-abys-navy">{r.externalId}</td>
                      {columns.map((c) => (
                        <td
                          key={c}
                          className={`max-w-[18rem] truncate px-2 py-1.5 ${typeof r.fields[c] === "number" ? "text-right tabular-nums" : ""}`}
                          title={cellText(r.fields[c])}
                        >
                          {show(r, c)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-2 py-1.5 text-abys-muted">{dateFmt(r.sourceUpdatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                disabled={loading || offset === 0}
                onClick={() => load({ ...request, offset: Math.max(0, offset - PAGE_SIZE) })}
                className="rounded-lg border border-abys-cream-border px-3 py-1.5 disabled:opacity-40"
              >
                {t(locale, "erpData.prev")}
              </button>
              <button
                type="button"
                disabled={loading || !page.hasMore}
                onClick={() => load({ ...request, offset: offset + PAGE_SIZE })}
                className="rounded-lg border border-abys-cream-border px-3 py-1.5 disabled:opacity-40"
              >
                {t(locale, "erpData.next")}
              </button>
              <span className="text-abys-muted">{fill(t(locale, "erpData.page"), { from: offset + 1, to: offset + page.records.length })}</span>
              <button type="button" disabled={exporting} onClick={() => void downloadCsv()} className="ml-auto text-abys-navy underline disabled:opacity-50">
                {t(locale, exporting ? "erpData.exporting" : "erpData.csv")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
