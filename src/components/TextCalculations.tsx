import { t, type Locale } from "@/lib/i18n";
import { formatAmount, modelCalculationLine, type ModelCalculations } from "@/lib/model-calculations";
import { calculationLine, type TextCalculation } from "@/lib/text-calculations";

/** Kodun yaptığı hesaplar; modelin cevabından ayrı ve öncelikli durur. */
export function TextCalculations({ calculations, model, locale }: {
  calculations: readonly TextCalculation[] | undefined;
  /** İşlemini modelin kurduğu hesaplar: sonuç, denetlenebilsin diye işlemiyle yazılır. */
  model?: ModelCalculations;
  locale: Locale;
}) {
  const byRule = calculations ?? [];
  const byModel = model?.items ?? [];
  if (byRule.length === 0 && byModel.length === 0) return null;
  return (
    <div data-testid="text-calculations" className="rounded-lg border border-abys-cream-border bg-white/60 px-4 py-3 text-sm text-abys-ink">
      {byRule.length > 0 && (
        <>
          <p className="font-semibold text-abys-navy">{t(locale, "calc.title")}</p>
          <ul className="mt-1 list-disc pl-5 space-y-0.5 break-words">
            {byRule.map((calculation) => (
              <li key={calculation.kind}>{calculationLine(calculation, locale)}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-abys-muted">{t(locale, "calc.note")}</p>
        </>
      )}
      {byModel.length > 0 && (
        <div data-testid="model-calculations" className={byRule.length > 0 ? "mt-3 border-t border-abys-cream-border pt-3" : undefined}>
          <p className="font-semibold text-abys-navy">{t(locale, "calc.modelTitle")}</p>
          <ul className="mt-1 list-disc pl-5 space-y-0.5 break-words">
            {byModel.map((calculation) => (
              <li key={calculation.expression}>{modelCalculationLine(calculation, locale)}</li>
            ))}
          </ul>
          {model!.unusedAmounts.length > 0 && (
            <p className="mt-1 text-xs text-abys-muted">
              {t(locale, "calc.unused", { amounts: model!.unusedAmounts.map((amount) => `${formatAmount(amount, locale)} TL`).join(" · ") })}
            </p>
          )}
          <p className="mt-1 text-xs text-abys-muted">{t(locale, "calc.modelNote")}</p>
        </div>
      )}
    </div>
  );
}
