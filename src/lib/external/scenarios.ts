import { getScoredSignals, type OrgIntelContext, type ScoredSignal } from "./intelligence";
import { SECTOR_BY_ID, type ImpactChannel } from "./sectors";

/**
 * Sektör etki senaryoları. Dış sinyaller DOĞRUDAN sayısal KPI tahminine eklenmez: önce risk/fırsat sinyali, etkilenen
 * sektörler, maliyet/talep kanalları ve nitel alternatif senaryolar üretilir. Gerekli kanıt yuvaları dolmadıkça sonuç
 * üretilmez (`insufficient_data`). Bir dış faktörün sayısal tahmini değiştirmesi ancak geçmiş veride backtest ve
 * ölçülebilir başarı artışı kanıtlandığında mümkündür; şu an hiçbir senaryo backtest edilmemiştir.
 */

interface Slot {
  id: string;
  label: string;
  match: (s: ScoredSignal) => boolean;
}

interface Template {
  id: string;
  label: string;
  sectors: string[];
  channels: ImpactChannel[];
  slots: Slot[];
  /** En az bu kadar farklı yuva dolmalı. */
  minSlots: number;
  /** Bu yuvalardan en az biri dolmalı (boşsa koşul yok). */
  anyOf?: string[];
  /** Kurum maruziyeti ön koşulu (ör. yazılım envanteri). */
  precondition?: (ctx: OrgIntelContext) => string | null;
  outlook: { base: string; adverse: string; severe: string };
}

const has = (s: ScoredSignal, ...c: string[]) => s.commodities.some((x) => c.includes(x));
const head = (s: ScoredSignal, re: RegExp) => re.test(`${s.headline} ${s.summary}`);
const disaster = (s: ScoredSignal) => ["natural_disaster_earthquake", "natural_disaster_storm", "natural_disaster_flood", "wildfire", "volcano"].includes(s.category);

export const SCENARIO_TEMPLATES: Template[] = [
  {
    id: "agriculture_input", label: "Tarım: kuraklık + sıcaklık + tahıl üretimi + ihracat kısıtı → girdi maliyeti ve üretim riski",
    sectors: ["agriculture", "food_beverage"], channels: ["cost", "supply"], minSlots: 2, anyOf: ["climate", "grain"],
    slots: [
      { id: "climate", label: "Kuraklık / aşırı sıcaklık / yangın", match: (s) => ["drought_heat", "wildfire"].includes(s.category) || (s.category === "weather_risk" && s.sectors.includes("agriculture")) },
      { id: "grain", label: "Tahıl üretimi (resmî istatistik)", match: (s) => s.category === "agri_production" && has(s, "wheat", "maize", "rice", "barley") },
      { id: "export_restriction", label: "İhracat kısıtı / yaptırım / tarife", match: (s) => (s.category === "trade_policy" || s.category === "sanctions_embargo") && (has(s, "wheat", "maize", "rice", "fertiliser") || s.sectors.includes("agriculture")) },
    ],
    outlook: { base: "Girdi fiyatları mevcut seviyede; sözleşmeli alımlar korunur.", adverse: "Verim düşüşü ve kısıtlar tahıl/yem maliyetini artırır; marj baskısı.", severe: "Arz kesintisi ve ihracat yasakları birlikte: tedarik sürekliliği riski, alternatif menşe gerekir." },
  },
  {
    id: "aviation_ops", label: "Havacılık: jet yakıtı + bölgesel çatışma + hava + uçuş koridoru → operasyon ve maliyet riski",
    sectors: ["aviation", "tourism"], channels: ["cost", "operations"], minSlots: 2,
    slots: [
      { id: "jet_fuel", label: "Jet yakıtı / petrol fiyatı", match: (s) => s.category === "energy_price" && has(s, "jet_fuel", "crude_oil") },
      { id: "conflict", label: "Bölgesel çatışma / askeri hareket", match: (s) => ["armed_conflict", "military_activity"].includes(s.category) },
      { id: "weather", label: "Hava / fırtına / volkan", match: (s) => ["weather_risk", "natural_disaster_storm", "volcano"].includes(s.category) },
      { id: "corridor", label: "Uçuş koridoru / hava sahası gelişmesi", match: (s) => head(s, /airspace|flight corridor|no-fly|hava sahası|uçuş yasağı/i) || (s.category === "regulation" && s.sectors.includes("aviation")) },
    ],
    outlook: { base: "Yakıt ve rota maliyetleri planlanan aralıkta.", adverse: "Rota uzaması + yakıt artışı birim maliyeti yükseltir; gecikmeler artar.", severe: "Hava sahası kapanışları ve yakıt şoku: sefer iptali, sigorta primi ve talep düşüşü." },
  },
  {
    id: "automotive_supply", label: "Otomotiv: çelik/alüminyum/enerji fiyatı + ticaret kısıtı + üretim verisi → tedarik ve marj riski",
    sectors: ["automotive", "machinery"], channels: ["cost", "supply", "demand"], minSlots: 2,
    slots: [
      { id: "input_price", label: "Metal / enerji / üretici fiyatı", match: (s) => s.category === "producer_prices" || s.category === "commodity_price" || (s.category === "energy_price" && has(s, "natural_gas", "crude_oil", "electricity")) },
      { id: "trade_restriction", label: "Ticaret kısıtı (anti-damping, tarife, yaptırım)", match: (s) => s.category === "trade_policy" || s.category === "sanctions_embargo" },
      { id: "production", label: "Sanayi üretim verisi", match: (s) => s.category === "industrial_production" },
    ],
    outlook: { base: "Girdi maliyeti ve talep dengeli.", adverse: "Metal/enerji artışı ve tarife: marj daralması, fiyat geçişkenliği gerekir.", severe: "Kısıtlar + üretim düşüşü: parça tedarik kesintisi ve sipariş iptali." },
  },
  {
    id: "construction_cost", label: "İnşaat: malzeme maliyeti + faiz/enflasyon + iş gücü + afet → maliyet ve proje riski",
    sectors: ["construction_realestate"], channels: ["cost", "financial", "operations"], minSlots: 2,
    slots: [
      { id: "materials", label: "Çimento/çelik/üretici fiyatları", match: (s) => s.category === "producer_prices" || (s.category === "commodity_price" && has(s, "cement", "steel")) },
      { id: "macro", label: "Enflasyon / büyüme", match: (s) => s.category === "inflation" || s.category === "growth" },
      { id: "labour", label: "İş gücü göstergeleri", match: (s) => s.category === "labour_market" },
      { id: "disaster", label: "Doğal afet", match: disaster },
    ],
    outlook: { base: "Maliyet artışı sözleşme eskalasyonuyla karşılanır.", adverse: "Malzeme ve finansman maliyeti birlikte artar; proje kârlılığı düşer.", severe: "Afet + maliyet şoku: şantiye durması, iş gücü kıtlığı ve gecikme cezaları." },
  },
  {
    id: "logistics_disruption", label: "Lojistik: liman/boğaz kesintisi + afet + yakıt + ticaret hacmi → süre ve maliyet riski",
    sectors: ["logistics", "retail_consumer"], channels: ["operations", "cost"], minSlots: 2,
    slots: [
      { id: "route", label: "Liman / boğaz / sınır kesintisi", match: (s) => s.category === "trade_route_disruption" || s.category === "border_closure" },
      { id: "disaster", label: "Doğal afet", match: disaster },
      { id: "fuel", label: "Yakıt fiyatı", match: (s) => s.category === "energy_price" && has(s, "diesel", "crude_oil") },
      { id: "volume", label: "Ticaret hacmi", match: (s) => s.category === "trade_flow" },
    ],
    outlook: { base: "Teslim süreleri normal; navlun bütçe içinde.", adverse: "Rota sapması ve yakıt artışı: teslim süresi uzar, navlun yükselir.", severe: "Birden çok kesinti: stok tükenmesi, ceza ve müşteri kaybı riski." },
  },
  {
    id: "cyber_supply", label: "Siber: tedarik edilen yazılım bileşenleri + aktif istismar + kritik açık → operasyonel risk",
    sectors: ["tech_telecom", "finance_insurance", "health_pharma", "energy"], channels: ["operations", "regulatory"], minSlots: 1,
    precondition: (ctx) => (ctx.exposure.softwareComponents.length || ctx.exposure.vendors.length ? null : "Maruziyet profilinde yazılım bileşeni veya satıcı tanımlı değil"),
    slots: [
      { id: "exploited", label: "Aktif istismar edilen açık (CISA KEV) — envanterle eşleşen", match: (s) => s.provider === "cisa_kev" && s.reasons.some((r) => r.includes("envanter")) },
      { id: "critical", label: "Kritik açık (NVD) — satıcı anahtar kelimesiyle", match: (s) => s.provider === "nvd" },
      { id: "component", label: "Bileşen açığı (OSV.dev)", match: (s) => s.provider === "osv" },
    ],
    outlook: { base: "Yamalar planlı bakım penceresinde uygulanır.", adverse: "Aktif istismar: acil yama, kesinti ve uyum bildirimi gerekebilir.", severe: "İstismar + kritik bileşen: hizmet kesintisi, veri ihlali ve regülasyon cezası riski." },
  },
];

export interface ScenarioResult {
  id: string;
  label: string;
  status: "assessed" | "insufficient_data";
  orgRelevant: boolean;
  affectedSectors: { id: string; label: string }[];
  channels: ImpactChannel[];
  filledSlots: { id: string; label: string; evidence: { id: string; headline: string; evidenceLevel: string; publishedAt: string; url: string; freshness: string }[] }[];
  missing: string[];
  riskLevel: "low" | "medium" | "high" | null;
  alternatives: { name: string; description: string }[] | null;
  uncertainty: string[];
  numericForecastAffected: false;
  backtest: { status: "not_backtested"; note: string };
}

export function evaluateScenarios(signals: ScoredSignal[], ctx: OrgIntelContext): ScenarioResult[] {
  const usable = signals.filter((s) => s.freshnessStatus !== "stale" || s.frequency === "annual" || s.frequency === "monthly");
  return SCENARIO_TEMPLATES.map((t) => {
    const pre = t.precondition?.(ctx) ?? null;
    const filled = t.slots.map((slot) => ({ slot, hits: pre ? [] : usable.filter(slot.match).slice(0, 3) })).filter((x) => x.hits.length > 0);
    const filledIds = filled.map((f) => f.slot.id);
    const missing = [...(pre ? [pre] : []), ...t.slots.filter((s) => !filledIds.includes(s.id)).map((s) => s.label)];
    const enough = !pre && filled.length >= t.minSlots && (!t.anyOf || t.anyOf.some((id) => filledIds.includes(id)));
    const all = filled.flatMap((f) => f.hits);
    const unverified = all.filter((s) => s.evidenceLevel === "unverified_headline").length;
    const official = all.filter((s) => s.evidenceLevel.startsWith("official") || s.evidenceLevel === "observation").length;
    const meanScore = all.length ? all.reduce((a, s) => a + s.score, 0) / all.length : 0;
    const riskLevel: ScenarioResult["riskLevel"] = !enough ? null : filled.length >= 3 && official >= 2 && meanScore >= 0.25 ? "high" : filled.length >= 2 && meanScore >= 0.15 ? "medium" : "low";
    const uncertainty: string[] = [];
    if (unverified) uncertainty.push(`${unverified} kanıt doğrulanmamış haber başlığıdır.`);
    if (all.some((s) => s.freshnessStatus !== "fresh")) uncertainty.push("Bazı kanıtlar güncel değil (dönemsel istatistik veya eski kayıt).");
    if (all.some((s) => s.metric?.changePct !== undefined && s.metric?.changePct !== null)) uncertainty.push("Değişim oranları ABYS tarafından hesaplanmıştır (kaynak beyanı değil).");
    if (missing.length && enough) uncertainty.push(`Eksik kanıt: ${missing.join(", ")}.`);
    uncertainty.push("Senaryolar nitel ve kural tabanlıdır; olasılık veya sayısal etki değildir.");
    return {
      id: t.id, label: t.label, status: enough ? "assessed" : "insufficient_data",
      orgRelevant: t.sectors.some((s) => ctx.sectors.includes(s)) || (t.id === "cyber_supply" && !pre),
      affectedSectors: t.sectors.map((id) => ({ id, label: SECTOR_BY_ID.get(id)?.labelTr ?? id })),
      channels: t.channels,
      filledSlots: enough ? filled.map((f) => ({ id: f.slot.id, label: f.slot.label, evidence: f.hits.map((s) => ({ id: s.id, headline: s.headline, evidenceLevel: s.evidenceLevel, publishedAt: s.publishedAt, url: s.originalRef.url, freshness: s.freshnessStatus })) })) : [],
      missing,
      riskLevel,
      alternatives: enough ? [{ name: "Temel", description: t.outlook.base }, { name: "Olumsuz", description: t.outlook.adverse }, { name: "Ağır", description: t.outlook.severe }] : null,
      uncertainty: enough ? uncertainty : ["Gerekli kanıt yok: sonuç üretilmedi (veri uydurulmaz)."],
      numericForecastAffected: false,
      backtest: { status: "not_backtested", note: "Sayısal tahmine ağırlık verilmesi için geçmiş veride backtest ve ölçülebilir başarı artışı gerekir." },
    };
  });
}

export async function getOrgScenarios(orgId: string, now = new Date()): Promise<ScenarioResult[]> {
  const { signals, ctx } = await getScoredSignals(orgId, { now, limit: 500 });
  return evaluateScenarios(signals, ctx);
}
