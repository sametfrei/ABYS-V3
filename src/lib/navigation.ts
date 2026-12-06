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
