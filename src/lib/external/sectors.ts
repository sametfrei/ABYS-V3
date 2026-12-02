import { NACE_BY_CODE } from "@/lib/sector-intel/nace";

/**
 * Sektör etki haritası. ABYS'nin NACE altyapısının üzerine kurulu, GENİŞLETİLEBİLİR bir sektör listesi:
 * yeni sektör = bu listeye bir kayıt (NACE bölüm/bölümleri ile). Dış sinyal kategorileri sektörlere
 * maliyet/talep/arz/operasyon/regülasyon/finans kanallarıyla eşlenir. Kurallar açıklanabilirdir; sayısal tahmin değildir.
 */

export interface SectorDef {
  id: string;
  labelTr: string;
  labelEn: string;
  /** NACE bölüm harfleri (A, C, …). */
  sections: string[];
  /** NACE iki haneli bölümler (01, 29, …) veya sınıf önekleri (25.4, 30.3). */
  divisions: string[];
  /** Üst grup (ör. "manufacturing"): genel imalat kurumu alt imalat sektörleriyle kısmen eşleşir. */
  group?: string;
}

export const SECTORS: SectorDef[] = [
  { id: "agriculture", labelTr: "Tarım ve hayvancılık", labelEn: "Agriculture and livestock", sections: ["A"], divisions: ["01", "02", "03"] },
  { id: "manufacturing_general", labelTr: "İmalat (genel)", labelEn: "Manufacturing (general)", sections: ["C"], divisions: [], group: "manufacturing" },
  { group: "manufacturing", id: "food_beverage", labelTr: "Gıda ve içecek", labelEn: "Food and beverage", sections: [], divisions: ["10", "11", "12"] },
  { id: "energy", labelTr: "Enerji (elektrik, gaz, buhar)", labelEn: "Energy utilities", sections: ["D"], divisions: ["35"] },
  { id: "oil_gas", labelTr: "Petrol ve doğal gaz", labelEn: "Oil and gas", sections: [], divisions: ["06", "09", "19", "35.2"] },
  { group: "manufacturing", id: "defense", labelTr: "Savunma", labelEn: "Defence", sections: [], divisions: ["25.4", "30.4", "84.22"] },
  { id: "aviation", labelTr: "Havacılık", labelEn: "Aviation and aerospace", sections: [], divisions: ["30.3", "33.16", "51", "52.23"] },
  { group: "manufacturing", id: "automotive", labelTr: "Otomotiv", labelEn: "Automotive", sections: [], divisions: ["29", "45"] },
  { group: "manufacturing", id: "machinery", labelTr: "Makine ve ekipman", labelEn: "Machinery and equipment", sections: [], divisions: ["27", "28", "33"] },
  { group: "manufacturing", id: "chemicals", labelTr: "Kimya", labelEn: "Chemicals", sections: [], divisions: ["20", "22"] },
  { id: "construction_realestate", labelTr: "İnşaat ve gayrimenkul", labelEn: "Construction and real estate", sections: ["F", "L"], divisions: ["23", "41", "42", "43", "68"] },
  { id: "logistics", labelTr: "Lojistik ve taşımacılık", labelEn: "Logistics and transport", sections: ["H"], divisions: ["49", "50", "51", "52", "53"] },
  { id: "finance_insurance", labelTr: "Finans ve sigorta", labelEn: "Finance and insurance", sections: ["K"], divisions: ["64", "65", "66"] },
  { id: "retail_consumer", labelTr: "Perakende ve tüketim", labelEn: "Retail and consumer", sections: ["G"], divisions: ["46", "47"] },
  { id: "health_pharma", labelTr: "Sağlık ve ilaç", labelEn: "Health and pharmaceuticals", sections: ["Q"], divisions: ["21", "32.5", "86"] },
  { id: "tech_telecom", labelTr: "Teknoloji ve telekomünikasyon", labelEn: "Technology and telecom", sections: ["J"], divisions: ["26", "58", "61", "62", "63"] },
  { group: "manufacturing", id: "mining_metals", labelTr: "Madencilik ve metal", labelEn: "Mining and metals", sections: ["B"], divisions: ["05", "07", "08", "24", "25"] },
  { id: "tourism", labelTr: "Turizm", labelEn: "Tourism", sections: ["I"], divisions: ["55", "56", "79"] },
  { group: "manufacturing", id: "textile", labelTr: "Tekstil", labelEn: "Textile and apparel", sections: [], divisions: ["13", "14", "15"] },
  { id: "public_infrastructure", labelTr: "Kamu ve altyapı", labelEn: "Public sector and infrastructure", sections: ["O", "E"], divisions: ["36", "37", "38", "42", "84"] },
];

export const SECTOR_BY_ID = new Map(SECTORS.map((s) => [s.id, s]));

/** NACE kodu (bölüm harfi, iki haneli bölüm veya sınıf) → ABYS sektörleri. */
export function sectorsForNace(code: string): string[] {
  const c = code.trim().toUpperCase();
  if (!c) return [];
  const out = new Set<string>();
  for (const s of SECTORS) {
    if (/^[A-U]$/.test(c) && s.sections.includes(c)) out.add(s.id);
    if (/^\d/.test(c) && s.divisions.some((d) => c === d || c.startsWith(`${d}.`) || c.startsWith(d) && d.includes("."))) out.add(s.id);
  }
  return [...out];
}

/** Kurumun NACE odağından (ve odak alt sektörünün NACE referanslarından) sektörler. */
export function sectorsForOrgNace(naceCode: string | null, sections: string[]): string[] {
  const out = new Set<string>();
  if (naceCode) {
    for (const id of sectorsForNace(naceCode)) out.add(id);
    const node = NACE_BY_CODE.get(naceCode);
    for (const ref of node?.naceRefs ?? []) for (const id of sectorsForNace(ref)) out.add(id);
  }
  // Yalnızca bölüm biliniyorsa bölüm eşlemesi (genel).
  if (out.size === 0) for (const sec of sections) for (const id of sectorsForNace(sec)) out.add(id);
  return [...out];
}

/** TED CPV ana grupları (ilk iki hane) → sektör. Kamu ihaleleri FIRSAT sinyalidir. */
export const CPV_SECTORS: Record<string, string[]> = {
  "03": ["agriculture"], "09": ["oil_gas", "energy"], "14": ["mining_metals"], "15": ["food_beverage"], "18": ["textile"],
  "19": ["textile", "chemicals"], "24": ["chemicals"], "30": ["tech_telecom"], "31": ["machinery", "energy"], "32": ["tech_telecom"],
  "33": ["health_pharma"], "34": ["automotive", "aviation", "logistics"], "35": ["defense"], "38": ["machinery", "tech_telecom"],
  "39": ["retail_consumer"], "42": ["machinery"], "43": ["machinery", "mining_metals"], "44": ["construction_realestate", "mining_metals"],
  "45": ["construction_realestate", "public_infrastructure"], "48": ["tech_telecom"], "50": ["machinery"], "51": ["machinery"],
  "55": ["tourism"], "60": ["logistics"], "63": ["logistics"], "64": ["tech_telecom", "logistics"], "65": ["energy", "public_infrastructure"],
  "66": ["finance_insurance"], "70": ["construction_realestate"], "71": ["construction_realestate", "public_infrastructure"],
  "72": ["tech_telecom"], "73": ["tech_telecom"], "77": ["agriculture"], "79": ["retail_consumer"], "85": ["health_pharma"],
  "90": ["public_infrastructure"],
};

export function sectorsForCpv(cpv: string): string[] {
  return CPV_SECTORS[cpv.replace(/\D/g, "").slice(0, 2)] ?? [];
}

/** Ortak olay kategorileri (tüm sağlayıcılar bu kümeye eşlenir). */
export const EVENT_CATEGORIES = [
  "armed_conflict", "military_activity", "ceasefire_peace", "sanctions_embargo", "border_closure", "trade_route_disruption",
  "energy_supply", "energy_price", "terror_security", "cyber_vulnerability", "cyber_attack", "natural_disaster_earthquake",
  "natural_disaster_storm", "natural_disaster_flood", "wildfire", "drought_heat", "volcano", "weather_risk",
  "agri_production", "commodity_price", "trade_flow", "trade_policy", "industrial_production", "producer_prices",
  "inflation", "growth", "labour_market", "public_procurement", "regulation", "disaster_supply_chain", "other",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export type ImpactChannel = "cost" | "demand" | "supply" | "operations" | "regulatory" | "financial" | "safety";
export type ImpactDirection = "risk" | "opportunity" | "mixed" | "unknown";

export interface SectorImpact {
  sector: string;
  channels: ImpactChannel[];
  direction: ImpactDirection;
  note: string;
}

const I = (sector: string, channels: ImpactChannel[], direction: ImpactDirection, note: string): SectorImpact => ({ sector, channels, direction, note });

/** Kategori → sektör etkileri (genel kural; kuruma özgü ilgililik ayrıca hesaplanır). */
export const CATEGORY_IMPACTS: Partial<Record<EventCategory, SectorImpact[]>> = {
  armed_conflict: [I("defense", ["demand"], "mixed", "Savunma talebi artabilir; ihracat kısıtları ve itibar riski"), I("aviation", ["operations", "cost"], "risk", "Hava sahası kapanışı, rota uzaması, sigorta"), I("logistics", ["operations", "cost"], "risk", "Rota sapması, navlun ve sigorta primi"), I("energy", ["cost", "supply"], "risk", "Enerji arzı ve fiyat oynaklığı"), I("finance_insurance", ["financial"], "risk", "Kur, kredi ve hasar riski"), I("tourism", ["demand"], "risk", "Bölgesel talep düşüşü")],
  military_activity: [I("defense", ["demand"], "mixed", "Bölgesel gerilim talebi etkileyebilir"), I("aviation", ["operations"], "risk", "Uçuş koridoru kısıtları"), I("logistics", ["operations"], "risk", "Geçiş kısıtları")],
  ceasefire_peace: [I("logistics", ["operations"], "opportunity", "Rotaların yeniden açılması"), I("construction_realestate", ["demand"], "opportunity", "Yeniden yapılanma talebi"), I("tourism", ["demand"], "opportunity", "Talebin toparlanması")],
  sanctions_embargo: [I("finance_insurance", ["financial", "regulatory"], "risk", "Ödeme kanalı ve uyum riski"), I("logistics", ["operations", "regulatory"], "risk", "Gümrük ve taşıma kısıtı"), I("machinery", ["supply", "regulatory"], "risk", "Çift kullanımlı ürün ihracat kısıtı"), I("oil_gas", ["supply", "cost"], "risk", "Arz ve fiyat şoku"), I("automotive", ["supply"], "risk", "Parça ve pazar erişimi")],
  border_closure: [I("logistics", ["operations", "cost"], "risk", "Kara yolu gecikmesi"), I("retail_consumer", ["supply"], "risk", "Stok ve teslim süresi"), I("food_beverage", ["supply"], "risk", "Bozulabilir ürün kaybı")],
  trade_route_disruption: [I("logistics", ["operations", "cost"], "risk", "Teslim süresi ve navlun artışı"), I("retail_consumer", ["supply", "cost"], "risk", "Stok tükenmesi"), I("automotive", ["supply"], "risk", "Tam zamanında üretim aksaması"), I("chemicals", ["supply"], "risk", "Hammadde gecikmesi"), I("oil_gas", ["supply", "cost"], "risk", "Tanker rotası ve fiyat")],
  energy_supply: [I("energy", ["supply", "cost"], "risk", "Arz güvenliği"), I("chemicals", ["cost"], "risk", "Enerji yoğun üretim maliyeti"), I("mining_metals", ["cost"], "risk", "Enerji yoğun üretim"), I("textile", ["cost"], "risk", "Enerji maliyeti"), I("food_beverage", ["cost"], "risk", "Üretim ve soğuk zincir maliyeti")],
  energy_price: [I("aviation", ["cost"], "risk", "Jet yakıtı en büyük maliyet kalemlerinden"), I("logistics", ["cost"], "risk", "Dizel/akaryakıt maliyeti"), I("chemicals", ["cost"], "risk", "Hammadde/enerji maliyeti"), I("agriculture", ["cost"], "risk", "Yakıt ve gübre maliyeti"), I("oil_gas", ["demand", "financial"], "opportunity", "Üretici gelirleri artabilir"), I("mining_metals", ["cost"], "risk", "Enerji yoğun süreç")],
  terror_security: [I("tourism", ["demand", "safety"], "risk", "Seyahat talebi ve güvenlik"), I("aviation", ["operations", "safety"], "risk", "Güvenlik önlemleri"), I("retail_consumer", ["safety", "demand"], "risk", "Mağaza trafiği")],
  cyber_vulnerability: [I("tech_telecom", ["operations", "regulatory"], "risk", "Aktif istismar edilen açıklar"), I("finance_insurance", ["operations", "regulatory"], "risk", "Uyum ve kesinti riski"), I("health_pharma", ["operations", "safety"], "risk", "Kritik sistem kesintisi"), I("energy", ["operations", "safety"], "risk", "OT/SCADA riski"), I("public_infrastructure", ["operations"], "risk", "Kamu hizmeti kesintisi")],
  cyber_attack: [I("tech_telecom", ["operations"], "risk", "Hizmet kesintisi"), I("logistics", ["operations"], "risk", "Liman/operatör sistemleri"), I("finance_insurance", ["operations", "financial"], "risk", "Dolandırıcılık ve kesinti")],
  natural_disaster_earthquake: [I("construction_realestate", ["demand", "operations"], "mixed", "Hasar, yeniden yapım talebi"), I("logistics", ["operations"], "risk", "Altyapı kesintisi"), I("finance_insurance", ["financial"], "risk", "Hasar ödemeleri"), I("machinery", ["supply"], "risk", "Tedarikçi tesis kesintisi"), I("public_infrastructure", ["operations"], "risk", "Altyapı hasarı")],
  natural_disaster_storm: [I("logistics", ["operations"], "risk", "Liman/havalimanı kapanışı"), I("aviation", ["operations"], "risk", "Uçuş iptalleri"), I("energy", ["operations"], "risk", "Şebeke hasarı"), I("agriculture", ["supply"], "risk", "Ürün kaybı"), I("finance_insurance", ["financial"], "risk", "Hasar")],
  natural_disaster_flood: [I("agriculture", ["supply"], "risk", "Ürün kaybı"), I("logistics", ["operations"], "risk", "Yol kapanışı"), I("construction_realestate", ["operations"], "risk", "Şantiye kesintisi"), I("retail_consumer", ["supply"], "risk", "Depo hasarı")],
  wildfire: [I("agriculture", ["supply"], "risk", "Ürün/orman kaybı"), I("tourism", ["demand", "safety"], "risk", "Bölgesel talep"), I("energy", ["operations"], "risk", "İletim hatları")],
  drought_heat: [I("agriculture", ["supply", "cost"], "risk", "Verim düşüşü"), I("food_beverage", ["cost"], "risk", "Hammadde maliyeti"), I("energy", ["supply"], "risk", "Hidroelektrik ve soğutma talebi"), I("construction_realestate", ["safety", "operations"], "risk", "Sıcakta çalışma kısıtları")],
  volcano: [I("aviation", ["operations"], "risk", "Kül bulutu, hava sahası kapanışı"), I("tourism", ["demand"], "risk", "Bölgesel talep")],
  weather_risk: [I("logistics", ["operations"], "risk", "Teslimat aksaması"), I("construction_realestate", ["operations", "safety"], "risk", "Şantiye kesintisi"), I("agriculture", ["supply"], "risk", "Ürün riski"), I("aviation", ["operations"], "risk", "Gecikme")],
  agri_production: [I("food_beverage", ["cost", "supply"], "mixed", "Hammadde arzı ve fiyatı"), I("agriculture", ["demand", "financial"], "mixed", "Üretici gelirleri"), I("retail_consumer", ["cost"], "mixed", "Gıda fiyatları")],
  commodity_price: [I("automotive", ["cost"], "risk", "Çelik/alüminyum/enerji girdisi"), I("construction_realestate", ["cost"], "risk", "Malzeme maliyeti"), I("machinery", ["cost"], "risk", "Metal girdisi"), I("mining_metals", ["demand", "financial"], "mixed", "Üretici fiyatları")],
  trade_flow: [I("logistics", ["demand"], "mixed", "Taşıma hacmi"), I("retail_consumer", ["supply"], "mixed", "İthal ürün arzı"), I("machinery", ["demand"], "mixed", "İhracat talebi")],
  trade_policy: [I("automotive", ["regulatory", "cost"], "risk", "Gümrük vergisi, anti-damping"), I("mining_metals", ["regulatory", "demand"], "mixed", "Çelik/alüminyum önlemleri"), I("chemicals", ["regulatory"], "risk", "Tarife ve kural değişikliği"), I("textile", ["regulatory", "demand"], "mixed", "Kotalar ve tercihli ticaret"), I("agriculture", ["regulatory"], "mixed", "İhracat kısıtları")],
  industrial_production: [I("machinery", ["demand"], "mixed", "Sanayi talebi"), I("automotive", ["demand"], "mixed", "Üretim döngüsü"), I("logistics", ["demand"], "mixed", "Taşıma talebi"), I("energy", ["demand"], "mixed", "Sanayi enerji tüketimi")],
  producer_prices: [I("automotive", ["cost"], "risk", "Girdi maliyeti"), I("construction_realestate", ["cost"], "risk", "Malzeme maliyeti"), I("food_beverage", ["cost"], "risk", "Girdi maliyeti"), I("retail_consumer", ["cost"], "risk", "Tedarik fiyatı")],
  inflation: [I("retail_consumer", ["demand", "cost"], "risk", "Reel talep ve maliyet"), I("construction_realestate", ["cost", "financial"], "risk", "Faiz ve maliyet"), I("finance_insurance", ["financial"], "mixed", "Faiz ortamı")],
  growth: [I("retail_consumer", ["demand"], "mixed", "Tüketim"), I("construction_realestate", ["demand"], "mixed", "Yatırım"), I("finance_insurance", ["financial"], "mixed", "Kredi talebi")],
  labour_market: [I("construction_realestate", ["cost", "supply"], "mixed", "İş gücü arzı/maliyeti"), I("retail_consumer", ["demand"], "mixed", "Hane geliri"), I("tourism", ["cost"], "mixed", "Sezonluk iş gücü")],
  public_procurement: [],
  regulation: [],
  disaster_supply_chain: [I("logistics", ["operations"], "risk", "Tedarik kesintisi"), I("automotive", ["supply"], "risk", "Parça kesintisi"), I("tech_telecom", ["supply"], "risk", "Çip/bileşen kesintisi"), I("health_pharma", ["supply"], "risk", "İlaç/hammadde")],
};

/** Bir sinyalin sektör etkileri: kategori kuralları + sağlayıcının belirttiği sektörler (ör. CPV/NACE). */
export function impactsFor(category: string, explicitSectors: string[] = [], direction?: ImpactDirection): SectorImpact[] {
  const base = CATEGORY_IMPACTS[category as EventCategory] ?? [];
  const out = [...base];
  for (const s of explicitSectors) {
    if (!SECTOR_BY_ID.has(s) || out.some((x) => x.sector === s)) continue;
    out.push(I(s, category === "public_procurement" ? ["demand"] : category === "regulation" ? ["regulatory"] : ["operations"], direction ?? (category === "public_procurement" ? "opportunity" : "unknown"), category === "public_procurement" ? "Kamu ihalesi talebi" : category === "regulation" ? "Mevzuat değişikliği" : "Sağlayıcı sektör eşlemesi"));
  }
  return out;
}

/** Eski NACE bölüm harfi listelerinden (mevcut hava/haber modülleri) sektörler. */
export function sectorsForSections(sections: string[]): string[] {
  const out = new Set<string>();
  for (const sec of sections) for (const id of sectorsForNace(sec)) out.add(id);
  return [...out];
}
