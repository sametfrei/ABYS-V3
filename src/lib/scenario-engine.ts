import type { SectorId } from "./sectors";
import { unsoldMetrics } from "./industry/food-formulas";

/**
 * Senaryo motoru (Faz 6, master plan md.13).
 *
 * TEMEL KURAL: Sayısal sonuçlar DETERMİNİSTİK formüllerle hesaplanır — dil
 * modeli sayı üretmez, yalnızca sonucu açıklayabilir. Her sonuç girdilerini,
 * kullanılan formülü, varsayımları, sınırları ve duyarlılığı birlikte taşır
 * (izlenebilirlik). Katsayılar domain-knowledge.ts ile aynı dayanaklardan gelir.
 */

export interface ScenarioVariable {
  id: string;
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /**
   * Bu değişkenin gerçek KPI serisinden beslenebileceği açık etiket adları.
   * Yalnızca birebir (büyük/küçük harf duyarsız) eşleşme kabul edilir; bulanık
   * eşleştirme yapılmaz, aksi halde ölçülmemiş değer ölçülmüş gibi sunulur.
   */
  kpiAliases?: string[];
  /**
   * true ise şablon varsayılanı KULLANILMAZ: değer ölçülen KPI'dan (birebir
   * alias) ya da açık kullanıcı girdisinden gelmelidir; ikisi de yoksa senaryo
   * `insufficient_data` döner. Kuruma özgü maliyet/kapasite gibi değerlerde
   * sektör normu uydurulmaz. `value` yalnızca arayüz sınırları için tutulur.
   */
  requiresData?: boolean;
  /**
   * true ise değer (ölçülen ya da girilen) 0'dan büyük olmalıdır (payda gibi).
   * Aksi halde senaryo `insufficient_data` (geçersiz: zero_denominator) döner;
   * sıfıra bölmeden sessiz 0/Infinity sonuç üretilmez.
   */
  positive?: boolean;
}

/** Şablonun girdi tutarlılık hatası (ör. dolu yatak-gün > kullanılabilir yatak-gün). */
export interface ScenarioInputIssue {
  variableIds: string[];
  reason: "inconsistent";
}

export interface ScenarioTemplate {
  id: string;
  label: string;
  description: string;
  variables: ScenarioVariable[];
  /** Formülün insan-okunur ifadesi — çıktıda gösterilir. */
  formulaText: string;
  limitations: string[];
  compute: (v: Record<string, number>) => { label: string; value: number; unit: string }[];
  /** Girdi tutarlılık denetimi; sorun varsa senaryo çalışmaz (422 insufficient_data). */
  validate?: (v: Record<string, number>) => ScenarioInputIssue[];
  /**
   * İngilizce görünüm metinleri. Hesap ve kimlikler aynıdır; yalnızca dil
   * değişir. `results` anahtarları compute() sonuç etiketlerinin TR metnidir.
   * Tamlık tests/scenario-i18n.test.ts ile denetlenir.
   */
  en?: ScenarioTemplateEn;
}

export interface ScenarioTemplateEn {
  label: string;
  description: string;
  formulaText: string;
  limitations: string[];
  variables: Record<string, string>;
  results: Record<string, string>;
}


const AVIATION_TURNAROUND: ScenarioTemplate = {
  id: "turnaround-delay",
  label: "Turnaround gecikme maliyeti",
  description:
    "Rötar dakikası ve etkilenen bağlantı sayısına göre doğrudan maliyet ve yayılma etkisi.",
  variables: [
    {
      id: "delayMin",
      label: "Rötar süresi",
      unit: "dk",
      value: 30,
      min: 0,
      max: 180,
      step: 5,
      kpiAliases: ["Rötar süresi", "Rötar süresi (dk)", "delay_minutes"],
    },
    {
      id: "connections",
      label: "Etkilenen bağlantı uçuşu",
      unit: "adet",
      value: 2,
      min: 0,
      max: 20,
      step: 1,
      kpiAliases: ["Etkilenen bağlantı uçuşu", "Etkilenen bağlantı sayısı"],
    },
    {
      id: "rushBags",
      label: "Yetişmeyen transfer bagajı",
      unit: "adet",
      value: 10,
      min: 0,
      max: 200,
      step: 5,
      kpiAliases: ["Yetişmeyen transfer bagajı", "Yetişmeyen bagaj sayısı"],
    },
  ],
  formulaText:
    "doğrudan = rötar_dk × 100 €/dk · yayılma = bağlantı × 0.4 × rötar_dk × 100 €/dk · bagaj = adet × 50 €",
  limitations: [
    "Katsayılar sektör ortalaması varsayılanıdır; şirket verisiyle güncellenmelidir.",
    "Yayılma katsayısı (0.4) ampirik bir yaklaşımdır, ağ topolojisine göre değişir.",
    "Yolcu tazminatı (3 saat+ eşiği) bu hesaba dahil değildir.",
  ],
  en: {
    label: "Turnaround delay cost",
    description: "Direct cost and knock-on effect based on delay minutes and the number of affected connections.",
    formulaText:
      "direct = delay_min × 100 €/min · knock-on = connections × 0.4 × delay_min × 100 €/min · baggage = count × 50 €",
    limitations: [
      "Coefficients are sector-average defaults; update them with company data.",
      "The knock-on coefficient (0.4) is an empirical approximation and depends on network topology.",
      "Passenger compensation (3-hour+ threshold) is not included in this calculation.",
    ],
    variables: { delayMin: "Delay duration", connections: "Affected connecting flights", rushBags: "Missed transfer bags" },
    results: {
      "Doğrudan rötar maliyeti": "Direct delay cost",
      "Bağlantı yayılma maliyeti": "Connection knock-on cost",
      "Transfer bagaj maliyeti": "Transfer baggage cost",
      "Toplam tahmini maliyet": "Total estimated cost",
    },
  },
  compute: (v) => {
    const direct = v.delayMin * 100;
    const propagation = v.connections * 0.4 * v.delayMin * 100;
    const bags = v.rushBags * 50;
    return [
      { label: "Doğrudan rötar maliyeti", value: Math.round(direct), unit: "€" },
      { label: "Bağlantı yayılma maliyeti", value: Math.round(propagation), unit: "€" },
      { label: "Transfer bagaj maliyeti", value: Math.round(bags), unit: "€" },
      { label: "Toplam tahmini maliyet", value: Math.round(direct + propagation + bags), unit: "€" },
    ];
  },
};

const MANUFACTURING_DOWNTIME: ScenarioTemplate = {
  id: "line-downtime",
  label: "Hat duruşu ve teslim gecikmesi",
  description: "Duruş süresi ve ceza oranına göre maliyet ile teslim gecikmesi etkisi.",
  variables: [
    {
      id: "downtimeHours",
      label: "Duruş süresi",
      unit: "saat",
      value: 4,
      min: 0,
      max: 72,
      step: 1,
      kpiAliases: ["Duruş süresi", "Duruş süresi (saat)", "Makine duruş süresi", "downtime_hours"],
    },
    {
      id: "contractValue",
      label: "Sözleşme bedeli",
      unit: "TL",
      value: 500000,
      min: 0,
      max: 10000000,
      step: 50000,
      kpiAliases: ["Sözleşme bedeli", "contract_value"],
    },
    {
      id: "delayWeeks",
      label: "Teslim gecikmesi",
      unit: "hafta",
      value: 1,
      min: 0,
      max: 12,
      step: 1,
      kpiAliases: ["Teslim gecikmesi", "Teslim gecikmesi (hafta)"],
    },
  ],
  formulaText: "duruş = saat × 5.000 TL/saat · ceza = sözleşme × %0,5 × hafta",
  limitations: [
    "Duruş saat maliyeti örnek varsayılandır; tesise göre değişir.",
    "Ceza oranı sözleşmeye göre değişir (%0,5-1 aralığı varsayıldı).",
  ],
  en: {
    label: "Line downtime and delivery delay",
    description: "Cost and delivery delay impact based on downtime and penalty rate.",
    formulaText: "downtime = hours × 5,000 TL/hour · penalty = contract × 0.5% × weeks",
    limitations: [
      "The downtime hourly cost is a sample default; it varies by plant.",
      "The penalty rate depends on the contract (a 0.5-1% range was assumed).",
    ],
    variables: { downtimeHours: "Downtime duration", contractValue: "Contract value", delayWeeks: "Delivery delay" },
    results: {
      "Duruş maliyeti": "Downtime cost",
      "Gecikme cezası": "Delay penalty",
      "Toplam tahmini maliyet": "Total estimated cost",
    },
  },
  compute: (v) => {
    const downtime = v.downtimeHours * 5000;
    const penalty = v.contractValue * 0.005 * v.delayWeeks;
    return [
      { label: "Duruş maliyeti", value: Math.round(downtime), unit: "TL" },
      { label: "Gecikme cezası", value: Math.round(penalty), unit: "TL" },
      { label: "Toplam tahmini maliyet", value: Math.round(downtime + penalty), unit: "TL" },
    ];
  },
};

const LOGISTICS_ETA: ScenarioTemplate = {
  id: "eta-cascade",
  label: "ETA sapması ve ağ etkisi",
  description: "Ana hat gecikmesinin dağıtım turlarına yayılması ve bekleme maliyeti.",
  variables: [
    {
      id: "delayHours",
      label: "Ana hat gecikmesi",
      unit: "saat",
      value: 2,
      min: 0,
      max: 24,
      step: 1,
      kpiAliases: ["Ana hat gecikmesi", "Ana hat gecikmesi (saat)"],
    },
    {
      id: "routes",
      label: "Etkilenen dağıtım turu",
      unit: "adet",
      value: 3,
      min: 0,
      max: 30,
      step: 1,
      kpiAliases: ["Etkilenen dağıtım turu", "Etkilenen rota sayısı"],
    },
  ],
  formulaText: "bekleme = saat × 400 TL/saat · ağ etkisi = gecikme × 1.7 (ampirik yayılma)",
  limitations: [
    "Yayılma çarpanı (1.7) geçmiş olay ortalamasıdır, güzergâha göre değişir.",
    "SLA cezaları müşteri sözleşmesine göre ayrıca hesaplanmalıdır.",
  ],
  en: {
    label: "ETA deviation and network effect",
    description: "Spread of a line-haul delay to delivery rounds and the resulting waiting cost.",
    formulaText: "waiting = hours × 400 TL/hour · network effect = delay × 1.7 (empirical spread)",
    limitations: [
      "The spread multiplier (1.7) is a historical event average and varies by route.",
      "SLA penalties must be calculated separately according to the customer contract.",
    ],
    variables: { delayHours: "Line-haul delay", routes: "Affected delivery rounds" },
    results: {
      "Toplam bekleme maliyeti": "Total waiting cost",
      "Tahmini ağ gecikmesi": "Estimated network delay",
    },
  },
  compute: (v) => {
    const waiting = v.delayHours * 400 * Math.max(1, v.routes);
    const networkHours = v.delayHours * 1.7;
    return [
      { label: "Toplam bekleme maliyeti", value: Math.round(waiting), unit: "TL" },
      { label: "Tahmini ağ gecikmesi", value: Math.round(networkHours * 10) / 10, unit: "saat" },
    ];
  },
};

const GENERIC_CAPACITY: ScenarioTemplate = {
  id: "capacity-gap",
  label: "Kapasite açığı etkisi",
  description: "Eksik kapasitenin iş yükü ve gecikmeye etkisi (sektör-bağımsız).",
  variables: [
    {
      id: "missingStaff",
      label: "Eksik personel",
      unit: "kişi",
      value: 2,
      min: 0,
      max: 50,
      step: 1,
      kpiAliases: ["Eksik personel", "Eksik personel sayısı"],
    },
    {
      id: "hours",
      label: "Süre",
      unit: "saat",
      value: 8,
      min: 1,
      max: 72,
      step: 1,
      kpiAliases: ["Süre", "Süre (saat)"],
    },
    {
      id: "hourlyCost",
      label: "Saatlik maliyet",
      unit: "TL/saat",
      value: 300,
      min: 0,
      max: 5000,
      step: 50,
      kpiAliases: ["Saatlik maliyet", "Saatlik maliyet (TL/saat)"],
      // Kuruma özgü maliyet: genel varsayılan (300 TL/saat) sonuç üretmez.
      requiresData: true,
    },
  ],
  formulaText: "kayıp kapasite = eksik_kişi × saat · maliyet = kayıp × saatlik_maliyet",
  limitations: [
    "Verimlilik kaybı doğrusal varsayıldı; gerçekte eşik etkileri olabilir.",
    "Saatlik maliyet kurum verisinden ya da açık kullanıcı girdisinden gelmelidir; varsayılan kullanılmaz.",
  ],
  en: {
    label: "Capacity gap impact",
    description: "Effect of missing capacity on workload and delay (sector-independent).",
    formulaText: "lost capacity = missing_people × hours · cost = lost × hourly_cost",
    limitations: [
      "Productivity loss is assumed to be linear; in reality there may be threshold effects.",
      "The hourly cost must come from organisation data or explicit user input; no default is used.",
    ],
    variables: { missingStaff: "Missing staff", hours: "Duration", hourlyCost: "Hourly cost" },
    results: { "Kayıp kapasite": "Lost capacity", "Tahmini maliyet": "Estimated cost" },
  },
  compute: (v) => {
    const lostHours = v.missingStaff * v.hours;
    return [
      { label: "Kayıp kapasite", value: lostHours, unit: "kişi-saat" },
      { label: "Tahmini maliyet", value: Math.round(lostHours * v.hourlyCost), unit: "TL" },
    ];
  },
};

/*
 * Gıda / unlu mamuller şablonları. Hiçbir katsayı, eşik, marj veya raf ömrü
 * normu gömülü değildir: her değişken requiresData'dır ve ölçülen KPI ya da
 * açık kullanıcı girdisi olmadan senaryo çalışmaz (insufficient_data).
 * Formüller yalnızca girilen değerlerin aritmetiğidir.
 */
const FOOD_UNSOLD_WASTE: ScenarioTemplate = {
  id: "unsold-waste",
  label: "Satılmayan ürün ve fire maliyeti",
  description:
    "Üretilen ve satılan adet ile birim üretim maliyetinden satılmayan ürün miktarını, oranını ve maliyetini hesaplar.",
  variables: [
    {
      id: "producedUnits",
      label: "Üretilen ürün",
      unit: "adet",
      value: 0,
      min: 0,
      max: 1_000_000,
      step: 1,
      kpiAliases: ["Üretilen ürün", "Üretilen ürün (adet)", "Üretim adedi", "output_units"],
      requiresData: true,
    },
    {
      id: "soldUnits",
      label: "Satılan ürün",
      unit: "adet",
      value: 0,
      min: 0,
      max: 1_000_000,
      step: 1,
      kpiAliases: ["Satılan ürün", "Satılan ürün (adet)", "Satış adedi", "units_sold"],
      requiresData: true,
    },
    {
      id: "unitCost",
      label: "Birim üretim maliyeti",
      unit: "TL/adet",
      value: 0,
      min: 0,
      max: 100_000,
      step: 0.01,
      kpiAliases: ["Birim üretim maliyeti (gıda)", "Birim üretim maliyeti"],
      requiresData: true,
    },
  ],
  formulaText:
    "satılmayan = max(0, üretilen − satılan) · oran = satılmayan ÷ üretilen × 100 · maliyet = satılmayan × birim_maliyet",
  limitations: [
    "İndirimli satış, bağış veya yem gibi geri kazanım düşülmez; maliyet üst sınırdır.",
    "Satılan adet üretilenden büyükse (ör. önceki gün stoku) satılmayan 0 kabul edilir.",
    "Üretilen adet 0 ise oran tanımsızdır ve 0 gösterilir.",
  ],
  en: {
    label: "Unsold product and waste cost",
    description:
      "Calculates the quantity, rate and cost of unsold product from units produced, units sold and unit production cost.",
    formulaText:
      "unsold = max(0, produced − sold) · rate = unsold ÷ produced × 100 · cost = unsold × unit_cost",
    limitations: [
      "Recovery through discounted sales, donation or feed is not deducted; the cost is an upper bound.",
      "If units sold exceed units produced (e.g. previous day's stock), unsold is taken as 0.",
      "If units produced is 0, the rate is undefined and shown as 0.",
    ],
    variables: { producedUnits: "Units produced", soldUnits: "Units sold", unitCost: "Unit production cost" },
    results: {
      "Satılmayan ürün": "Unsold product",
      "Satılmayan ürün oranı": "Unsold product rate",
      "Satılmayan ürün maliyeti": "Unsold product cost",
    },
  },
  compute: (v) => {
    const m = unsoldMetrics(v.producedUnits, v.soldUnits, v.unitCost);
    return [
      { label: "Satılmayan ürün", value: Math.round(m.unsoldUnits), unit: "adet" },
      // Üretim 0 ise oran tanımsızdır; sayısal sonuç alanı 0 taşır, açıklama sınırlarda.
      { label: "Satılmayan ürün oranı", value: Math.round((m.unsoldRatePct ?? 0) * 10) / 10, unit: "%" },
      { label: "Satılmayan ürün maliyeti", value: Math.round(m.unsoldCost), unit: "TL" },
    ];
  },
};

const FOOD_OVEN_CAPACITY: ScenarioTemplate = {
  id: "oven-capacity",
  label: "Üretim planı ve fırın kapasitesi",
  description:
    "Planlanan günlük üretimi fırın parti kapasitesi ve günlük parti sayısıyla karşılaştırır; karşılanamayan üretimi gösterir.",
  variables: [
    {
      id: "plannedUnits",
      label: "Planlanan günlük üretim",
      unit: "adet",
      value: 0,
      min: 0,
      max: 1_000_000,
      step: 1,
      kpiAliases: ["Planlanan üretim", "Planlanan üretim (adet)", "Planlanan günlük üretim"],
      requiresData: true,
    },
    {
      id: "unitsPerBatch",
      label: "Fırın parti kapasitesi",
      unit: "adet/parti",
      value: 1,
      min: 1,
      max: 100_000,
      step: 1,
      kpiAliases: ["Fırın parti kapasitesi"],
      requiresData: true,
    },
    {
      id: "batchesPerDay",
      label: "Günlük parti kapasitesi",
      unit: "parti/gün",
      value: 1,
      min: 1,
      max: 500,
      step: 1,
      kpiAliases: ["Günlük parti kapasitesi"],
      requiresData: true,
    },
  ],
  formulaText:
    "kapasite = parti_kapasitesi × günlük_parti · kullanım = planlanan ÷ kapasite × 100 · karşılanamayan = max(0, planlanan − kapasite)",
  limitations: [
    "Ürün karışımı tek tip varsayılır; farklı pişirme süreleri ayrı planlanmalıdır.",
    "Hamur hazırlama ve soğutma kapasitesi bu hesaba dahil değildir.",
  ],
  en: {
    label: "Production plan and oven capacity",
    description:
      "Compares planned daily production with oven batch capacity and daily batch count; shows production that cannot be met.",
    formulaText:
      "capacity = batch_capacity × daily_batches · utilisation = planned ÷ capacity × 100 · unmet = max(0, planned − capacity)",
    limitations: [
      "A single product mix is assumed; different baking times must be planned separately.",
      "Dough preparation and cooling capacity are not included in this calculation.",
    ],
    variables: { plannedUnits: "Planned daily production", unitsPerBatch: "Oven batch capacity", batchesPerDay: "Daily batch capacity" },
    results: {
      "Günlük fırın kapasitesi": "Daily oven capacity",
      "Kapasite kullanımı": "Capacity utilisation",
      "Karşılanamayan üretim": "Unmet production",
    },
  },
  compute: (v) => {
    const capacity = v.unitsPerBatch * v.batchesPerDay;
    const utilization = capacity > 0 ? (v.plannedUnits / capacity) * 100 : 0;
    return [
      { label: "Günlük fırın kapasitesi", value: Math.round(capacity), unit: "adet" },
      { label: "Kapasite kullanımı", value: Math.round(utilization * 10) / 10, unit: "%" },
      { label: "Karşılanamayan üretim", value: Math.round(Math.max(0, v.plannedUnits - capacity)), unit: "adet" },
    ];
  },
};

const FOOD_RAW_MATERIAL_COST: ScenarioTemplate = {
  id: "raw-material-cost",
  label: "Hammadde fiyat değişimi etkisi",
  description:
    "Günlük hammadde (un) tüketimi ve birim fiyatına göre bir fiyat değişiminin günlük ve dönemsel maliyet etkisini hesaplar.",
  variables: [
    {
      id: "dailyKg",
      label: "Günlük hammadde tüketimi",
      unit: "kg",
      value: 0,
      min: 0,
      max: 1_000_000,
      step: 1,
      kpiAliases: ["Günlük hammadde tüketimi", "Günlük un tüketimi", "raw_material_input_kg"],
      requiresData: true,
    },
    {
      id: "pricePerKg",
      label: "Hammadde birim fiyatı",
      unit: "TL/kg",
      value: 0,
      min: 0,
      max: 10_000,
      step: 0.01,
      kpiAliases: ["Hammadde birim fiyatı", "Un fiyatı"],
      requiresData: true,
    },
    {
      id: "priceChangePct",
      label: "Fiyat değişimi (senaryo varsayımı)",
      unit: "%",
      value: 0,
      min: -90,
      max: 300,
      step: 0.5,
      requiresData: true,
    },
    {
      id: "days",
      label: "Etki süresi",
      unit: "gün",
      value: 1,
      min: 1,
      max: 365,
      step: 1,
      requiresData: true,
    },
  ],
  formulaText:
    "mevcut günlük = kg × fiyat · günlük ek = mevcut günlük × değişim% ÷ 100 · dönem ek = günlük ek × gün",
  limitations: [
    "Fiyat değişimi kullanıcının senaryo varsayımıdır; kurum kaydı değildir.",
    "Tüketim miktarı sabit varsayılır; ürün karışımı veya reçete değişimi dahil değildir.",
  ],
  en: {
    label: "Raw material price change impact",
    description:
      "Calculates the daily and period cost impact of a price change from daily raw material (flour) use and unit price.",
    formulaText:
      "current daily = kg × price · daily extra = current daily × change% ÷ 100 · period extra = daily extra × days",
    limitations: [
      "The price change is the user's scenario assumption, not an organisation record.",
      "Consumption is assumed constant; product mix or recipe changes are not included.",
    ],
    variables: {
      dailyKg: "Daily raw material use",
      pricePerKg: "Raw material unit price",
      priceChangePct: "Price change (scenario assumption)",
      days: "Impact period",
    },
    results: {
      "Mevcut günlük hammadde maliyeti": "Current daily raw material cost",
      "Günlük ek maliyet": "Daily extra cost",
      "Dönem toplam ek maliyet": "Total extra cost for the period",
    },
  },
  compute: (v) => {
    const current = v.dailyKg * v.pricePerKg;
    const dailyExtra = (current * v.priceChangePct) / 100;
    return [
      { label: "Mevcut günlük hammadde maliyeti", value: Math.round(current), unit: "TL" },
      { label: "Günlük ek maliyet", value: Math.round(dailyExtra), unit: "TL" },
      { label: "Dönem toplam ek maliyet", value: Math.round(dailyExtra * v.days), unit: "TL" },
    ];
  },
};

/*
 * Tarım, müşteri operasyonları ve enerji şablonları. Hiçbir katsayı, verim
 * normu, SLA hedefi veya tarife gömülü değildir: her değişken requiresData'dır;
 * ölçülen KPI (birebir alias) ya da açık kullanıcı girdisi olmadan senaryo
 * çalışmaz (insufficient_data). Formüller yalnızca girilen değerlerin aritmetiğidir.
 */
const AGRI_IRRIGATION_COST: ScenarioTemplate = {
  id: "irrigation-cost",
  label: "Sulama suyu ihtiyacı ve maliyeti",
  description: "Sulanan alan, dekar başına su kullanımı ve su birim fiyatından toplam sulama suyunu ve maliyetini hesaplar.",
  variables: [
    { id: "irrigatedArea", label: "Sulanan alan", unit: "dekar", value: 0, min: 0, max: 10_000_000, step: 0.1, kpiAliases: ["Sulanan alan", "Sulanan alan (dekar)"], requiresData: true },
    { id: "waterPerDecare", label: "Dekar başına sulama suyu", unit: "m³/dekar", value: 0, min: 0, max: 100_000, step: 0.1, kpiAliases: ["Dekar başına sulama suyu"], requiresData: true },
    { id: "waterPrice", label: "Su birim fiyatı", unit: "TL/m³", value: 0, min: 0, max: 100_000, step: 0.01, kpiAliases: ["Su birim fiyatı", "Sulama suyu birim fiyatı"], requiresData: true },
  ],
  formulaText: "toplam su = alan × dekar_başına_su · maliyet = toplam su × su_fiyatı",
  limitations: [
    "Dekar başına su kullanımı kurum ölçümünden ya da açık girdiden gelir; ürün/iklim normu kullanılmaz.",
    "Pompa enerjisi ve sulama sistemi kayıpları ayrıca girilmedikçe hesaba dahil değildir.",
  ],
  en: {
    label: "Irrigation water need and cost",
    description: "Calculates total irrigation water and its cost from irrigated area, water use per decare and water unit price.",
    formulaText: "total water = area × water_per_decare · cost = total water × water_price",
    limitations: [
      "Water use per decare comes from organisation measurement or explicit input; no crop or climate norm is used.",
      "Pump energy and irrigation system losses are not included unless entered separately.",
    ],
    variables: { irrigatedArea: "Irrigated area", waterPerDecare: "Irrigation water per decare", waterPrice: "Water unit price" },
    results: { "Toplam sulama suyu": "Total irrigation water", "Sulama suyu maliyeti": "Irrigation water cost" },
  },
  compute: (v) => {
    const water = v.irrigatedArea * v.waterPerDecare;
    return [
      { label: "Toplam sulama suyu", value: Math.round(water), unit: "m³" },
      { label: "Sulama suyu maliyeti", value: Math.round(water * v.waterPrice), unit: "TL" },
    ];
  },
};

const AGRI_POST_HARVEST_LOSS: ScenarioTemplate = {
  id: "post-harvest-loss",
  label: "Hasat sonrası kayıp ve bozulma etkisi",
  description: "Hasat edilen ve kaybolan/bozulan ürün miktarı ile birim değerden kayıp oranını ve kayıp değerini hesaplar.",
  variables: [
    { id: "harvestedKg", label: "Hasat edilen ürün", unit: "kg", value: 0, min: 0, max: 1_000_000_000, step: 1, kpiAliases: ["Hasat edilen ürün", "harvested_kg"], requiresData: true },
    { id: "lostKg", label: "Kaybolan veya bozulan ürün", unit: "kg", value: 0, min: 0, max: 1_000_000_000, step: 1, kpiAliases: ["Hasat sonrası kayıp", "post_harvest_loss_kg"], requiresData: true },
    { id: "pricePerKg", label: "Ürün birim değeri", unit: "TL/kg", value: 0, min: 0, max: 100_000, step: 0.01, kpiAliases: ["Ürün birim değeri", "Ürün satış fiyatı"], requiresData: true },
  ],
  formulaText: "kayıp = min(kaybolan, hasat) · oran = kayıp ÷ hasat × 100 · değer = kayıp × birim_değer",
  limitations: [
    "Kayıp hasattan büyük girilirse hasat miktarıyla sınırlanır.",
    "Hasat 0 ise oran tanımsızdır ve 0 gösterilir.",
    "Kalite düşüşüyle indirimli satılan ürün kayıp sayılmaz; yalnızca girilen kayıp miktarı kullanılır.",
  ],
  en: {
    label: "Post-harvest loss and spoilage impact",
    description: "Calculates the loss rate and loss value from harvested and lost/spoiled quantities and unit value.",
    formulaText: "loss = min(lost, harvest) · rate = loss ÷ harvest × 100 · value = loss × unit_value",
    limitations: [
      "If the loss entered exceeds the harvest, it is capped at the harvest quantity.",
      "If the harvest is 0, the rate is undefined and shown as 0.",
      "Product sold at a discount because of lower quality is not counted as loss; only the entered loss quantity is used.",
    ],
    variables: { harvestedKg: "Harvested product", lostKg: "Lost or spoiled product", pricePerKg: "Product unit value" },
    results: { "Kayıp ürün": "Lost product", "Kayıp oranı": "Loss rate", "Kayıp ürün değeri": "Value of lost product" },
  },
  compute: (v) => {
    const lost = Math.min(v.lostKg, v.harvestedKg);
    const rate = v.harvestedKg > 0 ? (lost / v.harvestedKg) * 100 : 0;
    return [
      { label: "Kayıp ürün", value: Math.round(lost), unit: "kg" },
      { label: "Kayıp oranı", value: Math.round(rate * 10) / 10, unit: "%" },
      { label: "Kayıp ürün değeri", value: Math.round(lost * v.pricePerKg), unit: "TL" },
    ];
  },
};

const CX_TICKET_BACKLOG: ScenarioTemplate = {
  id: "ticket-backlog",
  label: "Talep yığılması ve ekip kapasitesi",
  description: "Günlük gelen talep, temsilci sayısı ve temsilci başına çözüm kapasitesinden kapasite kullanımını ve dönem sonu ek birikimi hesaplar.",
  variables: [
    { id: "ticketsPerDay", label: "Günlük gelen talep", unit: "adet/gün", value: 0, min: 0, max: 10_000_000, step: 1, kpiAliases: ["Günlük gelen talep", "tickets_received"], requiresData: true },
    { id: "agents", label: "Aktif temsilci sayısı", unit: "kişi", value: 0, min: 0, max: 100_000, step: 1, kpiAliases: ["Aktif temsilci sayısı"], requiresData: true },
    { id: "ticketsPerAgentDay", label: "Temsilci başına günlük çözüm", unit: "adet/kişi-gün", value: 0, min: 0, max: 10_000, step: 0.1, kpiAliases: ["Temsilci başına günlük çözüm"], requiresData: true },
    { id: "days", label: "Senaryo süresi", unit: "gün", value: 1, min: 1, max: 365, step: 1, requiresData: true },
  ],
  formulaText:
    "kapasite = temsilci × temsilci_başına_çözüm · kullanım = gelen ÷ kapasite × 100 · ek birikim = max(0, gelen − kapasite) × gün",
  limitations: [
    "Temsilci verimi kurum ölçümünden ya da açık girdiden gelir; sektör normu kullanılmaz.",
    "Talep karışımı tek tip varsayılır; öncelik ve SLA sınıfları ayrı planlanmalıdır.",
    "Kapasite 0 ise kullanım tanımsızdır ve 0 gösterilir.",
  ],
  en: {
    label: "Ticket backlog and team capacity",
    description: "Calculates capacity utilisation and additional backlog at period end from daily incoming tickets, agent count and resolutions per agent.",
    formulaText:
      "capacity = agents × resolutions_per_agent · utilisation = incoming ÷ capacity × 100 · extra backlog = max(0, incoming − capacity) × days",
    limitations: [
      "Agent productivity comes from organisation measurement or explicit input; no sector norm is used.",
      "A single ticket mix is assumed; priority and SLA classes must be planned separately.",
      "If capacity is 0, utilisation is undefined and shown as 0.",
    ],
    variables: {
      ticketsPerDay: "Daily incoming tickets",
      agents: "Active agents",
      ticketsPerAgentDay: "Daily resolutions per agent",
      days: "Scenario period",
    },
    results: {
      "Günlük çözüm kapasitesi": "Daily resolution capacity",
      "Kapasite kullanımı": "Capacity utilisation",
      "Dönem sonu ek birikim": "Additional backlog at period end",
    },
  },
  compute: (v) => {
    const capacity = v.agents * v.ticketsPerAgentDay;
    const utilization = capacity > 0 ? (v.ticketsPerDay / capacity) * 100 : 0;
    return [
      { label: "Günlük çözüm kapasitesi", value: Math.round(capacity), unit: "adet/gün" },
      { label: "Kapasite kullanımı", value: Math.round(utilization * 10) / 10, unit: "%" },
      { label: "Dönem sonu ek birikim", value: Math.round(Math.max(0, v.ticketsPerDay - capacity) * v.days), unit: "adet" },
    ];
  },
};

const ENERGY_GENERATION_OUTPUT: ScenarioTemplate = {
  id: "generation-output",
  label: "Üretim çıktısı ve gelir",
  description: "Kurulu güç, kapasite faktörü, dönem süresi ve birim fiyattan beklenen üretimi ve geliri hesaplar.",
  variables: [
    { id: "capacityMw", label: "Kurulu güç", unit: "MW", value: 0, min: 0, max: 100_000, step: 0.1, kpiAliases: ["Kurulu güç", "installed_capacity_mw"], requiresData: true },
    { id: "capacityFactorPct", label: "Kapasite faktörü", unit: "%", value: 0, min: 0, max: 100, step: 0.1, kpiAliases: ["Kapasite faktörü"], requiresData: true },
    { id: "hours", label: "Dönem süresi", unit: "saat", value: 1, min: 1, max: 8_784, step: 1, requiresData: true },
    { id: "pricePerMwh", label: "Birim satış fiyatı", unit: "TL/MWh", value: 0, min: 0, max: 1_000_000, step: 0.01, kpiAliases: ["Birim satış fiyatı", "Elektrik satış fiyatı"], requiresData: true },
  ],
  formulaText: "üretim = kurulu_güç × saat × kapasite_faktörü ÷ 100 · gelir = üretim × birim_fiyat",
  limitations: [
    "Kapasite faktörü ölçülen KPI'dan ya da açık girdiden gelir; kaynak/bölge normu kullanılmaz.",
    "Fiyat tek değer varsayılır; saatlik piyasa fiyatı ve dengesizlik maliyeti dahil değildir.",
  ],
  en: {
    label: "Generation output and revenue",
    description: "Calculates expected generation and revenue from installed capacity, capacity factor, period length and unit price.",
    formulaText: "generation = installed_capacity × hours × capacity_factor ÷ 100 · revenue = generation × unit_price",
    limitations: [
      "The capacity factor comes from a measured KPI or explicit input; no source or regional norm is used.",
      "A single price is assumed; hourly market prices and imbalance costs are not included.",
    ],
    variables: { capacityMw: "Installed capacity", capacityFactorPct: "Capacity factor", hours: "Period length", pricePerMwh: "Unit sales price" },
    results: { "Beklenen üretim": "Expected generation", "Üretim geliri": "Generation revenue" },
  },
  compute: (v) => {
    const generation = (v.capacityMw * v.hours * v.capacityFactorPct) / 100;
    return [
      { label: "Beklenen üretim", value: Math.round(generation * 10) / 10, unit: "MWh" },
      { label: "Üretim geliri", value: Math.round(generation * v.pricePerMwh), unit: "TL" },
    ];
  },
};

const ENERGY_NETWORK_LOSS: ScenarioTemplate = {
  id: "network-loss",
  label: "Şebeke kaybı maliyeti",
  description: "Şebekeye giren ve faturalanan enerji ile birim maliyetten kayıp enerjiyi, kayıp oranını ve maliyetini hesaplar.",
  variables: [
    { id: "inputMwh", label: "Şebekeye giren enerji", unit: "MWh", value: 0, min: 0, max: 100_000_000, step: 0.1, kpiAliases: ["Şebekeye giren enerji", "energy_input_mwh"], requiresData: true },
    { id: "billedMwh", label: "Faturalanan enerji", unit: "MWh", value: 0, min: 0, max: 100_000_000, step: 0.1, kpiAliases: ["Faturalanan enerji", "energy_billed_mwh"], requiresData: true },
    { id: "costPerMwh", label: "Birim enerji maliyeti", unit: "TL/MWh", value: 0, min: 0, max: 1_000_000, step: 0.01, kpiAliases: ["Birim enerji maliyeti"], requiresData: true },
  ],
  formulaText: "kayıp = max(0, giren − faturalanan) · oran = kayıp ÷ giren × 100 · maliyet = kayıp × birim_maliyet",
  limitations: [
    "Teknik ve teknik olmayan kayıplar birlikte hesaplanır; ayrıştırma kaynak sistemde yapılmalıdır.",
    "Faturalanan enerji giren enerjiden büyükse kayıp 0 kabul edilir (dönem/kapsam uyuşmazlığı olabilir).",
    "Giren enerji 0 ise oran tanımsızdır ve 0 gösterilir.",
  ],
  en: {
    label: "Network loss cost",
    description: "Calculates lost energy, loss rate and loss cost from energy entering the network, energy billed and unit cost.",
    formulaText: "loss = max(0, input − billed) · rate = loss ÷ input × 100 · cost = loss × unit_cost",
    limitations: [
      "Technical and non-technical losses are calculated together; split them in the source system.",
      "If billed energy exceeds input energy, loss is taken as 0 (there may be a period or scope mismatch).",
      "If input energy is 0, the rate is undefined and shown as 0.",
    ],
    variables: { inputMwh: "Energy entering the network", billedMwh: "Energy billed", costPerMwh: "Unit energy cost" },
    results: { "Kayıp enerji": "Lost energy", "Kayıp oranı": "Loss rate", "Kayıp enerji maliyeti": "Lost energy cost" },
  },
  compute: (v) => {
    const loss = Math.max(0, v.inputMwh - v.billedMwh);
    const rate = v.inputMwh > 0 ? (loss / v.inputMwh) * 100 : 0;
    return [
      { label: "Kayıp enerji", value: Math.round(loss * 10) / 10, unit: "MWh" },
      { label: "Kayıp oranı", value: Math.round(rate * 10) / 10, unit: "%" },
      { label: "Kayıp enerji maliyeti", value: Math.round(loss * v.costPerMwh), unit: "TL" },
    ];
  },
};

/*
 * Perakende, bankacılık (finance) ve sağlık şablonları. Yalnızca ilgili sektör
 * paketinin KPI alanlarıyla (retail: cogs/inventory_value; banking:
 * loan_provisions/non_performing_loans, total_loans/total_deposits;
 * healthcare: occupied_bed_days/available_bed_days) birebir alias bağlanır.
 * Benchmark, hedef, faiz, marj, kayıp katsayısı veya alarm seviyesi gömülü
 * değildir; kurum hedefi gerekiyorsa açık girdi olarak istenir.
 */
const safeDiv = (a: number, b: number) => (b > 0 ? a / b : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

const RETAIL_INVENTORY_COVER: ScenarioTemplate = {
  id: "inventory-cover",
  label: "Stok devir hızı ve stok gün kapsamı",
  description:
    "Ortalama stok değeri ve dönem satılan malın maliyetinden stok devir hızını ve mevcut stokun kaç günlük satışı karşıladığını; satış değişimi varsayımıyla birlikte hesaplar.",
  variables: [
    { id: "inventoryValue", label: "Ortalama stok değeri", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000, step: 1, kpiAliases: ["Ortalama stok değeri", "inventory_value"], requiresData: true, positive: true },
    { id: "cogs", label: "Dönem satılan malın maliyeti", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000, step: 1, kpiAliases: ["Satılan malın maliyeti", "cogs"], requiresData: true, positive: true },
    { id: "periodDays", label: "Dönem uzunluğu", unit: "gün", value: 1, min: 1, max: 366, step: 1, requiresData: true, positive: true },
    { id: "salesChangePct", label: "Satış değişimi (senaryo varsayımı)", unit: "%", value: 0, min: -90, max: 300, step: 0.5, requiresData: true },
  ],
  formulaText:
    "SMM' = SMM × (1 + değişim% ÷ 100) · devir = SMM' ÷ ortalama stok · günlük SMM = SMM' ÷ gün · gün kapsamı = ortalama stok ÷ günlük SMM",
  limitations: [
    "Ortalama stok ve satılan malın maliyeti aynı dönem ve kapsam için olmalıdır; dönem uyumu kaynak kayıttan doğrulanamaz.",
    "Satış değişimi kullanıcının senaryo varsayımıdır; stok seviyesi sabit varsayılır.",
    "Hedef devir hızı veya gün kapsamı tanımlı değildir; sonuç kurumun kendi hedefiyle karşılaştırılmalıdır.",
  ],
  en: {
    label: "Inventory turnover and days of cover",
    description:
      "Calculates inventory turnover and how many days of sales the current stock covers from average inventory value and cost of goods sold for the period, with a sales change assumption.",
    formulaText:
      "COGS' = COGS × (1 + change% ÷ 100) · turnover = COGS' ÷ average inventory · daily COGS = COGS' ÷ days · days of cover = average inventory ÷ daily COGS",
    limitations: [
      "Average inventory and cost of goods sold must be for the same period and scope; period alignment cannot be verified from the source record.",
      "The sales change is the user's scenario assumption; the inventory level is assumed constant.",
      "No target turnover or days of cover is defined; compare the result with the organisation's own target.",
    ],
    variables: {
      inventoryValue: "Average inventory value",
      cogs: "Cost of goods sold for the period",
      periodDays: "Period length",
      salesChangePct: "Sales change (scenario assumption)",
    },
    results: {
      "Stok devir hızı": "Inventory turnover",
      "Günlük satılan malın maliyeti": "Daily cost of goods sold",
      "Stok gün kapsamı": "Days of inventory cover",
    },
  },
  compute: (v) => {
    const cogs = v.cogs * (1 + v.salesChangePct / 100);
    const daily = safeDiv(cogs, v.periodDays);
    return [
      { label: "Stok devir hızı", value: round2(safeDiv(cogs, v.inventoryValue)), unit: "x" },
      { label: "Günlük satılan malın maliyeti", value: Math.round(daily), unit: "TL" },
      { label: "Stok gün kapsamı", value: round1(safeDiv(v.inventoryValue, daily)), unit: "gün" },
    ];
  },
};

const FINANCE_PROVISION_GAP: ScenarioTemplate = {
  id: "provision-coverage-gap",
  label: "Karşılık kapsama açığı",
  description:
    "Takipteki krediler ve ayrılan karşılıktan mevcut kapsama oranını; takipteki kredi değişimi varsayımı ve kurumun kendi hedef kapsama oranıyla ek karşılık ihtiyacını hesaplar.",
  variables: [
    { id: "nplAmount", label: "Takipteki krediler", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000_000, step: 1, kpiAliases: ["Takipteki krediler", "non_performing_loans"], requiresData: true, positive: true },
    { id: "provisions", label: "Ayrılan karşılık", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000_000, step: 1, kpiAliases: ["Ayrılan karşılık", "loan_provisions"], requiresData: true },
    { id: "nplChangePct", label: "Takipteki kredi değişimi (senaryo varsayımı)", unit: "%", value: 0, min: -90, max: 300, step: 0.5, requiresData: true },
    { id: "targetCoveragePct", label: "Kurum hedef kapsama oranı", unit: "%", value: 0, min: 0, max: 500, step: 0.1, kpiAliases: ["Hedef karşılık kapsama oranı"], requiresData: true },
  ],
  formulaText:
    "takipteki' = takipteki × (1 + değişim% ÷ 100) · kapsama = karşılık ÷ takipteki' × 100 · gereken = takipteki' × hedef% ÷ 100 · ek ihtiyaç = max(0, gereken − karşılık)",
  limitations: [
    "Hedef kapsama oranı kurum politikası veya mevzuattan açık girdi olarak alınır; ABYS varsayılan hedef kullanmaz.",
    "Teminat değeri ve temerrüt halinde kayıp tahmini hesaba dahil değildir.",
    "Takipteki krediler ve karşılık aynı tarihli bakiyeler olmalıdır.",
  ],
  en: {
    label: "Provision coverage gap",
    description:
      "Calculates current coverage from non-performing loans and provisions set aside, and the additional provision need under a non-performing loan change assumption and the organisation's own target coverage ratio.",
    formulaText:
      "NPL' = NPL × (1 + change% ÷ 100) · coverage = provisions ÷ NPL' × 100 · required = NPL' × target% ÷ 100 · additional need = max(0, required − provisions)",
    limitations: [
      "The target coverage ratio is taken as explicit input from organisation policy or regulation; ABYS uses no default target.",
      "Collateral value and loss-given-default estimates are not included.",
      "Non-performing loans and provisions must be balances as of the same date.",
    ],
    variables: {
      nplAmount: "Non-performing loans",
      provisions: "Provisions set aside",
      nplChangePct: "Non-performing loan change (scenario assumption)",
      targetCoveragePct: "Organisation target coverage ratio",
    },
    results: {
      "Senaryo takipteki krediler": "Scenario non-performing loans",
      "Mevcut karşılıkla kapsama oranı": "Coverage with current provisions",
      "Hedef için gereken karşılık": "Provisions required for the target",
      "Ek karşılık ihtiyacı": "Additional provision need",
    },
  },
  compute: (v) => {
    const npl = v.nplAmount * (1 + v.nplChangePct / 100);
    const required = (npl * v.targetCoveragePct) / 100;
    return [
      { label: "Senaryo takipteki krediler", value: Math.round(npl), unit: "TL" },
      { label: "Mevcut karşılıkla kapsama oranı", value: round1(safeDiv(v.provisions, npl) * 100), unit: "%" },
      { label: "Hedef için gereken karşılık", value: Math.round(required), unit: "TL" },
      { label: "Ek karşılık ihtiyacı", value: Math.round(Math.max(0, required - v.provisions)), unit: "TL" },
    ];
  },
};

const FINANCE_DEPOSIT_OUTFLOW: ScenarioTemplate = {
  id: "deposit-outflow-ldr",
  label: "Mevduat çıkışı ve kredi/mevduat oranı",
  description:
    "Toplam kredi ve mevduattan mevcut kredi/mevduat oranını ve varsayılan bir mevduat çıkışı sonrasında oranın nasıl değişeceğini hesaplar.",
  variables: [
    { id: "totalLoans", label: "Toplam krediler", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000_000, step: 1, kpiAliases: ["Toplam krediler", "total_loans"], requiresData: true },
    { id: "totalDeposits", label: "Toplam mevduat", unit: "TL", value: 0, min: 0, max: 1_000_000_000_000_000, step: 1, kpiAliases: ["Toplam mevduat", "total_deposits"], requiresData: true, positive: true },
    { id: "outflowPct", label: "Mevduat çıkışı (senaryo varsayımı)", unit: "%", value: 0, min: 0, max: 99, step: 0.1, requiresData: true },
  ],
  formulaText:
    "mevcut oran = krediler ÷ mevduat × 100 · çıkış = mevduat × çıkış% ÷ 100 · çıkış sonrası oran = krediler ÷ (mevduat − çıkış) × 100",
  limitations: [
    "Mevduat çıkışı kullanıcının senaryo varsayımıdır; davranışsal çıkış modeli veya alarm eşiği uygulanmaz.",
    "Kredi/mevduat oranı için yasal veya kurumsal sınır tanımlı değildir; kurumun kendi sınırıyla karşılaştırılmalıdır.",
    "Krediler ve mevduat aynı tarihli bakiyeler olmalıdır; diğer fonlama kaynakları dahil değildir.",
  ],
  en: {
    label: "Deposit outflow and loan-to-deposit ratio",
    description:
      "Calculates the current loan-to-deposit ratio from total loans and deposits, and how the ratio changes after an assumed deposit outflow.",
    formulaText:
      "current ratio = loans ÷ deposits × 100 · outflow = deposits × outflow% ÷ 100 · ratio after outflow = loans ÷ (deposits − outflow) × 100",
    limitations: [
      "The deposit outflow is the user's scenario assumption; no behavioural outflow model or alarm threshold is applied.",
      "No regulatory or internal limit for the loan-to-deposit ratio is defined; compare with the organisation's own limit.",
      "Loans and deposits must be balances as of the same date; other funding sources are not included.",
    ],
    variables: { totalLoans: "Total loans", totalDeposits: "Total deposits", outflowPct: "Deposit outflow (scenario assumption)" },
    results: {
      "Mevcut kredi/mevduat oranı": "Current loan-to-deposit ratio",
      "Mevduat çıkışı tutarı": "Deposit outflow amount",
      "Çıkış sonrası kredi/mevduat oranı": "Loan-to-deposit ratio after outflow",
    },
  },
  compute: (v) => {
    const outflow = (v.totalDeposits * v.outflowPct) / 100;
    return [
      { label: "Mevcut kredi/mevduat oranı", value: round1(safeDiv(v.totalLoans, v.totalDeposits) * 100), unit: "%" },
      { label: "Mevduat çıkışı tutarı", value: Math.round(outflow), unit: "TL" },
      { label: "Çıkış sonrası kredi/mevduat oranı", value: round1(safeDiv(v.totalLoans, v.totalDeposits - outflow) * 100), unit: "%" },
    ];
  },
};

const HEALTH_BED_CAPACITY: ScenarioTemplate = {
  id: "bed-capacity",
  label: "Yatak kapasitesi ve talep değişimi",
  description:
    "Dolu ve kullanılabilir yatak-günden mevcut doluluğu; yatış talebi değişimi varsayımıyla talep/kapasite oranını ve karşılanamayan yatak-günü hesaplar.",
  variables: [
    { id: "occupiedBedDays", label: "Dolu yatak-gün", unit: "yatak-gün", value: 0, min: 0, max: 100_000_000, step: 1, kpiAliases: ["Dolu yatak-gün", "occupied_bed_days"], requiresData: true },
    { id: "availableBedDays", label: "Kullanılabilir yatak-gün", unit: "yatak-gün", value: 0, min: 0, max: 100_000_000, step: 1, kpiAliases: ["Kullanılabilir yatak-gün", "available_bed_days"], requiresData: true, positive: true },
    { id: "demandChangePct", label: "Yatış talebi değişimi (senaryo varsayımı)", unit: "%", value: 0, min: -90, max: 300, step: 0.5, requiresData: true },
  ],
  formulaText:
    "doluluk = dolu ÷ kullanılabilir × 100 · senaryo dolu = dolu × (1 + değişim% ÷ 100) · talep/kapasite = senaryo dolu ÷ kullanılabilir × 100 · karşılanamayan = max(0, senaryo dolu − kullanılabilir)",
  limitations: [
    "Dolu ve kullanılabilir yatak-gün aynı dönem ve aynı birim için olmalıdır; dolu yatak-gün kullanılabiliri aşarsa senaryo çalışmaz.",
    "Talep değişimi kullanıcının senaryo varsayımıdır; yatış süresi ve servis/branş dağılımı sabit varsayılır.",
    "Hedef doluluk oranı tanımlı değildir; sonuç kurumun kendi kapasite planıyla karşılaştırılmalıdır.",
  ],
  en: {
    label: "Bed capacity and demand change",
    description:
      "Calculates current occupancy from occupied and available bed-days, and the demand-to-capacity ratio and unmet bed-days under an admission demand change assumption.",
    formulaText:
      "occupancy = occupied ÷ available × 100 · scenario occupied = occupied × (1 + change% ÷ 100) · demand/capacity = scenario occupied ÷ available × 100 · unmet = max(0, scenario occupied − available)",
    limitations: [
      "Occupied and available bed-days must be for the same period and unit; if occupied bed-days exceed available bed-days the scenario does not run.",
      "The demand change is the user's scenario assumption; length of stay and ward/specialty mix are assumed constant.",
      "No target occupancy is defined; compare the result with the organisation's own capacity plan.",
    ],
    variables: {
      occupiedBedDays: "Occupied bed-days",
      availableBedDays: "Available bed-days",
      demandChangePct: "Admission demand change (scenario assumption)",
    },
    results: {
      "Mevcut yatak doluluk oranı": "Current bed occupancy",
      "Senaryo dolu yatak-gün": "Scenario occupied bed-days",
      "Senaryo talep/kapasite oranı": "Scenario demand-to-capacity ratio",
      "Karşılanamayan yatak-gün": "Unmet bed-days",
    },
  },
  validate: (v) =>
    v.occupiedBedDays > v.availableBedDays
      ? [{ variableIds: ["occupiedBedDays", "availableBedDays"], reason: "inconsistent" }]
      : [],
  compute: (v) => {
    const projected = v.occupiedBedDays * (1 + v.demandChangePct / 100);
    return [
      { label: "Mevcut yatak doluluk oranı", value: round1(safeDiv(v.occupiedBedDays, v.availableBedDays) * 100), unit: "%" },
      { label: "Senaryo dolu yatak-gün", value: Math.round(projected), unit: "yatak-gün" },
      { label: "Senaryo talep/kapasite oranı", value: round1(safeDiv(projected, v.availableBedDays) * 100), unit: "%" },
      { label: "Karşılanamayan yatak-gün", value: Math.round(Math.max(0, projected - v.availableBedDays)), unit: "yatak-gün" },
    ];
  },
};

const TEMPLATES: Partial<Record<SectorId, ScenarioTemplate[]>> = {
  food: [FOOD_UNSOLD_WASTE, FOOD_OVEN_CAPACITY, FOOD_RAW_MATERIAL_COST, GENERIC_CAPACITY],
  aviation: [AVIATION_TURNAROUND, GENERIC_CAPACITY],
  manufacturing: [MANUFACTURING_DOWNTIME, GENERIC_CAPACITY],
  logistics: [LOGISTICS_ETA, GENERIC_CAPACITY],
  agri: [AGRI_IRRIGATION_COST, AGRI_POST_HARVEST_LOSS, GENERIC_CAPACITY],
  customerops: [CX_TICKET_BACKLOG, GENERIC_CAPACITY],
  energy: [ENERGY_GENERATION_OUTPUT, ENERGY_NETWORK_LOSS, GENERIC_CAPACITY],
  retail: [RETAIL_INVENTORY_COVER, GENERIC_CAPACITY],
  finance: [FINANCE_PROVISION_GAP, FINANCE_DEPOSIT_OUTFLOW, GENERIC_CAPACITY],
  health: [HEALTH_BED_CAPACITY, GENERIC_CAPACITY],
};

/**
 * Çözümlenmiş girdilerin geçerliliği: `positive` değişken ≤ 0 → zero_denominator;
 * şablon `validate` sorunları → inconsistent. Boş liste: senaryo çalışabilir.
 */
export function scenarioInputIssues(
  template: ScenarioTemplate,
  inputs: Record<string, number>
): { id: string; reason: "zero_denominator" | "inconsistent" }[] {
  const issues: { id: string; reason: "zero_denominator" | "inconsistent" }[] = [];
  for (const v of template.variables) {
    if (v.positive && !(inputs[v.id] > 0)) issues.push({ id: v.id, reason: "zero_denominator" });
  }
  if (issues.length > 0) return issues;
  for (const issue of template.validate?.(inputs) ?? []) {
    for (const id of issue.variableIds) issues.push({ id, reason: issue.reason });
  }
  return issues;
}

export function getTemplates(sectorId: SectorId): ScenarioTemplate[] {
  return TEMPLATES[sectorId] ?? [GENERIC_CAPACITY];
}

export function getTemplate(sectorId: SectorId, templateId: string): ScenarioTemplate | undefined {
  return getTemplates(sectorId).find((t) => t.id === templateId);
}

export interface ScenarioRun {
  name: string;
  inputs: Record<string, number>;
  results: { label: string; value: number; unit: string }[];
}

/**
 * Karşılaştırmalı senaryo seti: taban (kullanıcının girdiği değerler),
 * iyimser (-%30), kötümser (+%50). Çarpanlar sabittir ve çıktıda gösterilir —
 * gizli varsayım bırakılmaz.
 */
export function runComparison(
  template: ScenarioTemplate,
  inputs: Record<string, number>
): { runs: ScenarioRun[]; sensitivity: { variable: string; effect: string }[] } {
  const scale = (factor: number): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const v of template.variables) {
      const raw = (inputs[v.id] ?? v.value) * factor;
      out[v.id] = Math.max(v.min, Math.min(v.max, Math.round(raw * 100) / 100));
    }
    return out;
  };

  const base = { ...Object.fromEntries(template.variables.map((v) => [v.id, inputs[v.id] ?? v.value])) };
  const runs: ScenarioRun[] = [
    { name: "Taban", inputs: base, results: template.compute(base) },
    { name: "İyimser (−%30)", inputs: scale(0.7), results: template.compute(scale(0.7)) },
    { name: "Kötümser (+%50)", inputs: scale(1.5), results: template.compute(scale(1.5)) },
  ];

  // Duyarlılık: her değişken tek başına %10 artırıldığında toplam nasıl değişir
  const totalOf = (r: { label: string; value: number }[]) => r[r.length - 1]?.value ?? 0;
  const baseTotal = totalOf(runs[0].results);
  const sensitivity = template.variables.map((v) => {
    const bumped = { ...base, [v.id]: Math.min(v.max, (base[v.id] ?? v.value) * 1.1) };
    const delta = totalOf(template.compute(bumped)) - baseTotal;
    const pct = baseTotal !== 0 ? Math.round((delta / baseTotal) * 1000) / 10 : 0;
    return {
      variable: v.label,
      effect: `%10 artış → toplamda ${pct >= 0 ? "+" : ""}${pct}% (${Math.round(delta)} ${runs[0].results[runs[0].results.length - 1]?.unit ?? ""})`,
    };
  });

  return { runs, sensitivity };
}
