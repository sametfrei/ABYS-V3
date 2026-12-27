"use client";

import { useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { SafetyAlert, SafetyNote } from "@/components/AiSafety";
import { detectSafetyHazards } from "@/lib/safety-hazards";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import { localizeServerText } from "@/lib/server-text-i18n";

/**
 * Ask ABYS (Faz 5): yönetici asistanı arayüzü.
 * Cevaplar yalnızca kurumun kayıtlarından ve erişim izinli belgelerden gelir;
 * her ifade etiketli (kayıt / çıkarım / öneri) ve kaynaklıdır. Kanıt yoksa
 * sistem bunu açıkça söyler — tahmin üretmez.
 */

type Label = "fact" | "inference" | "recommendation";

interface AskResponse {
  answer: string;
  evidenceAvailable: boolean;
  /** `derived`: sunucunun deterministik hesabı; kaynak kaydından ayrı gösterilir. */
  statements: { label: Label; text: string; source: string; derived?: boolean }[];
  sources: { kind: string; ref: string; title: string }[];
  note?: string;
  synthesis?: "llm" | "records";
  synthesisProvider?: string;
  answerSources?: string[];
}

const LABEL_META: Record<Label, { key: ShellKey; color: string }> = {
  fact: { key: "ask.label.fact", color: "var(--abys-healthy)" },
  inference: { key: "ask.label.inference", color: "var(--abys-warning)" },
  recommendation: { key: "ask.label.recommendation", color: "var(--abys-accent)" },
};

/**
 * Örnek sorular Türkçe metniyle gönderilir; sunucu niyeti Türkçe anahtar
 * sözcüklerle çözer. Görünen etiket yerelleştirilir, gönderilen istem değişmez.
 */
const ORNEK_SORULAR = ["topProducts", "lastMonth", "losing", "runningOut", "risk", "openRisks", "overdue", "pending", "kpi", "cash", "dataQuality", "decision"] as const;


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

export default function AskPage() {
  const locale = useLocale();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hazards = detectSafetyHazards(question);

  async function ask(q?: string) {
    const activeLocale = readLocale();
    const soru = (q ?? question).trim();
    if (!soru) return;
    setQuestion(soru);
    setBusy(true);
    setError(null);
    setRes(null);
    try {
      const r = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: soru }),
      });
      if (r.status === 401) {
        setError(t(activeLocale, "ask.sessionRequired"));
        return;
      }
      const j = await r.json();
      if (!r.ok) {
        setError(j.error ?? t(activeLocale, "ask.failed"));
        return;
      }
      setRes(j);
    } catch {
      setError(t(activeLocale, "ask.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        desc={t(locale, "ask.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-3xl">
        <div className="flex gap-2 mb-3">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ask()}
            placeholder={t(locale, "ask.placeholder")}
            className="flex-1 rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-abys-accent"
          />
          <button
            onClick={() => ask()}
            disabled={busy || !question.trim()}
            className="rounded-xl bg-abys-navy text-white text-sm px-5 hover:opacity-90 disabled:opacity-40"
          >
            {busy ? t(locale, "ask.busy") : t(locale, "ask.submit")}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {ORNEK_SORULAR.map((s) => (
            <button
              key={s}
              // Sunucu niyet çözümü Türkçe anahtar sözcüklerle çalışır; istem Türkçe gider.
              onClick={() => ask(t("tr", `ask.example.${s}` as ShellKey))}
              className="text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-muted hover:bg-white/60 hover:text-abys-ink"
            >
              {t(locale, `ask.example.${s}` as ShellKey)}
            </button>
          ))}
        </div>

        {hazards.length > 0 && (
          <div className="mb-4">
            <SafetyAlert hazards={hazards} locale={locale} />
          </div>
        )}

        {error && <p className="text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3">{error}</p>}

        {res && (
          <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
            {res.synthesis === "llm" && (
              <p className="text-[10px] font-semibold text-abys-muted mb-2">
                {formatMessage(locale, "ask.synthesisBy", { provider: res.synthesisProvider || "LLM" })}
              </p>
            )}
            {/* Kayıt tabanlı metinler Türkçe üretilir; EN arayüzde deterministik
                kalıp çevirisi uygulanır, kalıba uymayan metin olduğu gibi kalır. */}
            {res.evidenceAvailable && res.note && (
              <p className="text-[10px] text-abys-muted mb-2">{localizeServerText(res.note, locale)}</p>
            )}
            <p className="text-abys-navy font-medium mb-1" data-testid="ask-answer">
              {res.synthesis === "llm" ? res.answer : localizeServerText(res.answer, locale)}
            </p>
            {res.answerSources && res.answerSources.length > 0 && (
              <p className="text-[11px] text-abys-muted mb-2">
                {t(locale, "ask.answerEvidence")}{" "}
                {res.answerSources.join(" · ")}
              </p>
            )}
            {!res.evidenceAvailable && res.note && (
              <p className="text-xs text-abys-muted mb-2">{localizeServerText(res.note, locale)}</p>
            )}

            {res.statements.length > 0 && (
              <ul className="space-y-2.5 mt-4">
                {res.statements.map((s, i) => {
                  const meta = s.derived
                    ? { key: "ask.label.derived" as ShellKey, color: "var(--abys-navy)" }
                    : (LABEL_META[s.label] ?? LABEL_META.fact);
                  return (
                    <li key={i} className="text-sm">
                      <span
                        className="text-[10px] font-semibold rounded px-1.5 py-0.5 mr-2 align-middle"
                        style={{ color: meta.color, backgroundColor: `color-mix(in srgb, ${meta.color} 12%, transparent)` }}
                      >
                        {t(locale, meta.key)}
                      </span>
                      <span className="text-abys-ink">{localizeServerText(s.text, locale)}</span>
                      <span className="block text-[11px] text-abys-muted mt-0.5 ml-1">
                        {formatMessage(locale, "ask.statementSource", { source: s.source })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {res.synthesis === "llm" && (
              <div className="mt-4">
                <SafetyNote locale={locale} />
              </div>
            )}

            {res.sources.length > 0 && (
              <div className="mt-4 pt-3 border-t border-abys-cream-border">
                <p className="text-[11px] text-abys-muted font-semibold mb-1">
                  {formatMessage(locale, "ask.sourcesHeading", { count: res.sources.length })}
                </p>
                <ul className="text-xs text-abys-muted space-y-0.5">
                  {res.sources.map((s, i) => (
                    <li key={i}>
                      <span className="font-mono text-[10px] mr-1">{s.kind}</span> {localizeServerText(s.title, locale)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
