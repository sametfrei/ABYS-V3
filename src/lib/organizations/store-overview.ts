export interface StoreOrg {
  id: string;
  name: string;
  code: string | null;
  kind: "group" | "company" | "branch";
  parentId: string | null;
  country: string | null;
  currency: string;
}

export interface StoreMetrics {
  openSignals: number;
  openDecisions: number;
  openActions: number;
  overdueActions: number;
}

export interface StoreLocation extends StoreOrg {
  parentLabel: string;
  metrics: StoreMetrics;
}

export type ConsolidationMetric = Partial<StoreMetrics> & { id: string };

const EMPTY_METRICS: StoreMetrics = {
  openSignals: 0,
  openDecisions: 0,
  openActions: 0,
  overdueActions: 0,
};

/** Pick display entities from the server-scoped subtree and derive labels only from that data. */
export function selectStoreLocations(orgs: readonly StoreOrg[]): StoreOrg[] {
  const branches = orgs.filter((org) => org.kind === "branch");
  if (branches.length) return branches;
  const companies = orgs.filter((org) => org.kind === "company");
  if (!companies.length) {
    const root = orgs.find((org) => org.parentId === null && org.kind !== "group");
    return root ? [root] : [];
  }
  const companyIds = new Set(companies.map((org) => org.id));
  return companies.filter((org) => !orgs.some((child) => child.parentId === org.id && companyIds.has(child.id)));
}

function parentPath(org: StoreOrg, byId: Map<string, StoreOrg>): string {
  const segments: string[] = [];
  const seen = new Set<string>([org.id]);
  let parentId = org.parentId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    if (parent.kind !== "group") segments.unshift(parent.name);
    parentId = parent.parentId;
  }
  return segments.join(" / ");
}

export function combineStoreMetrics(
  orgs: readonly StoreOrg[],
  consolidation: readonly ConsolidationMetric[]
): StoreLocation[] {
  const metricsById = new Map(consolidation.map((row) => [row.id, row]));
  const byId = new Map(orgs.map((org) => [org.id, org]));
  return selectStoreLocations(orgs).map((org) => {
    const row = metricsById.get(org.id);
    return {
      ...org,
      parentLabel: parentPath(org, byId),
      metrics: row ? {
        openSignals: finiteMetric(row.openSignals),
        openDecisions: finiteMetric(row.openDecisions),
        openActions: finiteMetric(row.openActions),
        overdueActions: finiteMetric(row.overdueActions),
      } : { ...EMPTY_METRICS },
    };
  });
}

function finiteMetric(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export type StoreSortKey = "name" | "signals" | "overdue";

/** Case-insensitive search over only the fields the API actually provides. */
export function filterStoreLocations(
  locations: readonly StoreLocation[],
  query: string,
  locale = "tr"
): StoreLocation[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  if (!needle) return [...locations];
  return locations.filter((location) =>
    [
      location.name,
      location.code ?? "",
      location.parentLabel,
      location.country ?? "",
      location.currency,
    ].some((value) => value.toLocaleLowerCase(locale).includes(needle))
  );
}

/** Stable client-side ordering; no derived business metrics are introduced. */
export function sortStoreLocations(
  locations: readonly StoreLocation[],
  sortKey: StoreSortKey,
  locale = "tr"
): StoreLocation[] {
  const nameCompare = (a: StoreLocation, b: StoreLocation) =>
    a.name.localeCompare(b.name, locale);
  const sorted = [...locations];
  if (sortKey === "signals") {
    sorted.sort(
      (a, b) => b.metrics.openSignals - a.metrics.openSignals || nameCompare(a, b)
    );
  } else if (sortKey === "overdue") {
    sorted.sort(
      (a, b) =>
        b.metrics.overdueActions - a.metrics.overdueActions ||
        b.metrics.openSignals - a.metrics.openSignals ||
        nameCompare(a, b)
    );
  } else {
    sorted.sort(nameCompare);
  }
  return sorted;
}
