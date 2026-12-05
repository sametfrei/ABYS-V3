/**
 * Sektör zekâ paketleri — sürümlenebilir KPI bilgi kütüphanesi sözleşmesi.
 *
 * Paketler evrensel çekirdekten ayrıdır: yeni sektör eklemek çekirdeği
 * değiştirmez. Her KPI'nın formülü, gerekli kanonik alanları ve önceliği
 * açıkça tanımlıdır; hiçbir metrik "adı var, hesabı yok" biçiminde sunulmaz.
 */

import type { BusinessModelHint, DetectedConcept } from "./concepts";

export type KpiCategory =
  | "financial"
  | "operational"
  | "commercial"
  | "supply-chain"
  | "workforce"
  | "risk";

export type KpiPriority = "core" | "extended";

export interface KpiSpec {
  id: string;
  name: string;
  /** İngilizce ad (arayüz dili İngilizce iken). */
  nameEn?: string;
  category: KpiCategory;
  functionName: string;
  formula: string;
  /** Formülün İngilizcesi (aynı hesap; arayüz dili İngilizce iken). */
  formulaEn?: string;
  unit: string;
  /** Kanonik alan adları; semantic mapping bu adlara eşler. */
  requiredFields: string[];
  priority: KpiPriority;
  note?: string;
  noteEn?: string;
  /**
   * Paketin açıkça tanımladığı yön (polarite). Yoksa `kpi-directions.ts`
   * kataloğuna bakılır; orada da yoksa yön bilinmez kabul edilir.
   */
  direction?: KpiSpecDirection;
  /**
   * Paketin açıkça önerdiği uyarı/kritik eşikleri. Paket tanımlamadıkça
   * eşik uydurulmaz; taslak KPI eşiksiz oluşturulur ve insan tamamlar.
   */
  suggestedThresholds?: { warn: number; critical: number };
  /**
   * Hesaplanabilirlik koşulu: girdilerin aynı kayıt/dönem/kapsamdan gelmesi,
   * birim tutarlılığı vb. Hesaplayıcı yalnızca tek kayıttaki alanları kullanır.
   */
  dataConditions?: string;
  dataConditionsEn?: string;
  /**
   * Tanımın dayandığı kamuya açık kaynak (yalnızca tanım; eşik veya benchmark
   * değildir). Güvenilir kaynak yoksa boş bırakılır.
   */
  definitionSource?: string;
  definitionSourceEn?: string;
}

export type KpiSpecDirection = "higher_is_better" | "lower_is_better";

export interface Subsector {
  id: string;
  label: string;
  labelEn?: string;
  keywords: string[];
}

export interface PackSignals {
  /** Kanonik alan adlarında aranan anahtar sözcükler (küçük harf). */
  fieldKeywords: string[];
  /** Varlık türü ipuçları. */
  entityHints: string[];
  /** KPI etiketlerinde aranan anahtar sözcükler. */
  labelKeywords: string[];
}

export interface IndustryPack {
  id: string;
  label: string;
  labelEn?: string;
  /**
   * Paketin karşılık geldiği NACE katalog kodları (bölüm harfi, sayısal kod veya
   * ABYS odak alanı kısa adı). Yalnızca zayıf keşif ipucudur; tek başına KPI
   * aktivasyonu yapmaz.
   */
  naceCodes?: string[];
  version: number;
  subsectors: Subsector[];
  kpis: KpiSpec[];
  signals: PackSignals;
  /** Organizasyonun mevcut sektör alanı için zayıf ipucu (tek başına yeterli değil). */
  sectorHints: string[];
  note: string;
  noteEn?: string;
}

export interface DiscoveryInput {
  sectorId: string | null;
  entityCounts: Record<string, number>;
  fieldNames: string[];
  kpiLabels: string[];
  /**
   * Varlık bazında gözlenen kanonik alanlar. Verildiğinde KPI kullanılabilirliği
   * yalnızca tüm gerekli alanların AYNI varlıkta birlikte bulunduğu durumda
   * "available" sayılır. Verilmezse org geneli alan birleşimine düşülür
   * (geriye dönük uyumluluk; birleşim "hesaplanabilir" anlamına gelmez).
   */
  entityFields?: Record<string, string[]>;
  /**
   * Varlık → alan → gözlenen JSON tipi dağılımı. Verildiğinde bir alan, yalnızca
   * gözlenen boş olmayan değerlerinin tamamı sayısal (`number`) ise KPI için
   * kullanılabilir sayılır. Tip bilgisi yoksa alan varlığına güvenilir.
   */
  entityFieldTypes?: Record<string, Record<string, Record<string, number>>>;
  /**
   * Kurumun kayıtlı NACE sektör odağı. Zayıf ipucudur; veriyle çelişirse
   * sınıflandırma yönetici onayına düşer.
   */
  naceCode?: string | null;
}

export interface DiscoveryEvidence {
  signal: string;
  kind: "structure" | "field" | "metric" | "sector";
}

export interface PackRanking {
  packId: string;
  label: string;
  score: number;
  subsector: { id: string; label: string } | null;
  evidence: DiscoveryEvidence[];
}

export interface KpiAvailability {
  kpi: KpiSpec;
  availability: "available" | "partial" | "unavailable";
  matchedFields: string[];
  missingFields: string[];
  /**
   * KPI'yı tek bir varlıktan hesaplamayı mümkün kılan varlık. Yalnızca
   * `availability === "available"` iken doludur; alanlar farklı varlıklara
   * dağılmışsa `null` olur ve KPI "hesaplanabilir" sayılmaz.
   */
  entity: string | null;
  /** Gerekli alanların en az birini taşıyan varlıklar (kanıt izi). */
  partialEntities: string[];
  /** Alan mevcut ama gözlenen tipi sayısal olmadığı için hesaplamaya girmeyen alanlar. */
  nonNumericFields: string[];
  /** Değerlendirme kapsamı: tek varlıkta tam eşleşme mi, yoksa org birleşimi mi. */
  scope: "entity" | "organization";
}

export interface DiscoveryResult {
  primary: PackRanking | null;
  rankings: PackRanking[];
  confidence: number;
  requiresConfirmation: boolean;
  diversified: boolean;
  kpis: KpiAvailability[];
  /** Paketten bağımsız, veriden çıkarılan ortak iş kavramları. */
  concepts: DetectedConcept[];
  /** Kavram kombinasyonlarına dayalı olası iş modeli önerileri. */
  businessModelHints: BusinessModelHint[];
  missingInformation: string[];
  note: string;
}
