import type { Locale } from "./i18n";

/**
 * Senaryo Laboratuvarı görünüm çevirileri (saf modül; istemcide kullanılır).
 * Hesap sunucuda Türkçe etiketlerle yapılır; burada yalnızca gösterilen metin
 * dile göre seçilir. Bilinmeyen metin olduğu gibi gösterilir (uydurma çeviri yok).
 */

/** Şablon ve sonuç birimlerinin İngilizcesi (para birimi simgeleri aynen kalır). */
export const SCENARIO_UNIT_EN: Readonly<Record<string, string>> = {
  dk: "min",
  adet: "units",
  saat: "hours",
  hafta: "weeks",
  gün: "days",
  kişi: "people",
  "kişi-saat": "person-hours",
  "TL/saat": "TL/hour",
  "TL/adet": "TL/unit",
  "adet/parti": "units/batch",
  "parti/gün": "batches/day",
  kg: "kg",
  "TL/kg": "TL/kg",
  "%": "%",
  TL: "TL",
  "€": "€",
  dekar: "decare",
  "m³": "m³",
  "m³/dekar": "m³/decare",
  "TL/m³": "TL/m³",
  "adet/gün": "units/day",
  "adet/kişi-gün": "units/person-day",
  MW: "MW",
  MWh: "MWh",
  "TL/MWh": "TL/MWh",
  x: "x",
  "yatak-gün": "bed-days",
};

export function scenarioUnit(unit: string, locale: Locale): string {
  if (locale !== "en") return unit;
  return Object.prototype.hasOwnProperty.call(SCENARIO_UNIT_EN, unit) ? SCENARIO_UNIT_EN[unit] : unit;
}

/** runComparison çalıştırma adları (sıra sabittir: taban, iyimser, kötümser). */
const RUN_NAME_EN: Readonly<Record<string, string>> = {
  Taban: "Base",
  "İyimser (−%30)": "Optimistic (−30%)",
  "Kötümser (+%50)": "Pessimistic (+50%)",
};

export function scenarioRunName(name: string, locale: Locale): string {
  return locale === "en" ? RUN_NAME_EN[name] ?? name : name;
}

/** runComparison duyarlılık metni: "%10 artış → toplamda +X% (Y birim)". */
const SENSITIVITY_TR = /^%10 artış → toplamda ([+-]?\d+(?:\.\d+)?)% \((-?\d+) (.*)\)$/;

export function scenarioSensitivityEffect(effect: string, locale: Locale): string {
  if (locale !== "en") return effect;
  const match = SENSITIVITY_TR.exec(effect);
  if (!match) return effect;
  const [, pct, delta, unit] = match;
  return `+10% → total ${pct}% (${delta} ${scenarioUnit(unit, "en")})`.replace(/ \)$/, ")");
}

/** scenario-simulation.ts sabit notu (tek kaynak metin). */
const SIMULATION_NOTE_EN: Readonly<Record<string, string>> = {
  "Tohumlanmış PRNG; aynı girdi ve tohum aynı dağılımı verir. Dağılım varsayımları şablon sınırlarıyla kırpılmıştır.":
    "Seeded PRNG; the same inputs and seed give the same distribution. Distribution assumptions are clipped to the template limits.",
};

export function scenarioSimulationNote(note: string, locale: Locale): string {
  return locale === "en" ? SIMULATION_NOTE_EN[note] ?? note : note;
}

export interface ScenarioTextSource {
  label: string;
  description: string;
  formulaText: string;
  limitations: string[];
  variables: { id: string; label: string }[];
  en?: {
    label: string;
    description: string;
    formulaText: string;
    limitations: string[];
    variables: Record<string, string>;
    results: Record<string, string>;
  } | null;
}

/** Şablonun görünen metinlerini dile göre döndürür; EN katmanı yoksa TR kalır. */
export function scenarioTexts(template: ScenarioTextSource, locale: Locale) {
  const en = locale === "en" ? template.en ?? null : null;
  const variableLabel = (id: string, fallback: string) => en?.variables[id] ?? fallback;
  const variableByLabel = new Map(template.variables.map((v) => [v.label, v.id]));
  return {
    label: en?.label ?? template.label,
    description: en?.description ?? template.description,
    formulaText: en?.formulaText ?? template.formulaText,
    variableLabel,
    /** Sunucunun döndürdüğü TR değişken etiketi (duyarlılık listesi) için. */
    variableLabelFromTr: (label: string) => {
      const id = variableByLabel.get(label);
      return id ? variableLabel(id, label) : label;
    },
    resultLabel: (label: string) => en?.results[label] ?? label,
    /** Sunucu provenance sınırları şablon sınırlarıyla aynı metindir; sıraya göre eşlenir. */
    limitation: (text: string) => {
      if (!en) return text;
      const index = template.limitations.indexOf(text);
      return index >= 0 && en.limitations[index] ? en.limitations[index] : text;
    },
  };
}
