"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeSwitch";
import { SessionExpiryGuard } from "@/components/SessionExpiryGuard";
import { clearSessionCache } from "@/lib/use-session";
import { getRole } from "@/lib/roles";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionInfo } from "@/lib/auth/core";
import { arrangeNav, DASHBOARD_NAV, resolveActiveNavHref } from "@/lib/navigation";
import {
  DEFAULT_LOCALE,
  LOCALES,
  persistLocale,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
} from "@/lib/i18n";

const ICONS: Record<string, (props: { className?: string }) => React.ReactElement> = {
  "/dashboard": DashboardIcon,
  "/dashboard/profit": ProfitIcon,
  "/dashboard/priorities": ListIcon,
  "/dashboard/sector-intel": AnalysisIcon,
  "/dashboard/operations": SettingsIcon,
  "/dashboard/organization": AdvisorsIcon,
  "/dashboard/decision-ledger": DecisionsIcon,
  "/dashboard/forecast": ScenarioIcon,
  "/dashboard/process": AnalysisIcon,
  "/dashboard/options": ScenarioIcon,
  "/dashboard/kpi": AnalysisIcon,
  "/dashboard/data-quality": AlertsIcon,
  "/dashboard/ask": AskIcon,
  "/dashboard/data": DataIcon,
  "/dashboard/decisions": DecisionsIcon,
  "/dashboard/actions": ActionsIcon,
  "/dashboard/scenarios": ScenarioIcon,
  "/dashboard/memory": MemoryIcon,
  "/dashboard/analysis": AnalysisIcon,
  "/dashboard/reports": ReportsIcon,
  "/dashboard/risk": AlertsIcon,
  "/dashboard/alerts": AlertsIcon,
  "/dashboard/integrations": IntegrationsIcon,
  "/dashboard/connectors": IntegrationsIcon,
  "/dashboard/external-sources": IntegrationsIcon,
  "/dashboard/discovery": AnalysisIcon,
  "/dashboard/advisors": AdvisorsIcon,
  "/dashboard/audit": ReportsIcon,
  "/dashboard/settings": SettingsIcon,
};

const NAV = DASHBOARD_NAV.map((item) => ({
  ...item,
  icon: ICONS[item.href] ?? DashboardIcon,
}));

export function DashboardShell({
  session,
  children,
}: {
  session: SessionInfo;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const changeLocale = (next: Locale) => {
    persistLocale(next);
  };

  const role = getRole(session.role);
  // Denetim günlüğü yalnızca view_audit izinli oturumlarda gösterilir;
  // gerçek yetki sunucuda uygulanır.
  const visibleNav = NAV.filter((item) => {
    if (item.href === "/dashboard/audit") {
      return hasPermission(session.role, "view_audit");
    }
    if (item.href === "/dashboard/data-quality" || item.href === "/dashboard/connectors") {
      return hasPermission(session.role, "ingest_data");
    }
    if (item.href === "/dashboard/kpi") {
      return hasPermission(session.role, "edit_kpi");
    }
    if (
      item.href === "/dashboard/profit" ||
      item.href === "/dashboard/priorities" ||
      item.href === "/dashboard/sector-intel" ||
      item.href === "/dashboard/risk" ||
      item.href === "/dashboard/decision-ledger" ||
      item.href === "/dashboard/forecast" ||
      item.href === "/dashboard/process" ||
      item.href === "/dashboard/discovery" ||
      item.href === "/dashboard/external-sources" ||
      item.href === "/dashboard/data"
    ) {
      return hasPermission(session.role, "view_decisions");
    }
    if (item.href === "/dashboard/options") {
      return hasPermission(session.role, "run_analysis");
    }
    return true;
  });

  const activeHref = resolveActiveNavHref(pathname, visibleNav.map((item) => item.href));
  const { quick, groups } = arrangeNav(visibleNav);
  // Grup, içinde açık sayfa varsa kendiliğinden açılır; kullanıcı tıklarsa onun seçimi geçerlidir.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (id: string, hrefs: { href: string }[]) => toggled[id] ?? hrefs.some((item) => item.href === activeHref);
  const renderLink = (item: (typeof visibleNav)[number], nested = false) => {
    const active = item.href === activeHref;
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-lg ${nested ? "py-1.5 pl-9 pr-3 text-[13px]" : "px-3 py-2 text-sm"} transition-colors ${
          active ? "bg-abys-cream text-abys-navy font-medium" : "text-abys-muted hover:bg-abys-ink/5 hover:text-abys-ink"
        }`}
      >
        {!nested && <Icon className="w-4 h-4" />}
        {t(locale, item.labelKey)}
      </Link>
    );
  };

  return (
    <div className="min-h-screen">
      <SessionExpiryGuard />
      <header className="no-print sticky top-0 z-40 flex items-center gap-2 border-b border-abys-ink/10 bg-abys-cream/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <LogoMark className="w-7 h-7" />
        <span className="font-serif text-lg leading-none text-abys-navy">ABYS</span>
        <select
          aria-label={t(locale, "shell.navigation")}
          value={activeHref}
          onChange={(event) => router.push(event.target.value)}
          className="ml-auto max-w-[62%] rounded-lg border border-abys-cream-border bg-white/80 px-2 py-1.5 text-xs text-abys-navy"
        >
          <optgroup label={t(locale, "nav.quick")}>
            {quick.map((item) => (
              <option key={item.href} value={item.href}>
                {t(locale, item.labelKey)}
              </option>
            ))}
          </optgroup>
          {groups.map((group) => (
            <optgroup key={group.id} label={t(locale, group.labelKey)}>
              {group.items.map((item) => (
                <option key={item.href} value={item.href}>
                  {t(locale, item.labelKey)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </header>

      <div className="flex">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-abys-ink/10 px-4 py-5 lg:flex">
        <div className="flex items-center gap-2 px-3 mb-6">
          <LogoMark className="w-8 h-8" />
          <span className="font-serif text-lg leading-none text-abys-navy">ABYS</span>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto" aria-label={t(locale, "shell.navigation")}>
          {quick.map((item) => renderLink(item))}
          <div className="my-3 border-t border-abys-ink/10" />
          {groups.map((group) => {
            const open = isOpen(group.id, group.items);
            const containsActive = group.items.some((item) => item.href === activeHref);
            return (
              <div key={group.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`nav-group-${group.id}`}
                  onClick={() => setToggled((prev) => ({ ...prev, [group.id]: !open }))}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors hover:bg-abys-ink/5 ${
                    containsActive ? "text-abys-navy" : "text-abys-muted"
                  }`}
                >
                  {t(locale, group.labelKey)}
                  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`}>
                    <path fillRule="evenodd" d="M7.2 14.8a.75.75 0 0 1 0-1.06L10.94 10 7.2 6.26a.75.75 0 1 1 1.06-1.06l4.27 4.27a.75.75 0 0 1 0 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0Z" clipRule="evenodd" />
                  </svg>
                </button>
                {open && (
                  <div id={`nav-group-${group.id}`} className="mt-0.5 space-y-0.5">
                    {group.items.map((item) => renderLink(item, true))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-abys-ink/10 space-y-1">
          <Link
            href="/dashboard/settings"
            className="flex flex-col rounded-lg px-3 py-2 hover:bg-abys-ink/5 transition-colors"
          >
            <span className="text-sm font-medium text-abys-navy">
              {session.displayName}
            </span>
            <span className="truncate text-xs text-abys-muted">{session.orgName}{role ? ` · ${role.label}` : ""}</span>
          </Link>
          <div className="flex items-center justify-between px-3">
          <button
            onClick={async () => {
              // Önce istemci cache'ini geçersiz kıl: yavaş bir logout isteği
              // sırasında eski kullanıcı bilgisi yeni bileşenlere sızmasın.
              clearSessionCache();
              await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
              router.replace("/login");
              router.refresh();
            }}
            className="py-1.5 text-xs text-abys-muted hover:text-abys-ink"
          >
            {t(locale, "shell.logout")}
          </button>
          <div className="flex items-center gap-1">
          <ThemeToggle locale={locale} />
          <div className="flex items-center gap-1" role="group" aria-label={t(locale, "shell.language")}>
            {LOCALES.map((value) => (
              <button
                key={value}
                onClick={() => changeLocale(value)}
                aria-pressed={locale === value}
                className={`text-[10px] font-semibold rounded px-1.5 py-0.5 ${
                  locale === value
                    ? "bg-abys-navy text-white"
                    : "text-abys-muted hover:bg-abys-ink/5 hover:text-abys-ink"
                }`}
              >
                {value.toUpperCase()}
              </button>
            ))}
          </div>
          </div>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}

function DashboardIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <rect x="3" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="11" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="3" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="11" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function ProfitIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M3 14l4.5-4.5 3 3L17 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.5 6H17v4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function ListIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M7.5 5.5H17M7.5 10H17M7.5 14.5H17" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M3.5 5.5h.01M3.5 10h.01M3.5 14.5h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
function DataIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <ellipse cx="10" cy="5.2" rx="6" ry="2.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4 5.2v9.6c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V5.2M4 10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function DecisionsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M10 3v5m0 0-3.5 8.5M10 8l3.5 8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="8" r="1.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function ScenarioIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M4 16V9m4 7V5m4 11v-5m4 5V7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function AskIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M7.5 7.5a2.5 2.5 0 1 1 3.2 2.4c-.6.2-1 .8-1 1.4v.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="9.7" cy="14.5" r="0.9" fill="currentColor" />
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function ActionsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M4 10.5 8 14l8-8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 5.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function MemoryIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 6.5V10l2.5 1.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function AnalysisIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <circle cx="8.5" cy="8.5" r="5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M16 16l-3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function ReportsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M5 3h7l3 3v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M7 10h6M7 13h6M7 7h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
function AlertsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M10 3a5 5 0 0 0-5 5v3l-1.5 3h13L15 11V8a5 5 0 0 0-5-5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8.2 16.5a1.8 1.8 0 0 0 3.6 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function IntegrationsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <rect x="2.5" y="8" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="12.5" y="8" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <path d="M7.5 10h5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function AdvisorsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <circle cx="7.5" cy="6.5" r="2.7" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.8 16.2c.6-2.9 2.4-4.4 4.7-4.4s4.1 1.5 4.7 4.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M13.5 5.5a2.4 2.4 0 0 1 0 4.6M15.3 16c-.4-2.1-1.3-3.5-2.7-4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function SettingsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className}>
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M10 3v1.4M10 15.6V17M17 10h-1.4M4.4 10H3M14.9 5.1l-1 1M6.1 13.9l-1 1M14.9 14.9l-1-1M6.1 6.1l-1-1"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
