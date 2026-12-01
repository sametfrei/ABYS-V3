import type { SolutionTool, ToolResult } from "./tools";

/**
 * Karar sonrası sonucu VERİYLE ölçer: aynı çözüm aracının başlangıç (karar
 * vakasını doğuran) çalıştırması ile karardan sonra yeni veriyle yapılan izleme
 * çalıştırmasının birincil metriği yönüne göre karşılaştırılır. Saf ve
 * deterministiktir; nedensellik iddia etmez (değişimin aksiyondan kaynaklandığı
 * not edilir, kanıtlanmaz).
 */

/** Göreli değişim bu oranın altındaysa "değişmedi" sayılır. */
export const OUTCOME_RELATIVE_TOLERANCE = 0.02;

export interface OutcomeComparison {
  metricKey: string;
  label: string;
  unit: string | null;
  direction: "lower_is_better" | "higher_is_better";
  baseline: number;
  followUp: number;
  change: number;
  relativeChange: number | null;
  result: "improved" | "unchanged" | "worsened";
}

export class OutcomeNotMeasurableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutcomeNotMeasurableError";
  }
}

function metricValue(result: ToolResult, key: string): { value: number; label: string; unit: string | null } {
  const metric = result.metrics.find((m) => m.key === key);
  if (!metric || typeof metric.value !== "number" || !Number.isFinite(metric.value)) {
    throw new OutcomeNotMeasurableError(`'${key}' metriği bu çalıştırmada hesaplanamadı; sonuç ölçülemez.`);
  }
  return { value: metric.value, label: metric.label, unit: metric.unit ?? null };
}

export function compareOutcome(tool: SolutionTool, baseline: ToolResult, followUp: ToolResult): OutcomeComparison {
  if (!baseline.ok || !followUp.ok) throw new OutcomeNotMeasurableError("Başarısız analiz sonucu ölçmede kullanılamaz.");
  const { key, direction } = tool.outcomeMetric;
  const base = metricValue(baseline, key);
  const follow = metricValue(followUp, key);
  const change = follow.value - base.value;
  const relativeChange = base.value !== 0 ? change / Math.abs(base.value) : null;
  const tolerance = Math.max(Math.abs(base.value) * OUTCOME_RELATIVE_TOLERANCE, 1e-9);
  let result: OutcomeComparison["result"];
  if (Math.abs(change) <= tolerance) result = "unchanged";
  else if (direction === "lower_is_better") result = change < 0 ? "improved" : "worsened";
  else result = change > 0 ? "improved" : "worsened";
  return {
    metricKey: key,
    label: base.label,
    unit: base.unit,
    direction,
    baseline: base.value,
    followUp: follow.value,
    change,
    relativeChange,
    result,
  };
}

const RESULT_TR = { improved: "iyileşti", unchanged: "değişmedi", worsened: "kötüleşti" } as const;

export function describeOutcome(c: OutcomeComparison, ctx: { baselineAt: string; followUpAt: string; followUpSource: string }): string {
  const u = c.unit ? ` ${c.unit}` : "";
  const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
  const rel = c.relativeChange === null ? "" : ` (${c.relativeChange >= 0 ? "+" : ""}${fmt(c.relativeChange * 100)}%)`;
  const dir = c.direction === "lower_is_better" ? "düşük daha iyi" : "yüksek daha iyi";
  return (
    `Veriyle ölçülen sonuç: ${c.label} ${fmt(c.baseline)}${u} → ${fmt(c.followUp)}${u}${rel}; ${RESULT_TR[c.result]} (${dir}, ` +
    `±%${OUTCOME_RELATIVE_TOLERANCE * 100} tolerans). Başlangıç analizi ${ctx.baselineAt.slice(0, 10)}, ` +
    `izleme analizi ${ctx.followUpAt.slice(0, 10)} (${ctx.followUpSource}). Değişimin yalnızca alınan aksiyondan ` +
    "kaynaklandığı kanıtlanmış değildir; dönem içi diğer etkiler dışlanmamıştır."
  );
}
