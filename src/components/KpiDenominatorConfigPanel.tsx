"use client";

import { useCallback, useEffect, useState } from "react";
import { t, type Locale, type ShellKey } from "@/lib/i18n";

/**
 * Kesit paydalı KPI'lar için kurum tanımlı payda yapılandırması. Yalnızca
 * kurumun onaylı paketinde böyle bir KPI varsa görünür. Hiçbir seçim önceden
 * doldurulmaz: dönem sonu kesiti mi dönem ortalaması mı, birim ve gerekçe
 * kurum tarafından girilir. Onay `approve_kpi_definition` yetkisi ister ve
 * denetim kaydına yazılır; KPI tanımı değişirse yapılandırma bayatlar.
 */

interface Item {
  contractKey: string;
  label: string;
  labelEn: string;
  flowFields: string[];
  stockField: string;
  stockUnit: string;
  meaning: string;
  meaningEn: string;
  allowedDenominatorModes: ("period_end_snapshot" | "period_average")[];
  currency: boolean;
  definitionId: string | null;
  definitionHash: string | null;
  granularity: "day" | "month";
  issue: string | null;
  config: {
    denominatorMode: string;
    averaging: string;
    weightField: string | null;
    snapshotMaxAgeDays: number | null;
    scopeField: string | null;
    stockUnit: string;
    granularity: string;
    rationale: string;
  } | null;
  approvedBy: string | null;
  approvedAt: string | null;
}

interface Draft {
  mode: "" | "period_end_snapshot" | "period_average";
  averaging: "" | "arithmetic" | "weighted";
  weightField: string;
  maxAge: string;
  scopeField: string;
  unit: string;
  rationale: string;
}

const EMPTY: Draft = { mode: "", averaging: "", weightField: "", maxAge: "", scopeField: "", unit: "", rationale: "" };

/** Tolerans tam gün olmalı; boş/kesirli/aralık dışı değer gönderilmez (sunucu da reddeder). */
function parseMaxAge(raw: string, granularity: "day" | "month"): number | null {
  if (!/^\d{1,2}$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return value >= 1 && value <= (granularity === "day" ? 1 : 31) ? value : null;
}

function issueText(locale: Locale, issue: string): string {
  const key = `kpiDenominator.issue.${issue}` as ShellKey;
  const text = t(locale, key);
  return text === key ? issue : text;
}

function format(text: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((acc, [name, value]) => acc.replace(`{${name}}`, value), text);
}

export function KpiDenominatorConfigPanel({ locale }: { locale: Locale }) {
  const [items, setItems] = useState<Item[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [version, setVersion] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/kpi-aggregates/denominator-config", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((body: { items?: Item[] }) => setItems(body.items ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, [version]);

  if (items.length === 0) return null;

  const draftOf = (key: string) => drafts[key] ?? EMPTY;
  const update = (key: string, patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [key]: { ...draftOf(key), ...patch } }));

  function missingFields(draft: Draft, granularity: Item["granularity"]): boolean {
    if (!draft.mode || !draft.unit.trim() || !draft.rationale.trim()) return true;
    if (draft.mode === "period_end_snapshot" && parseMaxAge(draft.maxAge, granularity) === null) return true;
    if (draft.mode === "period_average" && !draft.averaging) return true;
    if (draft.averaging === "weighted" && draft.mode === "period_average" && !draft.weightField.trim()) return true;
    return false;
  }

  async function approve(item: Item) {
    const draft = draftOf(item.contractKey);
    if (missingFields(draft, item.granularity)) {
      setErrors((all) => ({ ...all, [item.contractKey]: t(locale, "kpiDenominator.formIncomplete") }));
      return;
    }
    const weighted = draft.mode === "period_average" && draft.averaging === "weighted";
    const res = await fetch("/api/kpi-aggregates/denominator-config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "approve",
        config: {
          schemaVersion: 1,
          contractKey: item.contractKey,
          definitionId: item.definitionId,
          definitionHash: item.definitionHash,
          denominatorMode: draft.mode,
          averaging: draft.mode === "period_average" ? draft.averaging : "none",
          weightField: weighted ? draft.weightField.trim() : null,
          snapshotMaxAgeDays: draft.mode === "period_end_snapshot" ? parseMaxAge(draft.maxAge, item.granularity) : null,
          scopeField: draft.scopeField.trim() || null,
          stockUnit: draft.unit.trim(),
          granularity: item.granularity,
          rationale: draft.rationale.trim(),
        },
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setErrors((all) => ({ ...all, [item.contractKey]: body.error ?? String(res.status) }));
      return;
    }
    setErrors((all) => ({ ...all, [item.contractKey]: "" }));
    setDrafts((all) => ({ ...all, [item.contractKey]: EMPTY }));
    await load();
  }

  async function revoke(item: Item) {
    const res = await fetch("/api/kpi-aggregates/denominator-config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "revoke", contractKey: item.contractKey }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setErrors((all) => ({ ...all, [item.contractKey]: body.error ?? String(res.status) }));
      return;
    }
    await load();
  }

  const input = "rounded-md border border-abys-cream-border bg-white/70 px-2 py-1 text-sm";
  return (
    <section data-testid="kpi-denominator-config" className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
      <h2 className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpiDenominator.heading")}</h2>
      <p className="text-sm text-abys-muted">{t(locale, "kpiDenominator.help")}</p>
      <p className="text-xs text-abys-muted" data-testid="denominator-average-note">{t(locale, "kpiDenominator.averageNote")}</p>
      {items.map((item) => {
        const draft = draftOf(item.contractKey);
        const label = locale === "en" ? item.labelEn : item.label;
        const meaning = locale === "en" ? item.meaningEn : item.meaning;
        return (
          <div key={item.contractKey} data-contract={item.contractKey} className="space-y-2 border-t border-abys-cream-border pt-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{label}</strong>
              <span data-testid="denominator-status" className={`rounded-full border px-2 py-0.5 text-xs ${item.issue ? "border-abys-warning/30 text-abys-warning" : "border-abys-navy/20 text-abys-navy"}`}>
                {item.issue ? issueText(locale, item.issue) : t(locale, "kpiDenominator.active")}
              </span>
            </div>
            <p className="text-xs text-abys-muted">
              {format(t(locale, "kpiDenominator.fields"), {
                flow: item.flowFields.join(", "),
                stock: item.stockField,
                meaning,
                unit: item.stockUnit,
              })}
            </p>
            {item.currency && <p className="text-xs text-abys-muted">{t(locale, "kpiDenominator.currencyNote")}</p>}
            {item.config && !item.issue && (
              <p className="text-xs text-abys-muted" data-testid="denominator-active-config">
                {t(locale, `kpiDenominator.mode.${item.config.denominatorMode}` as ShellKey)}
                {item.config.averaging !== "none" ? ` · ${t(locale, `kpiDenominator.averaging.${item.config.averaging}` as ShellKey)}` : ""}
                {item.config.weightField ? ` · ${item.config.weightField}` : ""}
                {item.config.snapshotMaxAgeDays !== null ? ` · ${t(locale, "kpiDenominator.maxAge")}: ${item.config.snapshotMaxAgeDays} ${t(locale, "kpiDenominator.days")}` : ""}
                {item.config.scopeField ? ` · ${t(locale, "kpiDenominator.scope")}: ${item.config.scopeField}` : ""}
                {` · ${item.config.stockUnit} · ${t(locale, "kpiDenominator.granularity")}: ${t(locale, `kpiDenominator.granularity.${item.config.granularity}` as ShellKey)}`}
                <br />
                {`${t(locale, "kpiDenominator.rationale")}: ${item.config.rationale}`}
                <br />
                {`${t(locale, "kpiDenominator.approvedAt")}: ${item.approvedBy ?? "—"}${item.approvedAt ? ` · ${new Date(item.approvedAt).toLocaleString(locale === "en" ? "en-GB" : "tr-TR", { timeZone: "Europe/Istanbul" })}` : ""}`}
              </p>
            )}
            {!item.definitionHash ? (
              <p className="text-xs text-abys-warning">{issueText(locale, "definition_missing")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <select aria-label={t(locale, "kpiDenominator.modeLabel")} className={input} value={draft.mode} onChange={(e) => update(item.contractKey, { mode: e.target.value as Draft["mode"], averaging: "", maxAge: "", weightField: "" })}>
                  <option value="">{t(locale, "kpiDenominator.modeLabel")}</option>
                  {item.allowedDenominatorModes.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(locale, `kpiDenominator.mode.${mode}` as ShellKey)}
                    </option>
                  ))}
                </select>
                {draft.mode === "period_end_snapshot" && (
                  <input
                    type="number"
                    min={1}
                    max={item.granularity === "day" ? 1 : 31}
                    step={1}
                    inputMode="numeric"
                    aria-label={t(locale, "kpiDenominator.maxAgeLabel")}
                    placeholder={t(locale, "kpiDenominator.maxAgeLabel")}
                    className={input}
                    value={draft.maxAge}
                    onChange={(e) => update(item.contractKey, { maxAge: e.target.value })}
                  />
                )}
                {draft.mode === "period_average" && (
                  <select aria-label={t(locale, "kpiDenominator.averagingLabel")} className={input} value={draft.averaging} onChange={(e) => update(item.contractKey, { averaging: e.target.value as Draft["averaging"] })}>
                    <option value="">{t(locale, "kpiDenominator.averagingLabel")}</option>
                    <option value="arithmetic">{t(locale, "kpiDenominator.averaging.arithmetic")}</option>
                    <option value="weighted">{t(locale, "kpiDenominator.averaging.weighted")}</option>
                  </select>
                )}
                {draft.mode === "period_average" && draft.averaging === "weighted" && (
                  <input aria-label={t(locale, "kpiDenominator.weightLabel")} placeholder={t(locale, "kpiDenominator.weightLabel")} className={input} value={draft.weightField} onChange={(e) => update(item.contractKey, { weightField: e.target.value })} />
                )}
                <input aria-label={t(locale, "kpiDenominator.scopeLabel")} placeholder={t(locale, "kpiDenominator.scopeLabel")} className={input} value={draft.scopeField} onChange={(e) => update(item.contractKey, { scopeField: e.target.value })} />
                <input aria-label={t(locale, "kpiDenominator.unitLabel")} placeholder={t(locale, "kpiDenominator.unitLabel")} className={input} value={draft.unit} onChange={(e) => update(item.contractKey, { unit: e.target.value })} />
                <input aria-label={t(locale, "kpiDenominator.rationaleLabel")} placeholder={t(locale, "kpiDenominator.rationaleLabel")} className={`${input} sm:col-span-2`} value={draft.rationale} onChange={(e) => update(item.contractKey, { rationale: e.target.value })} />
                <div className="flex gap-2 sm:col-span-2">
                  <button onClick={() => void approve(item)} className="rounded-full border px-3 py-1 text-xs">
                    {t(locale, "kpiDenominator.approve")}
                  </button>
                  {item.config && (
                    <button onClick={() => void revoke(item)} className="rounded-full border px-3 py-1 text-xs">
                      {t(locale, "kpiDenominator.revoke")}
                    </button>
                  )}
                </div>
              </div>
            )}
            {errors[item.contractKey] && (
              <p role="alert" className="text-xs text-abys-critical">
                {errors[item.contractKey]}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
