import type { ShellKey } from "./i18n";

/**
 * Kenar çubuğu gezinmesi — etiket anahtarları i18n sözlüğünde tutulur ki
 * çeviri kapsamı testle doğrulanabilsin (bkz. tests/i18n.test.ts).
 */
export interface NavItemDefinition {
  href: string;
  labelKey: ShellKey;
}

export const DASHBOARD_NAV: NavItemDefinition[] = [
  { href: "/dashboard", labelKey: "nav.dashboard" },
  { href: "/dashboard/profit", labelKey: "nav.profit" },
  { href: "/dashboard/priorities", labelKey: "nav.priorities" },
  { href: "/dashboard/sector-intel", labelKey: "nav.sectorIntel" },
  { href: "/dashboard/operations", labelKey: "nav.operations" },
  { href: "/dashboard/organization", labelKey: "nav.organization" },
  { href: "/dashboard/decision-ledger", labelKey: "nav.decisionLedger" },
  { href: "/dashboard/forecast", labelKey: "nav.forecast" },
  { href: "/dashboard/process", labelKey: "nav.process" },
  { href: "/dashboard/options", labelKey: "nav.options" },
  { href: "/dashboard/kpi", labelKey: "nav.kpi" },
  { href: "/dashboard/data-quality", labelKey: "nav.dataQuality" },
  { href: "/dashboard/ask", labelKey: "nav.ask" },
  { href: "/dashboard/data", labelKey: "nav.erpData" },
  { href: "/dashboard/decisions", labelKey: "nav.decisions" },
  { href: "/dashboard/actions", labelKey: "nav.actions" },
  { href: "/dashboard/scenarios", labelKey: "nav.scenarios" },
  { href: "/dashboard/memory", labelKey: "nav.memory" },
  { href: "/dashboard/analysis", labelKey: "nav.analysis" },
  { href: "/dashboard/reports", labelKey: "nav.reports" },
  { href: "/dashboard/risk", labelKey: "risk.nav" },
  { href: "/dashboard/alerts", labelKey: "nav.alerts" },
  { href: "/dashboard/integrations", labelKey: "nav.integrations" },
  { href: "/dashboard/connectors", labelKey: "nav.connectors" },
  { href: "/dashboard/external-sources", labelKey: "nav.externalSources" },
  { href: "/dashboard/discovery", labelKey: "nav.discovery" },
  { href: "/dashboard/advisors", labelKey: "nav.advisors" },
  { href: "/dashboard/audit", labelKey: "nav.audit" },
  { href: "/dashboard/settings", labelKey: "nav.settings" },
];

/**
 * Kenar çubuğu düzeni: en sık kullanılanlar ve başlangıç ekranı her zaman
 * görünür; geri kalanlar açılır gruplarda. Her DASHBOARD_NAV öğesi tam olarak
 * bir yerde bulunur (tests/navigation-groups.test.ts).
 */
export const QUICK_NAV_HREFS = [
  "/dashboard",
  "/dashboard/profit",
  "/dashboard/priorities",
  "/dashboard/ask",
  "/dashboard/data",
  "/dashboard/forecast",
  "/dashboard/alerts",
];

export interface NavGroupDefinition {
  id: string;
  labelKey: ShellKey;
  hrefs: string[];
}

export const NAV_GROUPS: NavGroupDefinition[] = [
  {
    id: "decide",
    labelKey: "nav.group.decide",
    hrefs: [
      "/dashboard/decisions",
      "/dashboard/actions",
      "/dashboard/options",
      "/dashboard/scenarios",
      "/dashboard/decision-ledger",
      "/dashboard/analysis",
      "/dashboard/risk",
      "/dashboard/process",
    ],
  },
  {
    id: "monitor",
    labelKey: "nav.group.monitor",
    hrefs: ["/dashboard/reports", "/dashboard/kpi", "/dashboard/sector-intel", "/dashboard/memory"],
  },
  {
    id: "data",
    labelKey: "nav.group.data",
    hrefs: [
      "/dashboard/connectors",
      "/dashboard/integrations",
      "/dashboard/data-quality",
      "/dashboard/external-sources",
      "/dashboard/discovery",
    ],
  },
  {
    id: "admin",
    labelKey: "nav.group.admin",
    hrefs: ["/dashboard/organization", "/dashboard/operations", "/dashboard/advisors", "/dashboard/audit", "/dashboard/settings"],
  },
];

/** Görünür öğeleri hızlı erişim + boş olmayan gruplar olarak düzenler. */
export function arrangeNav<T extends { href: string }>(visible: T[]): { quick: T[]; groups: (NavGroupDefinition & { items: T[] })[] } {
  const byHref = new Map(visible.map((item) => [item.href, item]));
  const pick = (hrefs: string[]) => hrefs.map((href) => byHref.get(href)).filter((item): item is T => Boolean(item));
  return {
    quick: pick(QUICK_NAV_HREFS),
    groups: NAV_GROUPS.map((group) => ({ ...group, items: pick(group.hrefs) })).filter((group) => group.items.length > 0),
  };
}

/**
 * Yönlendirme takma adları: eski bağlantı yeni sayfaya yönlenir
 * (/dashboard/integrations → /dashboard/connectors). Hedef sayfa gezinmede
 * görünmüyorsa (rol izni) aktif öğe, kullanıcının tıkladığı eski öğedir.
 */
const NAV_ALIASES: Record<string, string> = {
  "/dashboard/connectors": "/dashboard/integrations",
};

/** Geçerli yol için aktif gezinme öğesi; eşleşme yoksa Yönetim Merkezi. */
export function resolveActiveNavHref(pathname: string, visibleHrefs: string[]): string {
  const match = (href: string) => (href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(`${href}/`));
  const direct = visibleHrefs.find(match);
  if (direct) return direct;
  for (const [target, alias] of Object.entries(NAV_ALIASES)) {
    if (match(target) && visibleHrefs.includes(alias)) return alias;
  }
  return "/dashboard";
}
