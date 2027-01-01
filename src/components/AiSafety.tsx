import { t, type Locale, type ShellKey } from "@/lib/i18n";
import type { SafetyHazard } from "@/lib/safety-hazards";
import { safetyBodyKey } from "@/lib/safety-steps";

/** Metinde tanınan can güvenliği tehlikesi: modelin cevabından bağımsız, kapatılamaz. */
export function SafetyAlert({ hazards, locale }: { hazards: readonly SafetyHazard[] | undefined; locale: Locale }) {
  if (!hazards || hazards.length === 0) return null;
  return (
    <div
      role="alert"
      data-testid="safety-alert"
      className="rounded-lg border border-abys-critical bg-abys-critical-soft px-4 py-3 text-sm"
    >
      <p className="font-semibold text-abys-critical">{t(locale, "aiSafety.alertTitle")}</p>
      <p className="mt-1 text-abys-ink">{t(locale, safetyBodyKey(hazards))}</p>
      <ul className="mt-1 list-disc pl-5 text-abys-ink">
        {hazards.map((hazard) => (
          <li key={hazard}>{t(locale, `aiSafety.hint.${hazard}` as ShellKey)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Acil olmayan kusur: normal kartın üstünde duran sabit uyarı. */
export function SafetyDefectNote({ locale }: { locale: Locale }) {
  return (
    <p
      role="note"
      data-testid="safety-defect-note"
      className="rounded-lg border border-abys-critical bg-abys-critical-soft px-4 py-3 text-sm font-semibold text-abys-critical"
    >
      {t(locale, "aiSafety.defect")}
    </p>
  );
}

/** Her yapay zekâ önerisinin yanında sabit duran not. Tehlike tanınmasa da görünür. */
export function SafetyNote({ numbers, locale }: { numbers?: readonly string[]; locale: Locale }) {
  return (
    <div data-testid="ai-safety-note" className="rounded-lg border border-abys-cream-border bg-white/60 px-4 py-3 text-xs text-abys-ink space-y-1">
      <p>{t(locale, "aiSafety.note")}</p>
      <p>{t(locale, "aiSafety.checkNumbers")}</p>
      {numbers && numbers.length > 0 && (
        <p data-testid="ai-numbers-to-check" className="font-semibold text-abys-warning break-words">
          {t(locale, "aiSafety.missingNumbers", { numbers: numbers.join(" · ") })}
        </p>
      )}
    </div>
  );
}
