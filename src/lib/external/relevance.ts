import { getDb, migrate } from "@/lib/db/client";
import { NACE_BY_CODE } from "@/lib/sector-intel/nace";
import type { ExternalEvidenceLevel } from "./types";

/**
 * Dış gelişmelerin kurumla ilgisi: kurumun sektörü (NACE bölümü harfleri), kurumun tanımladığı lokasyon/bölge/ülkeler.
 * İlgililik YAKLAŞIK ve açıklanabilirdir (kural tabanlı); bir tahmin değildir ve sayısal modele GİRMEZ.
 */

/** Ürün sektörü → NACE bölümleri. */
const PRODUCT_SECTOR_TO_NACE: Record<string, string[]> = {
  agri: ["A"],
  manufacturing: ["C"],
  energy: ["D", "B"],
  retail: ["G"],
  logistics: ["H"],
  aviation: ["H"],
  finance: ["K"],
  health: ["Q"],
  customerops: ["N", "J"],
  other: [],
};

export interface OrgExternalProfile {
  /** NACE bölüm harfleri (ör. A, C, H). Boşsa kurumun sektörü bilinmiyor/genel. */
  sections: string[];
  productSector: string | null;
  naceCode: string | null;
}

export async function getOrgExternalProfile(orgId: string): Promise<OrgExternalProfile> {
  await migrate();
  const db = getDb();
  const focus = await db.query<{ nace_code: string }>("SELECT nace_code FROM sector_focus WHERE org_id = $1", [orgId]);
  const org = await db.query<{ sector_id: string }>("SELECT sector_id FROM organizations WHERE id = $1", [orgId]);
  const sections = new Set<string>();
  const naceCode = focus.rows[0]?.nace_code ?? null;
  if (naceCode) {
    const node = NACE_BY_CODE.get(naceCode);
    if (node) sections.add(node.section);
    for (const ref of node?.naceRefs ?? []) {
      const refNode = NACE_BY_CODE.get(ref.slice(0, 2));
      if (refNode) sections.add(refNode.section);
    }
  }
  const productSector = org.rows[0]?.sector_id ?? null;
  for (const s of PRODUCT_SECTOR_TO_NACE[productSector ?? "other"] ?? []) sections.add(s);
  return { sections: [...sections].sort(), productSector, naceCode };
}

export interface NewsCategory {
  id: string;
  labelTr: string;
  /** GDELT DOC sorgusu (İngilizce anahtar kelime; GDELT çok dilli haberleri çevirerek de eşler). */
  query: string;
  /** Başlıkta bu kelimelerden biri geçerse kategori eşleşmesi "başlıkla doğrulanmış" sayılır. */
  keywords: string[];
  /** İlgili NACE bölümleri. */
  sections: string[];
  baseRelevance: number;
  scenarioHint: string;
}

/** Takip edilen olay kategorileri (jeopolitik / tedarik zinciri). */
export const NEWS_CATEGORIES: NewsCategory[] = [
  { id: "armed_conflict", labelTr: "Savaş ve silahlı çatışma", query: '(war OR "armed conflict" OR airstrike OR shelling OR invasion)', keywords: ["war", "conflict", "airstrike", "shelling", "invasion", "offensive"], sections: ["H", "D", "K", "C", "B"], baseRelevance: 0.7, scenarioHint: "Tedarik süresi ve navlun/sigorta maliyeti artışı senaryosunu Senaryo Laboratuvarı'nda deneyin." },
  { id: "military_activity", labelTr: "Askerî hareketlilik ve saldırılar", query: '("military buildup" OR "troop deployment" OR "missile strike" OR "drone attack" OR "naval exercise")', keywords: ["military", "troop", "missile", "drone", "naval"], sections: ["H", "D", "C"], baseRelevance: 0.6, scenarioHint: "Rota/depo alternatifi ve stok kapsama günü senaryosunu değerlendirin." },
  { id: "ceasefire_peace", labelTr: "Ateşkes ve barış görüşmeleri", query: '(ceasefire OR "peace talks" OR "peace deal" OR truce)', keywords: ["ceasefire", "peace", "truce"], sections: ["H", "D", "K", "C"], baseRelevance: 0.5, scenarioHint: "Olumlu gelişme belirsizdir; mevcut risk varsayımlarını yeniden gözden geçirin, otomatik gevşetmeyin." },
  { id: "sanctions_embargo", labelTr: "Yaptırım ve ambargo", query: "(sanctions OR embargo OR \"export ban\" OR \"import ban\" OR blacklist)", keywords: ["sanction", "embargo", "ban", "blacklist"], sections: ["K", "C", "G", "H", "D"], baseRelevance: 0.75, scenarioHint: "İthalat/ihracat ve ödeme riski (karşı taraf, bankacılık kanalı) senaryosunu değerlendirin." },
  { id: "border_closure", labelTr: "Sınır kapanması", query: '("border closure" OR "border crossing closed" OR "closes border" OR "border blockade")', keywords: ["border"], sections: ["H", "G", "C", "A"], baseRelevance: 0.65, scenarioHint: "Teslimat güvenilirliği ve alternatif geçiş senaryosunu değerlendirin." },
  { id: "trade_route_disruption", labelTr: "Liman, boğaz ve ticaret yolu kesintisi", query: '("port closure" OR "strait" OR "shipping disruption" OR "Red Sea" OR "Suez Canal" OR "Black Sea" OR "container shipping")', keywords: ["port", "strait", "shipping", "red sea", "suez", "black sea", "canal"], sections: ["H", "C", "G", "D", "A"], baseRelevance: 0.8, scenarioHint: "Navlun maliyeti ve teslim süresi artışı senaryosunu Senaryo Laboratuvarı'nda deneyin." },
  { id: "energy_supply", labelTr: "Enerji ve petrol arzı riski", query: '("oil supply" OR "gas supply" OR pipeline OR "energy crisis" OR "oil price" OR refinery)', keywords: ["oil", "gas", "pipeline", "energy", "refinery"], sections: ["D", "C", "H", "A", "B"], baseRelevance: 0.8, scenarioHint: "Enerji/akaryakıt maliyet artışının fiyata yansıtılması senaryosunu değerlendirin." },
  { id: "terror_security", labelTr: "Terör ve güvenlik olayı", query: '(terrorism OR "terror attack" OR bombing OR "security incident")', keywords: ["terror", "attack", "bomb", "security"], sections: ["H", "I", "G", "K"], baseRelevance: 0.5, scenarioHint: "Lokasyon/tesis güvenliği ve sigorta kapsamını gözden geçirin." },
  { id: "cyber_attack", labelTr: "Siber saldırı", query: '("cyber attack" OR ransomware OR "data breach" OR hacking)', keywords: ["cyber", "ransomware", "breach", "hack"], sections: ["K", "Q", "G", "C", "J", "H"], baseRelevance: 0.6, scenarioHint: "Yedekleme/erişim kontrolü ve iş sürekliliği planını gözden geçirin." },
  { id: "disaster_supply_chain", labelTr: "Doğal afet ve tedarik zinciri kesintisi", query: '(earthquake OR flood OR wildfire OR hurricane OR "supply chain disruption" OR drought)', keywords: ["earthquake", "flood", "wildfire", "hurricane", "supply chain", "drought"], sections: ["A", "H", "C", "F", "D"], baseRelevance: 0.65, scenarioHint: "Tedarikçi yoğunlaşması ve stok kapsama günü senaryosunu değerlendirin." },
];

export const NEWS_CATEGORY_BY_ID = new Map(NEWS_CATEGORIES.map((c) => [c.id, c]));

/** Olay coğrafyası sözlüğü: başlıktaki anahtar kelimelerden ÇIKARIM (yayıncı ülkesi olay yeri sayılmaz). */
const PLACES: { label: string; aliases: string[] }[] = [
  { label: "Türkiye", aliases: ["turkey", "türkiye", "turkiye", "turkish", "ankara", "istanbul"] },
  { label: "Ukrayna", aliases: ["ukraine", "ukrainian", "ukrayna", "kyiv", "kiev", "kharkiv", "odesa", "odessa"] },
  { label: "Rusya", aliases: ["russia", "russian", "rusya", "moscow", "kremlin"] },
  { label: "İsrail", aliases: ["israel", "israeli", "israil", "tel aviv"] },
  { label: "Gazze / Filistin", aliases: ["gaza", "palestine", "palestinian", "west bank", "gazze", "filistin"] },
  { label: "Lübnan", aliases: ["lebanon", "lebanese", "beirut", "hezbollah", "lübnan"] },
  { label: "İran", aliases: ["iran", "iranian", "tehran"] },
  { label: "Irak", aliases: ["iraq", "iraqi", "baghdad", "irak"] },
  { label: "Suriye", aliases: ["syria", "syrian", "damascus", "suriye"] },
  { label: "Yemen / Husiler", aliases: ["yemen", "houthi", "houthis"] },
  { label: "Suudi Arabistan", aliases: ["saudi", "riyadh"] },
  { label: "Mısır", aliases: ["egypt", "egyptian", "cairo", "mısır"] },
  { label: "Libya", aliases: ["libya", "libyan", "tripoli"] },
  { label: "Sudan", aliases: ["sudan", "khartoum"] },
  { label: "Azerbaycan / Ermenistan", aliases: ["azerbaijan", "armenia", "karabakh", "azerbaycan", "ermenistan"] },
  { label: "Gürcistan", aliases: ["tbilisi"] },
  { label: "Çin", aliases: ["china", "chinese", "beijing", "çin"] },
  { label: "Tayvan", aliases: ["taiwan", "taipei", "tayvan"] },
  { label: "Kuzey Kore", aliases: ["north korea", "pyongyang"] },
  { label: "Güney Kore", aliases: ["south korea", "seoul"] },
  { label: "Hindistan", aliases: ["india", "indian", "new delhi", "hindistan"] },
  { label: "Pakistan", aliases: ["pakistan", "islamabad"] },
  { label: "Afganistan", aliases: ["afghanistan", "kabul", "taliban"] },
  { label: "ABD", aliases: ["united states", "washington", "u.s.", "american", "abd"] },
  { label: "Avrupa Birliği", aliases: ["european union", "brussels", " eu "] },
  { label: "Almanya", aliases: ["germany", "german", "berlin", "almanya"] },
  { label: "Fransa", aliases: ["france", "french", "paris", "fransa"] },
  { label: "Birleşik Krallık", aliases: ["britain", "british", "united kingdom", "london"] },
  { label: "Polonya / Baltık", aliases: ["poland", "polish", "lithuania", "latvia", "estonia", "baltic"] },
  { label: "Kızıldeniz", aliases: ["red sea", "kızıldeniz", "bab el-mandeb", "bab al-mandab"] },
  { label: "Süveyş Kanalı", aliases: ["suez", "süveyş"] },
  { label: "Karadeniz", aliases: ["black sea", "karadeniz"] },
  { label: "Hürmüz Boğazı", aliases: ["hormuz", "hürmüz"] },
  { label: "İstanbul/Çanakkale Boğazları", aliases: ["bosphorus", "bosporus", "dardanelles", "turkish straits", "boğaz"] },
  { label: "Panama Kanalı", aliases: ["panama canal"] },
  { label: "Malakka Boğazı", aliases: ["malacca"] },
  { label: "Doğu Akdeniz", aliases: ["eastern mediterranean", "doğu akdeniz"] },
  { label: "Venezuela", aliases: ["venezuela"] },
  { label: "Brezilya", aliases: ["brazil", "brasil"] },
  { label: "Nijerya", aliases: ["nigeria"] },
  { label: "Etiyopya", aliases: ["ethiopia"] },
  { label: "Myanmar", aliases: ["myanmar", "burma"] },
  { label: "Japonya", aliases: ["japan", "japanese", "tokyo"] },
];

export interface GeoGuess {
  places: string[];
  basis: "title_keyword" | "unknown";
}

/** Başlıktan olay coğrafyası çıkarımı. Eşleşme yoksa "unknown" (yayıncı ülkesi kullanılmaz). */
export function guessEventGeography(title: string): GeoGuess {
  const hay = ` ${title.toLocaleLowerCase("tr-TR")} `;
  const found: string[] = [];
  for (const p of PLACES) {
    if (p.aliases.some((a) => new RegExp(`(^|[^\\p{L}])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").trim()}([^\\p{L}]|$)`, "iu").test(hay))) found.push(p.label);
  }
  return found.length > 0 ? { places: found.slice(0, 4), basis: "title_keyword" } : { places: [], basis: "unknown" };
}

export function recencyFactor(observedAtMs: number, nowMs: number, windowHours: number): number {
  const ageH = Math.max(0, (nowMs - observedAtMs) / 3_600_000);
  return Math.max(0, 1 - Math.min(ageH / windowHours, 1) * 0.5);
}

export function sectorOverlap(sections: string[], orgSections: string[]): number {
  if (orgSections.length === 0) return 0.5; // sektör bilinmiyor → nötr
  return sections.some((s) => orgSections.includes(s)) ? 1 : 0.35;
}

export const EVIDENCE_DISCLAIMERS: Record<ExternalEvidenceLevel, string> = {
  unverified_headline: "Otomatik taranmış, DOĞRULANMAMIŞ haber başlığı. Olay coğrafyası başlıktan çıkarımdır ve kesin olmayabilir. Tek başına karar kaynağı değildir.",
  forecast: "Hava durumu bir TAHMİNDİR (ölçüm değil). Güvenlik açısından tek başına karar kaynağı olamaz; resmî uyarıları ve yerel koşulları esas alın.",
  official_alert: "Sağlayıcının ilettiği hava uyarısıdır; resmî makam uyarılarıyla karşılaştırın. Tek başına karar kaynağı değildir.",
  official_statistic: "Resmî istatistiktir ancak YILLIK/dönemseldir; günlük veya gerçek zamanlı veri değildir ve gözlem dönemi geçmiştir.",
  official_record: "Resmî kayıttır (ör. açık kataloğu, mevzuat, ihale ilanı). Kurumunuza etkisi ABYS'nin kural tabanlı eşleştirmesidir; uzman doğrulaması gerekir.",
  observation: "Sağlayıcının ölçtüğü gözlemdir (ör. deprem büyüklüğü). İlk değerler revize edilebilir; etki değerlendirmesi ABYS çıkarımıdır.",
};
