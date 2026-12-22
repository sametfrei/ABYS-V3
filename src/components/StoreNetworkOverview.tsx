"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import {
  combineStoreMetrics,
  filterStoreLocations,
  sortStoreLocations,
  type ConsolidationMetric,
  type StoreLocation,
  type StoreOrg,
  type StoreSortKey,
} from "@/lib/organizations/store-overview";

type LoadState = "loading" | "ready" | "error" | "forbidden" | "session" | "migration";

const METRICS = [
  { key: "storeOverview.signals", field: "openSignals", tone: "risk" },
  { key: "storeOverview.decisions", field: "openDecisions", tone: "neutral" },
  { key: "storeOverview.actions", field: "openActions", tone: "accent" },
  { key: "storeOverview.overdue", field: "overdueActions", tone: "critical" },
] as const;

const SORT_OPTIONS: { value: StoreSortKey; key: ShellKey }[] = [
  { value: "name", key: "storeOverview.sortName" },
  { value: "signals", key: "storeOverview.sortSignals" },
  { value: "overdue", key: "storeOverview.sortOverdue" },
];

function message(locale: Locale, key: ShellKey): string {
  return t(locale, key);
}

function numberFormat(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US").format(value);
}

function StoreMark({ selected = false }: { selected?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={selected ? "h-5 w-5 text-abys-accent" : "h-5 w-5 text-abys-muted"}>
      <path
        d="M4 10.5 5.5 5h13L20 10.5M5 10.5V19h14v-8.5M9 19v-5h6v5M3.5 10.5h17"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MetricValue({
  label,
  value,
  tone,
  locale,
  compact = false,
}: {
  label: string;
  value: number;
  tone: string;
  locale: Locale;
  compact?: boolean;
}) {
  const tones: Record<string, string> = {
    risk: value > 0 ? "text-abys-warning" : "text-abys-healthy",
    neutral: "text-abys-navy",
    accent: "text-abys-accent",
    critical: value > 0 ? "text-abys-critical" : "text-abys-healthy",
  };

  return (
    <div className={compact ? "min-w-0" : "rounded-xl border border-abys-cream-border bg-white/80 px-3 py-2.5"}>
      <dt className="truncate text-[11px] leading-4 text-abys-muted">{label}</dt>
      <dd className={["mt-0.5 font-semibold tabular-nums", compact ? "text-lg" : "text-2xl", tones[tone] ?? tones.neutral].join(" ")}>
        {numberFormat(value, locale)}
      </dd>
    </div>
  );
}

function StoreCard({
  location,
  selected,
  locale,
  detailId,
  onSelect,
}: {
  location: StoreLocation;
  selected: boolean;
  locale: Locale;
  detailId: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-controls={detailId}
      onClick={onSelect}
      className={[
        "group w-full rounded-xl border p-3.5 text-left transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-abys-accent",
        selected
          ? "border-abys-accent bg-abys-accent-soft/50 shadow-sm ring-1 ring-abys-accent/25"
          : "border-abys-cream-border bg-white hover:-translate-y-0.5 hover:border-abys-accent/40 hover:shadow-sm",
      ].join(" ")}
    >
      <span className="flex items-start gap-3">
        <span className={selected ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white" : "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-abys-cream"}>
          <StoreMark selected={selected} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-abys-navy">{location.name}</span>
          <span className="mt-0.5 block truncate text-xs text-abys-muted">
            {location.code || message(locale, "storeOverview.noCode")}
          </span>
        </span>
        <span className={selected ? "mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-abys-accent" : "mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-abys-cream-border group-hover:bg-abys-accent/50"} />
      </span>

      <span className="mt-3 block truncate text-xs text-abys-muted">
        {[location.parentLabel || message(locale, "storeOverview.noParent"), location.country, location.currency]
          .filter(Boolean)
          .join(" · ")}
      </span>

      <span className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-abys-cream-border/80 pt-3">
        {METRICS.map((metric) => (
          <span key={metric.field} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate text-[10px] text-abys-muted">{message(locale, metric.key)}</span>
            <span className={[
              "shrink-0 text-xs font-semibold tabular-nums",
              metric.tone === "critical" && location.metrics[metric.field] > 0
                ? "text-abys-critical"
                : metric.tone === "risk" && location.metrics[metric.field] > 0
                  ? "text-abys-warning"
                  : "text-abys-ink",
            ].join(" ")}>
              {numberFormat(location.metrics[metric.field], locale)}
            </span>
          </span>
        ))}
      </span>
    </button>
  );
}

function StoreDetail({
  location,
  locale,
  detailId,
}: {
  location: StoreLocation | null;
  locale: Locale;
  detailId: string;
}) {
  if (!location) {
    return (
      <div className="flex min-h-56 items-center justify-center rounded-xl border border-dashed border-abys-cream-border bg-abys-cream/40 p-6 text-center text-sm text-abys-muted">
        {message(locale, "storeOverview.selectHint")}
      </div>
    );
  }

  return (
    <aside id={detailId} className="h-full rounded-xl border border-abys-cream-border bg-abys-cream/65 p-4 sm:p-5" aria-labelledby={`${detailId}-heading`} aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-abys-accent/15 bg-white">
            <StoreMark selected />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold text-abys-accent">
              {message(locale, "storeOverview.selected")}
            </p>
            <h3 id={`${detailId}-heading`} className="mt-0.5 truncate font-serif text-lg leading-tight text-abys-navy">
              {location.name}
            </h3>
          </div>
        </div>
        <span className="rounded-full bg-abys-accent-soft px-2.5 py-1 text-[10px] font-semibold text-abys-accent">
          {message(locale, "storeOverview.store")}
        </span>
      </div>

      <dl className="mt-5 space-y-3 border-t border-abys-cream-border pt-4">
        <div className="flex items-start justify-between gap-4">
          <dt className="text-xs text-abys-muted">{message(locale, "storeOverview.code")}</dt>
          <dd className="text-right text-xs font-medium text-abys-ink">{location.code || "—"}</dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="text-xs text-abys-muted">{message(locale, "storeOverview.parent")}</dt>
          <dd className="max-w-[62%] text-right text-xs font-medium text-abys-ink">{location.parentLabel || message(locale, "storeOverview.noParent")}</dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="text-xs text-abys-muted">{message(locale, "storeOverview.country")}</dt>
          <dd className="text-right text-xs font-medium text-abys-ink">{location.country || "—"}</dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="text-xs text-abys-muted">{message(locale, "storeOverview.currency")}</dt>
          <dd className="text-right text-xs font-medium text-abys-ink">{location.currency || "—"}</dd>
        </div>
      </dl>

      <div className="mt-5">
        <p className="mb-2 text-[10px] font-semibold text-abys-muted">
          {message(locale, "storeOverview.recordedWorkload")}
        </p>
        <dl className="grid grid-cols-2 gap-2">
          {METRICS.map((metric) => (
            <MetricValue
              key={metric.field}
              label={message(locale, metric.key)}
              value={location.metrics[metric.field]}
              tone={metric.tone}
              locale={locale}
            />
          ))}
        </dl>
      </div>
    </aside>
  );
}

/** hideWhenSingle: tek mağazalı işletmede karşılaştıracak bir ağ yoktur. */
export function StoreNetworkOverview({ hideWhenSingle = false }: { hideWhenSingle?: boolean }) {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const detailId = useId();
  const searchId = useId();
  const sortId = useId();
  const [locations, setLocations] = useState<StoreLocation[]>([]);
  const [rootOrg, setRootOrg] = useState<StoreOrg | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<StoreSortKey>("name");
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async (signal: AbortSignal) => {
    setState("loading");
    try {
      const [orgResponse, consolidationResponse] = await Promise.all([
        fetch("/api/organizations", { cache: "no-store", signal }),
        fetch("/api/organizations/consolidation", { cache: "no-store", signal }),
      ]);
      const failureStatus = [orgResponse.status, consolidationResponse.status].find((status) => status >= 400);
      if (failureStatus !== undefined) {
        if (failureStatus === 503) { setState("migration"); return; }
        if (failureStatus === 403) { setState("forbidden"); return; }
        if (failureStatus === 401) { setState("session"); return; }
        setState("error"); return;
      }
      const orgData = await orgResponse.json() as {
        rootOrgId?: string;
        organizations?: StoreOrg[];
      };
      const consolidationData = await consolidationResponse.json() as { organizations?: ConsolidationMetric[] };
      if (signal.aborted) return;
      const organizations = Array.isArray(orgData.organizations) ? orgData.organizations : [];
      const nextLocations = combineStoreMetrics(
        organizations,
        Array.isArray(consolidationData.organizations) ? consolidationData.organizations : [],
      );
      setRootOrg(
        organizations.find((org) => org.id === orgData.rootOrgId) ??
          organizations.find((org) => org.kind === "group") ??
          null
      );
      setLocations(nextLocations);
      setSelectedId((current) => nextLocations.some((location) => location.id === current) ? current : nextLocations[0]?.id ?? null);
      setState("ready");
    } catch {
      if (!signal.aborted) setState("error");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    return () => controller.abort();
  }, [load, attempt]);

  const selected = useMemo(
    () => locations.find((location) => location.id === selectedId) ?? null,
    [locations, selectedId]
  );
  const totals = useMemo(
    () => locations.reduce((sum, location) => ({
      openSignals: sum.openSignals + location.metrics.openSignals,
      openDecisions: sum.openDecisions + location.metrics.openDecisions,
      openActions: sum.openActions + location.metrics.openActions,
      overdueActions: sum.overdueActions + location.metrics.overdueActions,
    }), { openSignals: 0, openDecisions: 0, openActions: 0, overdueActions: 0 }),
    [locations]
  );
  const visibleLocations = useMemo(
    () =>
      sortStoreLocations(
        filterStoreLocations(locations, query, locale),
        sortKey,
        locale
      ),
    [locations, query, sortKey, locale]
  );

  const summary = [
    { key: "storeOverview.count", value: locations.length, tone: "neutral", field: "store" },
    { key: "storeOverview.signals", value: totals.openSignals, tone: "risk", field: "risk" },
    { key: "storeOverview.decisions", value: totals.openDecisions, tone: "neutral", field: "decision" },
    { key: "storeOverview.actions", value: totals.openActions, tone: "accent", field: "action" },
    { key: "storeOverview.overdue", value: totals.overdueActions, tone: "critical", field: "overdue" },
  ] as const;

  if (hideWhenSingle && (state === "loading" || (state === "ready" && locations.length <= 1))) return null;
  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-abys-cream-border bg-abys-cream/45 shadow-sm" aria-labelledby="store-network-heading">
      <header className="flex flex-col gap-3 border-b border-abys-cream-border bg-white/60 px-4 py-5 sm:px-6 sm:py-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-1 text-[10px] font-semibold text-abys-accent">
            {message(locale, "storeOverview.eyebrow")}
          </p>
          <h2 id="store-network-heading" className="font-serif text-2xl text-abys-navy sm:text-[28px]">
            {message(locale, "storeOverview.heading")}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-abys-muted">
            {message(locale, "storeOverview.description")}
          </p>
          {rootOrg && (
            <p className="mt-2 text-xs text-abys-muted">
              <span className="font-semibold text-abys-ink/70">
                {message(locale, "storeOverview.parent")}:
              </span>{" "}
              <span className="font-medium text-abys-navy">{rootOrg.name}</span>
            </p>
          )}
        </div>
        {state === "ready" && locations.length > 0 && (
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-abys-cream-border bg-abys-cream px-3 py-1.5 text-xs font-medium text-abys-ink">
            <span className="h-2 w-2 rounded-full bg-abys-healthy" />
            {numberFormat(locations.length, locale)} {message(locale, "storeOverview.locationsListed")}
          </span>
        )}
      </header>

      {state === "loading" ? (
        <div className="space-y-4 p-4 sm:p-6" role="status" aria-live="polite">
          <p className="text-sm text-abys-muted">{message(locale, "storeOverview.loading")}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-xl border border-abys-cream-border bg-white/70" />)}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => <div key={index} className="h-36 animate-pulse rounded-xl border border-abys-cream-border bg-white/70" />)}
          </div>
        </div>
      ) : state === "migration" || state === "forbidden" || state === "session" || state === "error" ? (
        <div className="p-4 sm:p-6">
          <div role="alert" className={[
            "rounded-xl border px-4 py-4 text-sm",
            state === "migration"
              ? "border-abys-warning/30 bg-abys-warning-soft text-abys-ink"
              : "border-abys-critical/30 bg-abys-critical-soft text-abys-critical",
          ].join(" ")}>
            <p className="font-medium">
              {message(locale, state === "migration" ? "storeOverview.migration" : state === "forbidden" ? "storeOverview.forbidden" : state === "session" ? "storeOverview.sessionRequired" : "storeOverview.error")}
            </p>
            {state === "error" && (
              <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-2 rounded-md font-semibold text-abys-accent underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-abys-accent">
                {message(locale, "storeOverview.retry")}
              </button>
            )}
          </div>
        </div>
      ) : locations.length === 0 ? (
        <div className="p-4 sm:p-6">
          <p className="rounded-xl border border-dashed border-abys-cream-border bg-white/60 px-4 py-8 text-center text-sm text-abys-muted">
            {message(locale, "storeOverview.empty")}
          </p>
        </div>
      ) : (
        <div className="space-y-5 p-4 sm:p-6">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {summary.map((item) => (
              <MetricValue
                key={item.field}
                label={message(locale, item.key)}
                value={item.value}
                tone={item.tone}
                locale={locale}
              />
            ))}
          </dl>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
            <section aria-labelledby="store-locations-heading" className="min-w-0">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 id="store-locations-heading" className="text-sm font-semibold text-abys-navy">
                    {message(locale, "storeOverview.locationsTitle")}
                  </h3>
                  <p className="mt-0.5 text-xs text-abys-muted">{message(locale, "storeOverview.selectHint")}</p>
                </div>
                <span className="text-[11px] tabular-nums text-abys-muted">
                  {numberFormat(visibleLocations.length, locale)} /{" "}
                  {numberFormat(locations.length, locale)}{" "}
                  {message(locale, "storeOverview.locationsListed")}
                </span>
              </div>

              <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                <label htmlFor={searchId} className="sr-only">
                  {message(locale, "storeOverview.search")}
                </label>
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={message(locale, "storeOverview.search")}
                  className="w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-xs text-abys-ink placeholder:text-abys-muted/70 focus:border-abys-accent focus:outline-none focus:ring-2 focus:ring-abys-accent/20 sm:max-w-xs"
                />
                <label htmlFor={sortId} className="sr-only">
                  {message(locale, "storeOverview.sort")}
                </label>
                <select
                  id={sortId}
                  value={sortKey}
                  onChange={(event) => setSortKey(event.target.value as StoreSortKey)}
                  className="rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-xs text-abys-ink focus:border-abys-accent focus:outline-none focus:ring-2 focus:ring-abys-accent/20"
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {message(locale, option.key)}
                    </option>
                  ))}
                </select>
              </div>

              {visibleLocations.length === 0 ? (
                <p className="rounded-xl border border-dashed border-abys-cream-border bg-white/60 px-4 py-8 text-center text-sm text-abys-muted">
                  {message(locale, "storeOverview.noMatches")}
                </p>
              ) : (
                <ul className="grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2 2xl:grid-cols-3">
                  {visibleLocations.map((location) => (
                    <li key={location.id} className="min-w-0">
                      <StoreCard
                        location={location}
                        selected={selectedId === location.id}
                        locale={locale}
                        detailId={detailId}
                        onSelect={() => setSelectedId(location.id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <StoreDetail location={selected} locale={locale} detailId={detailId} />
          </div>

          <section aria-labelledby="store-table-heading" className="overflow-hidden rounded-xl border border-abys-cream-border bg-white/80">
            <div className="flex flex-col gap-1 border-b border-abys-cream-border px-4 py-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 id="store-table-heading" className="text-sm font-semibold text-abys-navy">
                  {message(locale, "storeOverview.tableTitle")}
                </h3>
                <p className="mt-0.5 text-xs text-abys-muted">{message(locale, "storeOverview.tableDescription")}</p>
              </div>
              <span className="text-xs tabular-nums text-abys-muted">
                {numberFormat(visibleLocations.length, locale)} /{" "}
                {numberFormat(locations.length, locale)}{" "}
                {message(locale, "storeOverview.locationsListed")}
              </span>
            </div>

            <div className="overflow-x-auto" role="region" tabIndex={0} aria-label={message(locale, "storeOverview.tableTitle")}>
              <table className="min-w-[820px] w-full border-collapse text-left text-xs">
                <thead className="bg-abys-cream/80 text-[10px] text-abys-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">{message(locale, "storeOverview.nameCode")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{message(locale, "storeOverview.parent")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{message(locale, "storeOverview.country")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{message(locale, "storeOverview.currency")}</th>
                    {METRICS.map((metric) => (
                      <th scope="col" key={metric.field} className="px-4 py-3 text-right font-semibold">
                        {message(locale, metric.key)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleLocations.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-sm text-abys-muted">
                        {message(locale, "storeOverview.noMatches")}
                      </td>
                    </tr>
                  ) : (
                    visibleLocations.map((location) => {
                      const active = selectedId === location.id;
                      return (
                        <tr
                          key={location.id}
                          onClick={() => setSelectedId(location.id)}
                          aria-current={active ? "true" : undefined}
                          className={[
                            "cursor-pointer border-t transition-colors",
                            active
                              ? "border-abys-accent/20 bg-abys-accent-soft/50"
                              : "border-abys-cream-border/80 hover:bg-abys-cream/45",
                          ].join(" ")}
                        >
                          <th scope="row" className="px-4 py-3 font-medium text-abys-navy">
                            <button
                              type="button"
                              aria-pressed={active}
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedId(location.id);
                              }}
                              className="rounded text-left font-semibold text-abys-navy hover:text-abys-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-abys-accent"
                            >
                              {location.name}
                              {location.code && (
                                <span className="ml-1 font-normal text-abys-muted">
                                  · {location.code}
                                </span>
                              )}
                            </button>
                          </th>
                          <td className="max-w-48 truncate px-4 py-3 text-abys-muted">{location.parentLabel || "—"}</td>
                          <td className="px-4 py-3 text-abys-muted">{location.country || "—"}</td>
                          <td className="px-4 py-3 text-abys-muted">{location.currency || "—"}</td>
                          {METRICS.map((metric) => (
                            <td key={metric.field} className={[
                              "px-4 py-3 text-right font-semibold tabular-nums",
                              metric.tone === "critical" && location.metrics[metric.field] > 0
                                ? "text-abys-critical"
                                : metric.tone === "risk" && location.metrics[metric.field] > 0
                                  ? "text-abys-warning"
                                  : "text-abys-ink",
                            ].join(" ")}>
                              {numberFormat(location.metrics[metric.field], locale)}
                            </td>
                          ))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
