"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { SEVERITY_META, type Severity } from "@/lib/signals";
import { useSession } from "@/lib/use-session";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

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

function auditTypeLabel(locale: Locale, type: string): string {
  const key = `memory.auditType.${type}` as ShellKey;
  const label = t(locale, key);
  return label === key ? type : label;
}

type Tab = "decisions" | "audit" | "documents";

/** Sunucu karar vakası (GET /api/decision-cases → cases[]). */
interface ServerCase {
  id: string;
  status: "open" | "decided";
  createdAt: string;
  decisionId?: string;
  case: {
    title: string;
    categoryLabel: string;
    severity: Severity;
    confidence: number;
  };
}

/** Sunucu denetim olayı (GET /api/audit → events[]). */
interface ServerAuditEvent {
  id: string;
  actor: string;
  type: string;
  summary: string;
  detail: string | null;
  created_at: string;
}

type Load<T> =
  | { state: "loading" }
  | { state: "error" }
  | { state: "forbidden" }
  | { state: "ready"; data: T };

// memory.* i18n anahtarları koordinatör tarafından eklenene kadar yerel metinler.
const TXT = {
  decided: { tr: "Karara bağlanan", en: "Decided" },
  open: { tr: "Karar bekleyen", en: "Awaiting decision" },
  statusOpen: { tr: "Karar bekliyor", en: "Awaiting decision" },
  statusDecided: { tr: "Karara bağlandı", en: "Decided" },
  loading: { tr: "Yükleniyor…", en: "Loading…" },
  decisionsError: {
    tr: "Karar kayıtları sunucudan alınamadı.",
    en: "Decision records could not be loaded from the server.",
  },
  auditError: {
    tr: "Denetim günlüğü sunucudan alınamadı.",
    en: "The audit log could not be loaded from the server.",
  },
  auditForbidden: {
    tr: "Denetim günlüğünü görüntüleme izniniz yok.",
    en: "You do not have permission to view the audit log.",
  },
  outcomeHint: {
    tr: "Sonuç kaydı ve ayrıntılar için Karar Merkezi'ni açın.",
    en: "Open the Decision Center to record outcomes and see details.",
  },
  openDecisions: { tr: "Karar Merkezi", en: "Decision Center" },
} as const;

function tx(locale: Locale, key: keyof typeof TXT): string {
  return TXT[key][locale];
}

function useServerData<T>(url: string, pick: (body: unknown) => T): Load<T> {
  const [result, setResult] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    let cancelled = false;
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 403) {
          setResult({ state: "forbidden" });
          return;
        }
        if (!res.ok) {
          setResult({ state: "error" });
          return;
        }
        setResult({ state: "ready", data: pick(await res.json()) });
      })
      .catch(() => {
        if (!cancelled) setResult({ state: "error" });
      });
    return () => {
      cancelled = true;
    };
    // pick sabit modül düzeyi işlevdir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return result;
}

const pickCases = (body: unknown): ServerCase[] =>
  (body as { cases?: ServerCase[] }).cases ?? [];
const pickEvents = (body: unknown): ServerAuditEvent[] =>
  (body as { events?: ServerAuditEvent[] }).events ?? [];

export default function MemoryPage() {
  const locale = useLocale();
  const session = useSession();
  const [tab, setTab] = useState<Tab>("decisions");
  const casesLoad = useServerData("/api/decision-cases", pickCases);
  const auditLoad = useServerData("/api/audit?limit=100", pickEvents);

  if (session === undefined || session === null) return null;

  const records = casesLoad.state === "ready" ? casesLoad.data : [];
  const audit = auditLoad.state === "ready" ? auditLoad.data : [];
  const countOf = (load: Load<unknown[]>) =>
    load.state === "ready" ? load.data.length : "…";

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "memory.eyebrow")}
        title={t(locale, "memory.title")}
        accent={t(locale, "memory.titleAccent")}
        desc={t(locale, "memory.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-4xl space-y-6">
        {/* İstatistikler: yalnızca sunucu kayıtlarının sayımı */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard
            label={t(locale, "memory.statTotal")}
            value={casesLoad.state === "ready" ? String(records.length) : "…"}
          />
          <StatCard
            label={tx(locale, "decided")}
            value={
              casesLoad.state === "ready"
                ? String(records.filter((r) => r.status === "decided").length)
                : "…"
            }
          />
          <StatCard
            label={tx(locale, "open")}
            value={
              casesLoad.state === "ready"
                ? String(records.filter((r) => r.status === "open").length)
                : "…"
            }
          />
        </div>

        {/* Sekmeler */}
        <div className="flex gap-2">
          <TabButton active={tab === "decisions"} onClick={() => setTab("decisions")}>
            {formatMessage(locale, "memory.tabDecisions", { count: countOf(casesLoad as Load<unknown[]>) })}
          </TabButton>
          <TabButton active={tab === "audit"} onClick={() => setTab("audit")}>
            {formatMessage(locale, "memory.tabAudit", { count: countOf(auditLoad as Load<unknown[]>) })}
          </TabButton>
          <TabButton active={tab === "documents"} onClick={() => setTab("documents")}>
            {t(locale, "memory.tabDocuments")}
          </TabButton>
        </div>

        {tab === "documents" && <DocumentsTab />}

        {tab === "decisions" && (
          <div className="space-y-3">
            {casesLoad.state === "loading" && (
              <p className="text-sm text-abys-muted">{tx(locale, "loading")}</p>
            )}
            {(casesLoad.state === "error" || casesLoad.state === "forbidden") && (
              <p role="alert" className="text-sm text-abys-critical">
                {tx(locale, "decisionsError")}
              </p>
            )}
            {casesLoad.state === "ready" && records.length === 0 && (
              <p className="text-sm text-abys-muted">{t(locale, "memory.emptyDecisions")}</p>
            )}
            {records.map((r) => (
              <CaseRow key={r.id} r={r} />
            ))}
            {casesLoad.state === "ready" && records.length > 0 && (
              <p className="text-xs text-abys-muted">
                {tx(locale, "outcomeHint")}{" "}
                <Link href="/dashboard/decisions" className="text-abys-accent hover:underline">
                  {tx(locale, "openDecisions")}
                </Link>
              </p>
            )}
          </div>
        )}

        {tab === "audit" && (
          <div className="space-y-1.5">
            {auditLoad.state === "loading" && (
              <p className="text-sm text-abys-muted">{tx(locale, "loading")}</p>
            )}
            {auditLoad.state === "forbidden" && (
              <p className="text-sm text-abys-muted">{tx(locale, "auditForbidden")}</p>
            )}
            {auditLoad.state === "error" && (
              <p role="alert" className="text-sm text-abys-critical">
                {tx(locale, "auditError")}
              </p>
            )}
            {auditLoad.state === "ready" && audit.length === 0 && (
              <p className="text-sm text-abys-muted">{t(locale, "memory.emptyAudit")}</p>
            )}
            {audit.map((e) => (
              <div key={e.id} className="flex items-start gap-3 text-sm bg-abys-cream/60 rounded-lg px-4 py-2.5">
                <span className="text-xs text-abys-muted shrink-0 w-32 mt-0.5">
                  {new Date(e.created_at).toLocaleString(locale, {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <div className="min-w-0">
                  <p className="text-abys-ink">
                    <span className="font-medium">{auditTypeLabel(locale, e.type)}</span> · {e.summary}
                  </p>
                  {e.detail && <p className="text-xs text-abys-muted mt-0.5">{e.detail}</p>}
                  <p className="text-xs text-abys-muted mt-0.5">
                    {formatMessage(locale, "memory.actor", { actor: e.actor })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CaseRow({ r }: { r: ServerCase }) {
  const locale = useLocale();
  const meta = SEVERITY_META[r.case.severity] ?? SEVERITY_META.info;
  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream px-5 py-4">
      <div className="flex items-start gap-3">
        <span
          className="text-[10px] font-semibold tracking-wide rounded-full px-2 py-1 mt-0.5 shrink-0"
          style={{ color: meta.color, background: meta.soft }}
        >
          {meta.label}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-abys-ink">{r.case.title}</p>
          <p className="text-xs text-abys-muted mt-1">
            {r.case.categoryLabel} · {new Date(r.createdAt).toLocaleDateString(locale)} ·{" "}
            {formatMessage(locale, "memory.row.confidence", { value: r.case.confidence })} ·{" "}
            {r.status === "decided" ? tx(locale, "statusDecided") : tx(locale, "statusOpen")}
          </p>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3.5">
      <p className="font-serif text-2xl text-abys-navy">{value}</p>
      <p className="text-xs text-abys-muted mt-0.5">{label}</p>
    </div>
  );
}

interface DocRow {
  id: string;
  title: string;
  source_type: string;
  byte_size: number;
  uploaded_by: string;
  chunk_count: number;
  created_at: string;
}

const DOC_TYPES = ["policy", "procedure", "report", "incident", "txt", "md", "csv"];

/**
 * Kurumsal hafıza belge sekmesi (Faz 5): belge içe alma ve listeleme.
 * Yükleme ingest_data izni ister (yoksa sunucu 403 döner ve burada gösterilir).
 * Rol kısıtı verilirse belge yalnızca o rollere görünür/erişilebilir olur.
 */
function DocumentsTab() {
  const locale = useLocale();
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [title, setTitle] = useState("");
  const [sourceType, setSourceType] = useState("policy");
  const [text, setText] = useState("");
  const [restrictRole, setRestrictRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [fileTitle, setFileTitle] = useState("");
  const [filePick, setFilePick] = useState<File | null>(null);
  const [fileRestrictRole, setFileRestrictRole] = useState("");
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileOkMsg, setFileOkMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/documents")
      .then(async (r) => {
        if (cancelled) return;
        if (r.status === 401) {
          setError(t(readLocale(), "memory.docs.sessionRequired"));
          setDocs([]);
          return;
        }
        const j = await r.json();
        if (!r.ok) {
          setError(j.error ?? t(readLocale(), "memory.docs.docsFailed"));
          setDocs([]);
          return;
        }
        setError(null);
        setDocs(j.documents);
      })
      .catch(() => {
        if (!cancelled) {
          setError(t(readLocale(), "memory.docs.docsFailed"));
          setDocs([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ""));
    reader.readAsText(file);
  }

  function onFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setFilePick(file);
    if (file && !fileTitle) setFileTitle(file.name.replace(/\.[^.]+$/, ""));
  }

  async function uploadFile() {
    if (!filePick) return;
    setFileBusy(true);
    setFileError(null);
    setFileOkMsg(null);
    try {
      const formData = new FormData();
      formData.set("file", filePick);
      if (fileTitle.trim()) formData.set("title", fileTitle.trim());
      if (fileRestrictRole) formData.set("allowedRoles", JSON.stringify([fileRestrictRole]));
      const r = await fetch("/api/documents/upload", { method: "POST", body: formData });
      const j = await r.json();
      if (!r.ok) {
        setFileError(j.error ?? t(readLocale(), "memory.docs.uploadFailed"));
        return;
      }
      setFileOkMsg(
        formatMessage(readLocale(), "memory.docs.added", { chunks: j.chunkCount })
      );
      setFileTitle("");
      setFilePick(null);
      setFileRestrictRole("");
      setReloadKey((k) => k + 1);
    } catch {
      setFileError(t(readLocale(), "memory.docs.uploadFailed"));
    } finally {
      setFileBusy(false);
    }
  }

  async function upload() {
    if (!title.trim() || !text.trim()) return;
    setBusy(true);
    setError(null);
    setOkMsg(null);
    try {
      const r = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          sourceType,
          text,
          allowedRoles: restrictRole ? [restrictRole] : undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) {
        setError(j.error ?? t(readLocale(), "memory.docs.addFailed"));
        return;
      }
      setOkMsg(formatMessage(readLocale(), "memory.docs.added", { chunks: j.chunkCount }));
      setTitle("");
      setText("");
      setRestrictRole("");
      setReloadKey((k) => k + 1);
    } catch {
      // Ağ kesintisi veya JSON olmayan yanıt: ham tarayıcı metni yerine yerel mesaj.
      setError(t(readLocale(), "memory.docs.addFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
        <p className="text-xs tracking-widest text-abys-muted font-semibold">
          {t(locale, "memory.docs.heading")}
        </p>
        <p className="text-xs text-abys-muted">
          {t(locale, "memory.docs.intro")}
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t(locale, "memory.docs.titlePlaceholder")}
            className="flex-1 min-w-[200px] text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          />
          <select
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value)}
            title={t(locale, "memory.docs.typeTitle")}
            className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            {DOC_TYPES.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
          <select
            value={restrictRole}
            onChange={(e) => setRestrictRole(e.target.value)}
            title={t(locale, "memory.docs.roleHint")}
            className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            <option value="">{t(locale, "memory.docs.roleAny")}</option>
            <option value="ceo">{t(locale, "memory.docs.roleCeo")}</option>
            <option value="sys_admin">{t(locale, "memory.docs.roleSysAdmin")}</option>
            <option value="auditor">{t(locale, "memory.docs.roleAuditor")}</option>
          </select>
        </div>

        <input type="file" accept=".txt,.md,.csv" onChange={onFile} className="text-sm block" />

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          placeholder={t(locale, "memory.docs.textPlaceholder")}
          className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
        />

        {error && <p className="text-sm text-abys-critical">{error}</p>}
        {okMsg && <p className="text-sm text-abys-healthy">{okMsg}</p>}

        <button
          onClick={upload}
          disabled={busy || !title.trim() || !text.trim()}
          className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40"
        >
          {busy ? t(locale, "memory.docs.adding") : t(locale, "memory.docs.add")}
        </button>
      </div>

      <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
        <p className="text-xs tracking-widest text-abys-muted font-semibold">
          {t(locale, "memory.docs.fileHeading")}
        </p>
        <p className="text-xs text-abys-muted">
          {t(locale, "memory.docs.fileIntro")}
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            value={fileTitle}
            onChange={(e) => setFileTitle(e.target.value)}
            placeholder={t(locale, "memory.docs.fileTitlePlaceholder")}
            className="flex-1 min-w-[200px] text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          />
          <select
            value={fileRestrictRole}
            onChange={(e) => setFileRestrictRole(e.target.value)}
            title={t(locale, "memory.docs.roleHint")}
            className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          >
            <option value="">{t(locale, "memory.docs.roleAny")}</option>
            <option value="ceo">{t(locale, "memory.docs.roleCeo")}</option>
            <option value="sys_admin">{t(locale, "memory.docs.roleSysAdmin")}</option>
            <option value="auditor">{t(locale, "memory.docs.roleAuditor")}</option>
          </select>
        </div>

        <input type="file" accept=".pdf,.docx,.txt,.csv" onChange={onFilePick} className="text-sm block" />

        {fileError && <p className="text-sm text-abys-critical">{fileError}</p>}
        {fileOkMsg && <p className="text-sm text-abys-healthy">{fileOkMsg}</p>}

        <button
          onClick={uploadFile}
          disabled={fileBusy || !filePick}
          className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40"
        >
          {fileBusy ? t(locale, "memory.docs.uploading") : t(locale, "memory.docs.addFile")}
        </button>
      </div>

      <div>
        <p className="text-xs tracking-widest text-abys-muted font-semibold mb-3">
          {docs
            ? formatMessage(locale, "memory.docs.listHeadingCount", { count: docs.length })
            : t(locale, "memory.docs.listHeading")}
        </p>
        {docs === null && (
          <p className="text-sm text-abys-muted">{t(locale, "memory.docs.loading")}</p>
        )}
        {docs?.length === 0 && (
          <p className="text-sm text-abys-muted">{t(locale, "memory.docs.empty")}</p>
        )}
        <div className="space-y-2">
          {docs?.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-lg bg-abys-cream/60 px-4 py-2.5">
              <span className="text-[10px] font-mono rounded px-1.5 py-0.5 bg-abys-ink/5 text-abys-muted shrink-0">
                {d.source_type}
              </span>
              <span className="text-sm text-abys-ink flex-1">{d.title}</span>
              <span className="text-xs text-abys-muted shrink-0">
                {formatMessage(locale, "memory.docs.chunkInfo", {
                  chunks: d.chunk_count,
                  kb: Math.max(1, Math.round(d.byte_size / 1024)),
                  by: d.uploaded_by,
                })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-sm rounded-full px-4 py-2 border transition-colors ${
        active ? "bg-abys-navy text-white border-abys-navy" : "border-abys-ink/15 text-abys-ink hover:bg-abys-cream"
      }`}
    >
      {children}
    </button>
  );
}
