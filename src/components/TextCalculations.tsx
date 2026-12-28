import { t, type Locale } from "@/lib/i18n";
import { calculationLine, type TextCalculation } from "@/lib/text-calculations";

/** Metindeki sayılardan kodun yaptığı hesaplar; modelin cevabından ayrı ve öncelikli durur. */
export function TextCalculations({ calculations, locale }: { calculations: readonly TextCalculation[] | undefined; locale: Locale }) {
  if (!calculations || calculations.length === 0) return null;
  return (
    <div data-testid="text-calculations" className="rounded-lg border border-abys-cream-border bg-white/60 px-4 py-3 text-sm text-abys-ink">
      <p className="font-semibold text-abys-navy">{t(locale, "calc.title")}</p>
      <ul className="mt-1 list-disc pl-5 space-y-0.5 break-words">
        {calculations.map((calculation) => (
          <li key={calculation.kind}>{calculationLine(calculation, locale)}</li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-abys-muted">{t(locale, "calc.note")}</p>
    </div>
  );
}
