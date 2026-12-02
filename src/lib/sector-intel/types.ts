/**
 * Sektörel İstihbarat veri modeli.
 *
 * Güvenilirlik ilkesi: her bulgu açıkça etiketlenir.
 * - "verified": en az bir kayıtlı kaynağa (sources.ts) dayanır; kaynak kanıtlanan
 *   iddiayı içerir. Kaynaksız bulgu asla "verified" olamaz (testle zorlanır).
 * - "inference": sektörün yapısından / kaynaklı bulgulardan çıkarılan analitik
 *   yorum; doğrudan kaynak iddiası değildir.
 * - "hypothesis": doğrulanması gereken hipotez (AI veya analist önerisi).
 */

export type EvidenceLevel = "verified" | "inference" | "hypothesis";

/** Kaynak önceliği (kullanıcı direktifi sırası). */
export type SourceTier =
  | 1 // Resmî ulusal istatistik / bakanlık / düzenleyici
  | 2 // Uluslararası kuruluşlar (OECD, Dünya Bankası, IMF, ILO, FAO, BM)
  | 3 // Sektörel birlik, oda, meslek kuruluşu
  | 4 // Akademik
  | 5 // Danışmanlık / sektör raporu
  | 6; // Şirket raporu / saha araştırması

export interface SourceRef {
  id: string;
  name: string;
  publisher: string;
  url: string;
  /** ISO tarih (YYYY-MM-DD, YYYY-MM veya YYYY). */
  publishedAt: string;
  /** Verinin ait olduğu yıl/dönem (yayından farklı olabilir). */
  dataPeriod: string;
  geography: string;
  tier: SourceTier;
  /** Kaynağın kanıtladığı somut iddia (sayılar kaynaktaki haliyle). */
  proves: string;
  confidence: "high" | "medium" | "low";
  /** Doğrulama notu: birincil/ikincil, bilinen tutarsızlıklar. */
  note?: string;
  /**
   * Bağlantı kontrolü: "ok" = otomatik istekte sayfa açıldı; "blocked" = sayfa
   * bot korumasıyla (403 / Cloudflare / bağlantı reddi) otomatik kontrolü
   * engelledi — içerik web aramasıyla doğrulandı, bağlantı tarayıcıda açılmalı.
   */
  linkCheck: { status: "ok" | "blocked"; checkedAt: string };
}

export interface Finding {
  id: string;
  text: string;
  evidence: EvidenceLevel;
  sourceIds?: string[];
}

export type ProblemCategory =
  | "operational"
  | "financial"
  | "profitability"
  | "talent"
  | "supply"
  | "efficiency"
  | "quality"
  | "digital";

/**
 * SORUN → KANIT → ETKİ → NEDEN → ÇÖZÜM → AKSİYON → SONUÇ ÖLÇÜMÜ zinciri.
 * Kanıt sektörel bulgudur; işletmeye özgü kanıt çözüm aracının kullanıcı
 * verisiyle çalıştırılmasından gelir.
 */
export interface SectorProblem extends Finding {
  category: ProblemCategory;
  impact: string;
  cause: string;
  /** Problemi işletme verisiyle analiz eden ABYS çözüm araçları. */
  toolIds: string[];
  action: string;
  successKpi: string;
}

export interface OutlookItem extends Finding {
  horizon: 6 | 12 | 24;
  theme: "technology" | "regulation" | "demand" | "geopolitics" | "economy";
}

export interface SectorDossier {
  /** NACE kodu: bölüm harfi ("C") veya bölüm/sınıf ("10", "47.91"). */
  code: string;
  summary: string;
  problems: SectorProblem[];
  /** Sektör yöneticilerinin cevaplamakta zorlandığı sorular (sektöre özgü). */
  questions: (Finding & { toolIds?: string[] })[];
  unmetNeeds: Finding[];
  opportunities: Finding[];
  risks: Finding[];
  outlook: OutlookItem[];
  /** Sektörün KPI sözlüğü. */
  kpis: { name: string; formula: string; why: string }[];
  costDrivers: string[];
  decisions: string[];
  /** Sektörün temel operasyonel süreçleri (değer zinciri adımları). */
  processes?: string[];
}

export interface NaceNode {
  code: string;
  section: string;
  nameTr: string;
  nameEn: string;
  level: "section" | "division" | "focus";
  /** Odak alt sektörler için ilgili NACE sınıfları (ör. 47.91). */
  naceRefs?: string[];
  /** Kullanıcıların sektörü ararken kullandığı yaygın adlar ve yazım varyantları. */
  searchAliases?: string[];
}
