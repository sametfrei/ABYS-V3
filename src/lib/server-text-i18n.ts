import { t, type Locale } from "./i18n";

/**
 * Sunucu tarafında üretilip veritabanında saklanan Türkçe metinlerin
 * (sinyal başlığı, vaka metni, sonuç notu, ölçüm yöntemi, kalibrasyon notu)
 * arayüz diline çevrilmesi.
 *
 * Yaklaşım (geriye dönük uyumlu):
 * 1. Yeni kayıtlar `titleKey` + `titleParams` taşır → `signalTitleText` bunları kullanır.
 * 2. Anahtarı olmayan eski kayıtlar için metin, üretici şablonlarının birebir
 *    karşılığı olan deterministik kalıplarla (parametreler yakalanarak) çevrilir.
 * 3. Hiçbir kalıba uymayan metin olduğu gibi gösterilir (uydurma çeviri yok).
 * Saf modüldür; istemci bileşenlerinde de kullanılabilir.
 */

export type SignalTitleKey =
  | "signal.threshold"
  | "signal.trend"
  | "signal.anomalyZ"
  | "signal.forecast"
  | "signal.kpiAnomaly";

export interface SignalTitleParams {
  [key: string]: string | number | null | undefined;
}

/** Ondalık sayıyı dile göre biçimlendirir (TR virgül, EN nokta); en fazla 2 hane. */
export function fmtNum(value: number | string | null | undefined, locale: Locale, digits = 2): string {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return String(value ?? "—");
  return n.toLocaleString(locale === "tr" ? "tr-TR" : "en-US", {
    maximumFractionDigits: digits,
    useGrouping: false,
  });
}

/** Metin içindeki "8,6" gibi TR ondalık yazımını EN'e ("8.6") çevirir. */
function enNum(s: string): string {
  return s.replace(/(\d),(\d)/g, "$1.$2");
}

/** Ask karşılaştırma değeri: "%2" → "2%", "-1 yüzde puan" → "-1 percentage points"; diğerleri sayı + birim. */
function enKpiValue(s: string): string {
  return enNum(s)
    .replace(/^([+-]?)%([-\d.]+)$/, "$1$2%")
    .replace(/ yüzde puan$/, " percentage points");
}

const KPI_NOT_COMPUTED_EN: Record<string, string> = {
  "KPI tanımında hedef yok; hedef gerçekleşme hesaplanmadı": "no target in the KPI definition; target attainment was not calculated",
  "önceki dönem değeri 0 olduğu için yüzde değişim hesaplanmadı": "the previous-period value is 0, so no percentage change was calculated",
  "önceki dönem değeri negatif olduğu için yüzde değişim hesaplanmadı": "the previous-period value is negative, so no percentage change was calculated",
  "önceki dönem verisi yok; dönemsel değişim hesaplanmadı": "no previous-period data; period-over-period change was not calculated",
  "ölçüm dönemi belirlenemedi; dönemsel değişim hesaplanmadı": "the measurement period could not be determined; period-over-period change was not calculated",
  "karşılaştırılabilir önceki dönem yok; dönemsel değişim hesaplanmadı": "no comparable previous period; period-over-period change was not calculated",
  "birden fazla kaynaktan oluşan seride dönemsel karşılaştırma hesaplanmadı": "no period-over-period comparison was calculated for a series built from multiple sources",
  "karşılaştırılacak ikinci kaynak değeri yok; kaynaklar arası fark hesaplanmadı": "no second source value to compare; the difference between sources was not calculated",
  "kaynak değerleri farklı veri tarihlerine ait; kaynaklar arası fark hesaplanmadı": "the source values have different data dates; the difference between sources was not calculated",
};

const LEVEL_EN: Record<string, string> = {
  "kritik eşik": "the critical threshold",
  "uyarı eşiği": "the warning threshold",
  hedef: "the target",
};

const HEADING_EN: Record<string, string> = {
  "KPI riski": "KPI risk",
  "KPI fırsatı": "KPI opportunity",
  "KPI aykırısı": "KPI anomaly",
  "Tahmin riski": "Forecast risk",
};

const DIR_EN: Record<string, string> = { üst: "above", alt: "below" };
const RESULT_EN: Record<string, string> = {
  iyileşti: "improved",
  kötüleşti: "worsened",
  değişmedi: "unchanged",
};


/** Üreticilerdeki sabit (parametresiz) metinlerin birebir karşılıkları. */
const EXACT_EN: Record<string, string> = {
  "Yüklenen verinin kaynak sistemdeki güncel durumu yansıttığı varsayıldı.": "The uploaded data was assumed to reflect the current state of the source system.",
  "Bu ilk ölçümdür; aksiyon sonrası aynı araç aynı veri yapısıyla yeniden çalıştırılarak karşılaştırılmalı.": "This is the first measurement; after the action, re-run the same tool on the same data structure and compare.",
  "Aksiyon alınmazsa tespit edilen durumun sürmesi beklenir; etkinin büyüklüğü sonraki ölçümle doğrulanmalıdır.": "Without action the detected condition is expected to persist; the size of the effect must be confirmed by the next measurement.",
  "Ölçülmedi.": "Not measured.",
  "Ekonomik etki bu veriden hesaplanamadı.": "Economic impact could not be calculated from this data.",
  "Uygulama için sorumlu ekipten zaman ayrılması gerekir.": "Implementation requires time from the responsible team.",
  "Şimdilik izle, bir sonraki dönemde yeniden ölç": "Monitor for now and re-measure next period",
  "Sorun büyürse müdahale gecikir.": "If the problem grows, intervention is delayed.",
  "Eğilimin kalıcı olup olmadığı netleşir.": "Clarifies whether the trend is persistent.",
  "Alt sinyaller aynı KPI gözlemlerinden türediği için bağımsız kanıt sayılmaz; birleşik güven ana sinyalin güvenidir. Önem, alt sinyallerin en kötüsüdür.": "Sub-signals derive from the same KPI observations, so they are not independent evidence; the merged confidence is the primary signal's confidence. Severity is the worst of the sub-signals.",
  "Anomali skoru istatistiksel bir sinyaldir; tek başına neden göstermez.": "An anomaly score is a statistical signal; on its own it does not show a cause.",
  "Kanıtlanmış nedensel bağlantı yok; neden-sonuç iddiası kurulmadı.": "No proven causal link; no cause-and-effect claim is made.",
  "Güven skoru kanıt kapsamına göre hesaplanır; yeni veri geldikçe değişir.": "The confidence score depends on evidence coverage and changes as new data arrives.",
  "Güven skoru vakanın kanıta dayalı güvenidir; kanıt kapsamı ayrı gösterilir ve yeni veri geldikçe ikisi de değişebilir.":
    "The confidence score is the case's evidence-based confidence; evidence coverage is shown separately and both may change as new data arrives.",
  "Bu vaka için bağlı KPI tahmini yok; gelecek projeksiyonu sınırlı.": "No linked KPI forecast for this case; forward projection is limited.",
  "Sayısal gelecek projeksiyonu yok: vakaya bağlı bir KPI serisi bulunmadığı veya seri tahmin için yetersiz olduğu için tahmin üretilmedi.": "No numeric forward projection: no KPI series is linked to the case or the series is insufficient for a forecast.",
  "Kurum bağlamı sinyalleri vaka ile açıkça ilişkilendirilmedi; karar kanıtına dahil edilmedi.": "Organisation context signals were not explicitly linked to the case and are not part of the decision evidence.",
  "Gözlemlenen korelasyonlar nedensel sonuç olarak sunulmadı; yöntem ve veri kanıtı ayrıca değerlendirilmelidir.": "Observed correlations are not presented as causal results; method and data evidence must be assessed separately.",
  "Bazı ilişkiler nedensel çıkarım eşiğini karşılamıyor; sonuçlar temkinli yorumlanmalıdır.": "Some relationships do not meet the causal-inference threshold; interpret results with caution.",
  "Dış bağlam ayrı kaynak/lisans/zaman metaverisiyle saklanır; kabul edilmiş olması tek başına doğruluğunu veya nedenselliğini garanti etmez.": "External context is stored with separate source/licence/time metadata; acceptance alone does not guarantee accuracy or causality.",
  "Vaka kaydında bu seçenek önerilen sırada işaretlendi; ayrıntı için seçenekler bölümüne bakın.": "This option is marked as recommended in the case record; see the options section for details.",
  "Kök nedeni incele ve doğrula": "Investigate and confirm the root cause",
  "KPI değerini etkileyen süreç, olay ve kayıtları inceleyerek aykırılığın nedenini doğrula.": "Confirm the cause of the deviation by reviewing the processes, events and records that affect the KPI.",
  "Mevcut veri ve süreç kayıtlarıyla yapılabilir.": "Feasible with existing data and process records.",
  "Analiz süresi gerektirir; acil düzeltici aksiyonu geciktirir.": "Takes analysis time; delays urgent corrective action.",
  "Nedensel kanıt veya çürütme; düzeltici aksiyon için güvenilir temel.": "Causal evidence or refutation; a reliable basis for corrective action.",
  "Kök neden doğrulanmadan düzeltici aksiyon başlatma": "Start corrective action before the root cause is confirmed",
  "Aykırılık sürüyorsa süreç sahibiyle acil düzeltici plan başlat.": "If the deviation persists, start an urgent corrective plan with the process owner.",
  "Kök neden doğrulanmadığı için etkisiz kalma riski vardır.": "May be ineffective because the root cause is not confirmed.",
  "Hızlı müdahale; yanlış nedene müdahale riski.": "Fast response; risk of acting on the wrong cause.",
  "Sapmanın sürmesi durumunda olası etkiyi sınırlar.": "Limits the possible impact if the deviation continues.",
  "Sonraki gözlemi bekle ve izle": "Wait for the next observation and monitor",
  "Seriyi bir sonraki ölçüm döneminde yeniden değerlendir.": "Re-evaluate the series in the next measurement period.",
  "Ek veri gerektirmez.": "Requires no additional data.",
  "Sapma sürerse müdahale gecikir.": "If the deviation continues, intervention is delayed.",
  "Aykırılığın geçici mi kalıcı mı olduğu netleşir.": "Clarifies whether the deviation is temporary or persistent.",
  "Fırsatın sürdürülebilirliğini doğrula": "Confirm the opportunity is sustainable",
  "Olumlu aykırılığın tek seferlik mi yoksa sürdürülebilir mi olduğunu sonraki gözlemlerle doğrula.": "Use subsequent observations to confirm whether the positive deviation is one-off or sustainable.",
  "Mevcut seri ve KPI tanımıyla yapılabilir.": "Feasible with the existing series and KPI definition.",
  "Hızlı aksiyon almayı geciktirir.": "Delays quick action.",
  "Fırsatın gerçekliği ve kalıcılığı hakkında kanıt.": "Evidence on whether the opportunity is real and lasting.",
  "Olumlu sonucu besleyen süreci incele": "Examine the process behind the positive result",
  "Fırsatı üreten süreç adımlarını ve kaynakları tespit et.": "Identify the process steps and resources that produced the opportunity.",
  "Süreç ve kaynak kayıtları gerektirir.": "Requires process and resource records.",
  "Analiz yükü; nedensellik doğrulanmadan genelleme riski.": "Analysis effort; risk of generalising before causality is confirmed.",
  "Tekrarlanabilir iyileştirme için aday süreçler.": "Candidate processes for repeatable improvement.",
  "Mevcut performansı koru ve izle": "Maintain and monitor current performance",
  "Ek müdahale olmadan seriyi izlemeye devam et.": "Keep monitoring the series without further intervention.",
  "Fırsat kaçabilir.": "The opportunity may be missed.",
  "Mevcut seviyenin kalıcılığı görülür.": "Shows whether the current level persists.",
  "Risk yönü KPI tanımındaki tutarlı eşik konumundan türetildi.": "Risk direction was derived from the consistent threshold positions in the KPI definition.",
  "Tahmin, geçmiş serinin istatistiksel ekstrapolasyonudur; serinin aynı davranışı sürdüreceği varsayılır.": "The forecast is a statistical extrapolation of the past series; it assumes the series keeps the same behaviour.",
  "Serinin gelecekte aynı yönde süreceği varsayılmadı.": "It was not assumed that the series will continue in the same direction.",
  "Aykırılık, önceki gözlemlerin medyanına ve medyan mutlak sapmasına göre ölçüldü.": "The deviation was measured against the median and median absolute deviation of earlier observations.",
  "Risk/fırsat yönü KPI tanımındaki tutarlı eşik konumundan türetildi.": "Risk/opportunity direction was derived from the consistent threshold positions in the KPI definition.",
  "Fırsat sınıflandırması yalnızca tanımlı hedefin iyi yönde aşılmasıyla yapıldı; hedef yoksa fırsat denmedi.": "An opportunity is only classified when the defined target is exceeded in the good direction; without a target it is not called an opportunity.",
  "Aksiyon alınmazsa tahmin edilen eşik aşımı gerçekleşebilir; bu bir olasılık değil, ekstrapolasyon sonucudur.": "Without action, the forecast threshold breach may occur; this is an extrapolation, not a probability.",
  "Aksiyon alınmazsa eşik dışı durumun sürüp sürmeyeceği sonraki gözlemlerle doğrulanmalıdır.": "Without action, whether the out-of-threshold state persists must be confirmed by later observations.",
  "Mevcut gözlem tek başına eğilim kanıtı değildir. Aksiyon alınmazsa serinin eşik dışında kalıp kalmayacağı sonraki gözlemlerle doğrulanmalıdır.": "A single observation is not evidence of a trend. Without action, whether the series stays outside the thresholds must be confirmed by later observations.",
  "Ölçülmedi (ekonomik etki için yeterli veri yok).": "Not measured (not enough data for economic impact).",
  "Sonraki ölçüm dönemi": "Next measurement period",
  "KPI tanımı": "KPI definition",
  "Risk motoru": "Risk engine",
  "Tahmin motoru": "Forecast engine",
  "Anomali motoru": "Anomaly engine",
  "Sinyal kaydı": "Signal record",
  "Nedensellik": "Causality",
  "Birleşik vaka": "Merged case",
  "Eşik/trend/tahmin sinyali nedensellik kanıtı değildir; kök neden ayrıca doğrulanmalıdır.": "A threshold/trend/forecast signal is not evidence of causation; the root cause must be confirmed separately.",
  "Aykırılık tek başına nedensellik kanıtı değildir; kök neden ayrıca doğrulanmalıdır.": "A deviation alone is not evidence of causation; the root cause must be confirmed separately.",
  "Güven skoru kanıt ve veri durumundan hesaplandı.": "The confidence score was computed from the evidence and data state.",
  // --- Ask ABYS (src/app/api/ask/route.ts) ---
  "LLM sentezi kullanılamadı; kayıt tabanlı cevap gösteriliyor.": "LLM synthesis unavailable; showing a records-based answer.",
  "Kayıtlı KPI etiketleri": "Registered KPI labels",
  "Geçmiş, ölçüm tarihine göre sıralanır; bitmemiş gün katılmaz.": "History is ordered by measurement date; an unfinished day is left out.",
  "Aralıklar artık hataların P10–P90 yüzdeliklerinden türetilir; istatistiksel garanti değildir.":
    "Intervals are derived from the P10–P90 percentiles of residuals; they are not a statistical guarantee.",
  "e-posta/SKU güçlü kimlik; diğerleri kaynak-kapsamlı": "email/SKU are strong identities; others are source-scoped",
  "İlişkiler açık kanonik referans alanlarından türetilir. Güçlü kaynaklar-arası kimlikler tek düğümde birleşir; çözülemeyen hedefler unresolved kalır.":
    "Relationships are derived from explicit canonical reference fields. Strong cross-source identities merge into one node; unresolvable targets stay unresolved.",
  "Para birimleri asla birleştirilmez; para birimi olmayan tutarlar yalnızca sayılır.": "Currencies are never combined; amounts without a currency are only counted.",
  "Sınıflandırma öneridir; düşük güvende yönetici onayı gerekir. Hiçbir KPI veri yokken hesaplanmış sayılmaz.":
    "The classification is a suggestion; low confidence requires manager approval. No KPI counts as computed without data.",
  "Kurumsal durum verisi eski": "Organization state data is stale",
  "Ardışık başarısız konnektör çalıştırmaları": "Consecutive failed connector runs",
  "Takılı kalmış senkron çalıştırması": "Stuck sync run",
  "Gecikmiş zamanlanmış senkron": "Overdue scheduled sync",
  "Çözülemeyen iş nesnesi referansları": "Unresolved business object references",
  "Onay bekleyen kimlik çakışmaları": "Identity conflicts awaiting approval",
  "Aynı etiketli KPI birden fazla kaynaktan geliyor": "A KPI with the same label comes from more than one source",
  "Bu zaman noktasında kayıtlı kurumsal durum yok": "No recorded organization state at this point in time",
  "Kanonik varlık kaydı yok; durum yalnızca KPI gözlemlerinden": "No canonical entity records; state comes from KPI observations only",
  "Kanıtlanmış kurumsal durum verisi yok": "No evidenced organization state data",
  "Seçilen zamandan önce yakalanmış kaynak kayıt geçmişi bulunmuyor.": "No source record history was captured before the selected time.",
  "Bağlı kaynaklardan kanonik varlık kaydı gelmedi.": "No canonical entity records came from connected sources.",
  "Bağlı sistemden eşlenmiş alan yok.": "No fields mapped from a connected system.",
  "Mevcut KPI serisi yok.": "No KPI series available.",
  "Ortak iş kavramı tespit edilemedi; iş modeli çıkarımı için alan adları yetersiz.":
    "No common business concept detected; field names are insufficient to infer a business model.",
  "Sektör paketi eşleşmedi; ortak iş kavramları ve olası iş modelleri yalnızca öneri olarak sunulur.":
    "No sector pack matched; common business concepts and possible business models are offered only as suggestions.",
  "Kavram kombinasyonuna dayalı öneridir; doğrulanmış sektör değildir.": "Suggestion based on a combination of concepts; not a verified sector.",
  "Sınıflandırma bağlı verinin yapısal sinyallerinden türetilir; şirket adı veya tek bir sektör etiketi kullanılmaz. Düşük güvende yönetici onayı gerekir. KPI'lar yalnızca gerekli alanlar mevcutsa 'kullanılabilir' sayılır. Ortak iş kavramları ve iş modeli ipuçları sektör paketinden bağımsızdır ve doğrulanmış sektör iddiası değildir.":
    "Classification is derived from structural signals in connected data; the company name or a single sector label is not used. Low confidence requires manager approval. KPIs count as 'available' only when the required fields exist. Common business concepts and business-model hints are independent of sector packs and are not a verified sector claim.",
  "Onay bekleyen açık karar vakası yok.": "No open decision cases are awaiting approval.",
  "Bu soruyu yanıtlayacak kayıt ya da belge bulunamadı.": "No record or document was found that answers this question.",
  "ABYS yalnızca kurumun kendi kayıtlarından ve erişim izniniz olan belgelerden cevap verir; tahmin üretmez.":
    "ABYS answers only from the organization's own records and documents you are allowed to access; it does not guess.",
  "Kurumun kayıtlı sektör bağlamı bulundu; ancak işletmeye özgü performans veya risk sonucu için şirket kayıtları ayrıca gereklidir.":
    "The organization's registered sector context was found; company records are still required for business-specific performance or risk results.",
  "LLM çıktısı kanıtlı ifade üretmedi; kayıt tabanlı özet gösteriliyor.": "The LLM output produced no evidenced statement; showing a records-based summary.",
  "Seçili deterministik sağlayıcı LLM sentezini desteklemiyor; kayıt tabanlı özet gösteriliyor.":
    "The selected deterministic provider does not support LLM synthesis; showing a records-based summary.",
};

type Rule = [RegExp, (...m: string[]) => string];

/** Sırası önemlidir: uzun/özel kalıplar önce. Her kalıp bir üretici şablonunun karşılığıdır. */
const RULES: Rule[] = [
  // Sabit can güvenliği kartının başlığı: önek çevrilir, kullanıcının cümlesi olduğu gibi kalır.
  [/^Can güvenliği: /g, () => `${t("en", "aiSafety.caseCategory")}: `],
  // --- Ask ABYS KPI cevapları (ask/route.ts, ask-kpi-evidence.ts) ---
  [/^Sorunuzla eşleşen kayıtlı KPI verisi bulunamadı; bu konuda sayısal sonuç üretilmedi\. Kayıtlı KPI'lar: (.+)\.$/g, (_m, list) =>
    `No recorded KPI data matched your question; no numeric result was produced. Registered KPIs: ${list}.`],
  [/^Kayıtlı KPI etiketleri: (.+)$/g, (_m, list) => `Registered KPI labels: ${list}`],
  [/^(\d+) açık sinyal izleniyor\.$/g, (_m, n) => `${n} open ${n === "1" ? "signal is" : "signals are"} being tracked.`],
  [/: son değer ([-\d.,]+) \((\d{4}-\d{2}-\d{2})\)/g, (_m, v, d) => `: latest value ${enNum(v)} (${d})`],
  [/Kurum \(elle giriş \/ dosya\)/g, () => "Organization (manual entry / file)"],
  [/; kaynak: /g, () => "; source: "],
  // Ayraç geriye bakışla eşleşir (tüketilmez): çok KPI'lı cevapta her cümle çevrilir.
  [/(?<=^|; |\. )([^.;:]+?) son değeri ([-\d.,]+?)\.(?= |$)/g, (_m, label, v) => `Latest value of ${label}: ${enNum(v)}.`],
  [/^Soru, kayıtlı "(.+)" KPI'sıyla eşleştirildi \((sektör paketindeki TR–EN KPI adı|TR–EN KPI sözlüğü)\)\.$/g, (_m, label, via) =>
    `Question matched to the registered KPI "${label}" (${via.startsWith("sektör") ? "TR–EN KPI name in the sector pack" : "TR–EN KPI glossary"}).`],
  // --- Ask KPI hedef/dönem karşılaştırması (ask-kpi-evidence.ts comparisonStatements) ---
  [/^(.+) hedefi \(KPI tanımı\): (.+); tanımda hedef için ayrı dönem belirtilmemiş\.$/g, (_m, label, v) =>
    `Target for ${label} (KPI definition): ${enKpiValue(v)}; the definition specifies no separate target period.`],
  [/^(.+) önceki dönem \(([^,]+), veri tarihi (\d{4}-\d{2}-\d{2})\): (.+); güncel dönem (\S+) \(veri tarihi (\d{4}-\d{2}-\d{2})\)\.$/g,
    (_m, label, p1, d1, v, p2, d2) => `${label} previous period (${p1}, data date ${d1}): ${enKpiValue(v)}; current period ${p2} (data date ${d2}).`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) hedef gerçekleşme oranı %([-\d.,]+) \(([^)]+)\)(; hedef karşılandı|; hedef karşılanmadı)?\.$/g,
    (_m, label, pct, calc, status) =>
      `Calculated (server, deterministic): ${label} target attainment ${enNum(pct)}% (${enNum(calc)})${status === "; hedef karşılandı" ? "; target met" : status ? "; target not met" : ""}.`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) hedefe göre fark (.+?) \((?:hedefin %([\d.,]+) (üzerinde|altında)|hedef seviyesinde); düşük değer daha iyi\)(; hedef karşılandı|; hedef karşılanmadı)\.$/g,
    (_m, label, gap, pct, side, status) =>
      `Calculated (server, deterministic): ${label} gap to target ${enKpiValue(gap)} (` +
      (pct ? `${enNum(pct)}% ${side === "üzerinde" ? "above" : "below"} target` : "at target") +
      `; lower is better)${status === "; hedef karşılandı" ? "; target met" : "; target not met"}.`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) önceki döneme göre mutlak değişim (.+?)(?:, yüzde değişim ([+-]?)%([-\d.,]+))?(; iyileşme|; kötüleşme|; değişim yok)?\.$/g,
    (_m, label, change, sign, pct, assessment) =>
      `Calculated (server, deterministic): ${label} absolute change vs previous period ${enKpiValue(change)}` +
      (pct ? `, percentage change ${sign}${enNum(pct)}%` : "") +
      (assessment === "; iyileşme" ? "; improved" : assessment === "; kötüleşme" ? "; worsened" : assessment ? "; no change" : "") +
      "."],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) hedefe kalan fark (.+?) \(([^)]+)\); hedef karşılanmadı\.$/g,
    (_m, label, gap, calc) => `Calculated (server, deterministic): ${label} remaining gap to target ${enKpiValue(gap)} (${enNum(calc)}); target not met.`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) hedefin (.+?) üzerinde \(([^)]+)\); hedef karşılandı\.$/g,
    (_m, label, gap, calc) => `Calculated (server, deterministic): ${label} is ${enKpiValue(gap)} above target (${enNum(calc)}); target met.`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+) kaynaklar arası fark (.+?) \(en yüksek (.+): ([-\d.,]+); en düşük (.+): ([-\d.,]+); veri tarihi (\d{4}-\d{2}-\d{2})\); kaynaklar birleştirilmedi\.$/g,
    (_m, label, spread, hi, hv, lo, lv, d) =>
      `Calculated (server, deterministic): ${label} difference between sources ${enKpiValue(spread)} (highest ${hi}: ${enNum(hv)}; lowest ${lo}: ${enNum(lv)}; data date ${d}); sources were not merged.`],
  [/^Hesaplanan \(sunucu, deterministik\): (.+?): (.+)\.$/g, (m, label, note) =>
    KPI_NOT_COMPUTED_EN[note] ? `Calculated (server, deterministic): ${label}: ${KPI_NOT_COMPUTED_EN[note]}.` : m],
  // --- Tahmin varsayımları (api/forecast/route.ts) ---
  [/^En az (\d+) sayısal gözlem gerekir; eksikse tahmin üretilmez\.$/g, (_m, n) =>
    `At least ${n} numeric observations are required; otherwise no forecast is produced.`],
  // --- Ask ABYS diğer şablonları (ask/route.ts) ---
  [/^(\d+) açık aksiyon var\.$/g, (_m, n) => `${n} open ${n === "1" ? "action" : "actions"}.`],
  [/^"(.+)" — sorumlu: (.+), durum: (yürütülüyor|açık)$/g, (_m, title, owner, st) =>
    `"${title}" — owner: ${owner}, status: ${st === "açık" ? "open" : "in progress"}`],
  [/^Onayınızı bekleyen (\d+) karar vakası var\.$/g, (_m, n) => `${n} decision ${n === "1" ? "case awaits" : "cases await"} your approval.`],
  [/ \(kritiklik: (\w+), güven: %(\d+)\)$/g, (_m, sev, c) => ` (severity: ${sev}, confidence: ${c}%)`],
  [/^Açık vaka sayısı: (\d+)$/g, (_m, n) => `Open cases: ${n}`],
  [/^Kayıtlı (\d+) sonuçtan (\d+) tanesinde iyileşme sağlandı\.$/g, (_m, n, k) =>
    `${k} of ${n} recorded ${n === "1" ? "outcome" : "outcomes"} improved.`],
  [/^(İyileşti|Kötüleşti|Değişmedi): /g, (_m, r) => `${r === "İyileşti" ? "Improved" : r === "Kötüleşti" ? "Worsened" : "Unchanged"}: `],
  [/^Çıkarılan ders: /g, () => "Lesson learned: "],
  [/^Kurumsal belgelerde (\d+) ilgili bölüm bulundu\.$/g, (_m, n) => `${n} relevant ${n === "1" ? "section was" : "sections were"} found in organization documents.`],
  [/\[Varsayım — kaynakta yok\] /g, () => "[Assumption — not in the source] "],
  [/^Varsayım \(kaynakta yok, doğrulanmadı\): karşı senaryo (.+) dayanıyor; bu bilgiler girdi verisinde yer almıyor\.$/g, (_m, what: string) =>
    `Assumption (not in the source, unverified): the counterfactual relies on ${what
      .replace(/ dönemine/g, " period(s)")
      .replace(/ olayına/g, " event(s)")
      .replace(/ ve /g, " and ")}; this information is not in the input data.`],
  [/\[Otomatik doğrulama: karşı senaryo kaynakta bulunmayan varsayım içeriyor; güven skoru (\d+) ile sınırlandı\.\]/g, (_m, cap) =>
    `[Automatic check: the counterfactual contains an assumption not found in the source; confidence capped at ${cap}.]`],
  [/^Yapay zekâ bu seçeneği uygun bulmadı ama somut bir gerekçe göstermedi\.$/g, () =>
    "The AI did not consider this option suitable but gave no concrete reason."],
  [/\[Otomatik doğrulama: kaynak veride bulunmayan sayı içeren (\d+) cümle çıkarıldı\.\]/g, (_m, n) =>
    `[Automatic check: ${n} sentence(s) containing numbers not found in the source data were removed.]`],
  [/^Soruda adı geçen “(.+)” belgesi, erişiminiz olan kurum belgelerinde bulunamadı\.$/g, (_m, name) =>
    `The document “${name}” named in the question was not found among the organization documents you can access.`],
  [/^Kanıtta bulunmayan sayı içeren (\d+) ifade gösterilmedi\.$/g, (_m, n) =>
    `${n} statement(s) containing numbers not found in the evidence were not shown.`],
  [/^"(.+)" (\d+) ayrı veri kaynağından geliyor ve birleştirme sözleşmesi yok; bu değerler tek bir kurumsal değer olarak birleştirilmedi\. Kaynakları ayrı değerlendirin veya birleştirme sözleşmesi tanımlayın\.$/g,
    (_m, label, n) =>
      `"${label}" comes from ${n} separate data sources with no merge contract; these values were not combined into a single organization value. Assess the sources separately or define a merge contract.`],
  [/(^|\. )([^.;:]+?) için tek kurumsal değer yok \(kaynaklar ayrı: /g, (_m, pre, label) =>
    `${pre}No single organization value for ${label} (sources kept separate: `],
  [/birleştirme sözleşmesi \(([^)]+)\) ile (\d+) kaynaktan/g, (_m, method, n) => `merge contract (${method}) across ${n} sources`],
  // --- Sektör keşfi kanıtı ve eksik bilgi (src/lib/industry/classifier.ts, concepts.ts) ---
  [/^Kanonik alan: /g, () => "Canonical field: "],
  [/^KPI etiketi: /g, () => "KPI label: "],
  [/^Varlık: (.+) \((\d+) kayıt\)$/g, (_m, e, n) => `Entity: ${e} (${n} ${n === "1" ? "record" : "records"})`],
  [/^Alt sektör ipucu: /g, () => "Subsector hint: "],
  [/^Kayıtlı sektör alanı: /g, () => "Registered sector area: "],
  [/^Kayıtlı NACE odağı: (\S+) \((bölüm|kod) (\S+)\)$/g, (_m, code, lvl, m) =>
    `Registered NACE focus: ${code} (${lvl === "bölüm" ? "section" : "code"} ${m})`],
  [/^Eksik kanonik alan: /g, () => "Missing canonical field: "],
  [/^Alanlar farklı varlıklara dağılmış: /g, () => "Fields are spread across different entities: "],
  [/^Sayısal olmayan alan: /g, () => "Non-numeric field: "],
  [/^Kayıtlı NACE odağı \((\S+)\) veriden çıkan sektörle \((.+)\) uyuşmuyor; yönetici onayı gerekir\.$/g, (_m, code, sector) =>
    `The registered NACE focus (${code}) does not match the sector inferred from the data (${sector}); manager approval is required.`],
  [/^NACE odağı \((\S+)\) birden çok sektör paketine eşleniyor; yönetici onayı gerekir\.$/g, (_m, code) =>
    `The NACE focus (${code}) maps to more than one sector pack; manager approval is required.`],
  // --- Dijital ikiz durum uyarıları (src/lib/db/repos/enterprise-state.ts) ---
  [/^Son senkron (\d+) dakika önce; eşik (\d+) saat\.$/g, (_m, m, h) => `Last sync ${m} minutes ago; threshold ${h} hours.`],
  [/^(\d+) konnektör art arda hata veriyor\.$/g, (_m, n) => `${n} ${n === "1" ? "connector is" : "connectors are"} failing repeatedly.`],
  [/^(\d+) çalıştırma (\d+) dakikadan uzun süredir açık\.$/g, (_m, n, m) => `${n} ${n === "1" ? "run has" : "runs have"} been open for more than ${m} minutes.`],
  [/^(\d+) konnektör planlanan pencereden sonra çalışmadı\.$/g, (_m, n) => `${n} ${n === "1" ? "connector" : "connectors"} did not run after the scheduled window.`],
  [/^(\d+) referans hedefi kaynakta bulunamadı\.$/g, (_m, n) => `${n} reference ${n === "1" ? "target was" : "targets were"} not found in the source.`],
  [/^(\d+) kanonik kimlik çakışması inceleme bekliyor\.$/g, (_m, n) => `${n} canonical identity ${n === "1" ? "conflict awaits" : "conflicts await"} review.`],
  [/^(.+?)(?: \(kaynak: (.+)\))? kritik eşikte$/g, (_m, label, src) => `${label}${src ? ` (source: ${src})` : ""} at critical threshold`],
  [/^Son değer ([-\d.,]+); hedef ([^.]+?|[-\d.,]+)\.( |$)/g, (_m, v, target, tail) =>
    `Latest value ${enNum(v)}; target ${target === "tanımsız" ? "undefined" : enNum(target)}.${tail}`],
  [/ ?Bu etiket birden fazla veri kaynağından geliyor ve birleştirme sözleşmesi yok; değer yalnız bu kaynağa aittir\./g, () =>
    " This label comes from more than one data source with no merge contract; the value belongs to this source only."],
  [/^(.+): kaynaklar birleştirme sözleşmesi olmadan tek değer olarak sunulmadı; her kaynak ayrı gösterilir\.$/g, (_m, list) =>
    `${list}: sources were not presented as a single value without a merge contract; each source is shown separately.`],
  [/^(\d+) KPI için gözlem var; bağlı kaynaklardan kanonik varlık kaydı \(müşteri, sipariş, stok vb\.\) gelmedi, bu yüzden varlık sayıları ve bağımlılıklar boş\.$/g,
    (_m, n) => `Observations exist for ${n} ${n === "1" ? "KPI" : "KPIs"}; no canonical entity records (customer, order, inventory, etc.) came from connected sources, so entity counts and dependencies are empty.`],
  // --- Sinyal gerekçeleri (src/lib/intelligence/risk-signals.ts) ---
  [/Son değer (kritik eşik|uyarı eşiği|hedef) aşıldı \(([^)]*)\)/g, (_m, lvl, cmp) =>
    lvl === "hedef"
      ? `Latest value missed the target (${enNum(cmp)})`
      : `Latest value breached ${LEVEL_EN[lvl]} (${enNum(cmp)})`],
  [/Son (\d+) gözlemde (yükselen|düşen) eğilim \(%([^)]*)\)/g, (_m, n, dir, pct) =>
    `${dir === "yükselen" ? "Rising" : "Falling"} trend over the last ${n} observations (${enNum(pct)}%)`],
  [/Son değer olağan aralığın dışında \(z=([^)]*)\)/g, (_m, z) =>
    `Latest value outside the usual range (z=${enNum(z)})`],
  // --- Tahmin sinyali (forecast-signals.ts) ---
  [/Tahmin riski: (.+?) ~(\d+) gün içinde (kritik|uyarı) eşiğini \(([^)]*)\) aşabilir/g, (_m, label, d, lvl, lim) =>
    `Forecast risk: ${label} may breach the ${lvl === "kritik" ? "critical" : "warning"} threshold (${enNum(lim)}) within ~${d} days`],
  // --- KPI aykırılık sinyali (kpi-signals.ts) ---
  [/(KPI riski|KPI fırsatı|KPI aykırısı): (.+?) \((üst|alt) yönde, skor ([^)]*)\)/g, (_m, h, label, dir, score) =>
    `${HEADING_EN[h]}: ${label} (${DIR_EN[dir]} baseline, score ${enNum(score)})`],
  [/(KPI riski|KPI fırsatı): (.+?) \((üst|alt) yönde\)/g, (_m, h, label, dir) =>
    `${HEADING_EN[h]}: ${label} (${DIR_EN[dir]} baseline)`],
  [/(KPI riski|KPI fırsatı|KPI aykırısı|Tahmin riski): /g, (_m, h) => `${HEADING_EN[h]}: `],
  // --- Vaka metinleri (kpi-signal-cases.ts) ---
  [/(\S+) tahmini (\d+) gün içinde (\S+) \(aralık ([^)]*)\) ile (kritik|uyarı) eşiğini \(([^)]*)\) aşabilir\./g,
    (_m, model, d, pred, range, lvl, lim) =>
      `the ${model} forecast may reach ${enNum(pred)} (range ${enNum(range)}) within ${d} days and breach the ${lvl === "kritik" ? "critical" : "warning"} threshold (${enNum(lim)}).`],
  [/(^|\. )([^.;:]+?) son değeri ([-\d.,]+)([:;]) /g, (_m, pre, label, v, sep) =>
    `${pre}Latest value of ${label}: ${enNum(v)}${sep === ";" ? ";" : " —"} `],
  [/Tanımlı eşikler: uyarı ([^,]+), kritik ([^,]+), hedef ([^.]+?)\.( |$)/g, (_m, w, c, t, tail) =>
    `Defined thresholds: warning ${enNum(w)}, critical ${enNum(c)}, target ${enNum(t)}.${tail}`],
  [/Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil\./g, () =>
    "Economic impact not calculated: no currency or impact coefficient is defined."],
  [/Destekleyen sinyaller: /g, () => "Supporting signals: "],
  [/(^|\. )([^.;]+?) değeri ([^;]+); baz çizgi (.+?)\. /g, (_m, pre, label, v, b) =>
    `${pre}${label} value ${enNum(v)}; baseline ${enNum(b)}. `],
  [/Aykırılık skoru (\S+) \((üst|alt) yönde\)\./g, (_m, s, dir) =>
    `Anomaly score ${enNum(s)} (${DIR_EN[dir]} baseline).`],
  [/İstatistiksel olarak (risk|fırsat) yönünde sınıflandırıldı\./g, (_m, k) =>
    `Statistically classified as ${k === "risk" ? "a risk" : "an opportunity"}.`],
  // --- Vaka kanıt satırları (kpi-signal-cases.ts) ---
  [/^(.+?) = ([^;]+); veri seti (\w+); (\d+) kanıt gözlemi \(son: ([^)]*)\); tanım hash (\S+?)\.$/g, (_m, label, v, ds, n, last, hash) =>
    `${label} = ${enNum(v)}; dataset ${ds}; ${n} evidence ${n === "1" ? "observation" : "observations"} (latest: ${last}); definition hash ${hash}.`],
  [/^Formül: (.+) \(sürüm\/köken: ([^)]*)\)\.$/g, (_m, f, v) => `Formula: ${f} (version/origin: ${v}).`],
  [/^Motor (\S+); kural (\S+); formül: (.+); gözlenen: (.+)\.$/g, (_m, eng, rule, f, obs) =>
    `Engine ${eng}; rule ${rule}; formula: ${enFormula(f)}; observed: ${obs === "—" ? "—" : obs}.`],
  [/^Sinyal (\w+) · /g, (_m, id) => `Signal ${id} · `],
  // --- Sonuç notu (kpi-outcomes.ts) ---
  [/KPI ile ölçüldü: (.+?) (iyileşti|kötüleşti|değişmedi) \(([^)]*)\)\./g, (_m, label, r, vals) =>
    `Measured by KPI: ${label} ${RESULT_EN[r]} (${enNum(vals)}).`],
  [/^KPI ile ölçüldü: (improved|worsened|unchanged)$/g, (_m, r) => `Measured by KPI: ${r}`],
  // --- Kalibrasyon notları (decision-calibration.ts) ---
  [/Kalibrasyon yalnızca kendi kayıtlı sonuçlarımızdan türetilir: .*?en az (\d+) sonuç yoksa düzeltme üretilmez\. .*?\(önceki ağırlık (\d+)\)\. Bu bir istatistiksel garanti değildir\./g,
    (_m, min, prior) =>
      `Calibration is derived only from our own recorded outcomes: in each confidence bucket the observed improvement rate is compared with the stated confidence; with fewer than ${min} outcomes no adjustment is made. Adjusted confidence is sample-weighted shrinkage (prior weight ${prior}). This is not a statistical guarantee.`],
  [/Kalibrasyon uygulanmadı: ham güven geçersiz\./g, () => "Calibration not applied: raw confidence is invalid."],
  [/Kalibrasyon uygulanmadı: kurumun kalibrasyon profili yok\./g, () => "Calibration not applied: the organisation has no calibration profile."],
  [/Kalibrasyon uygulanmadı: güven için kalibrasyon aralığı bulunamadı\./g, () => "Calibration not applied: no calibration bucket for this confidence."],
  [/Kalibrasyon uygulanmadı: %(\S+) güven aralığında (\d+) ölçülmüş sonuç var; en az (\d+) gerekir\./g, (_m, b, n, min) =>
    `Calibration not applied: the ${b}% confidence bucket has ${n} measured ${n === "1" ? "outcome" : "outcomes"}; at least ${min} are required.`],
  [/bu kurumda %(\S+) güven aralığında ölçülen (\d+) kararda iyileşme oranı (\S+) \(ilan edilen ~%(\d+)\)/g,
    (_m, b, n, rate, stated) =>
      `in this organisation, ${n} measured ${n === "1" ? "decision" : "decisions"} in the ${b}% confidence bucket improved at a rate of ${enNum(rate)} (stated ~${stated}%)`],
  [/Güven değişmedi: /g, () => "Confidence unchanged: "],
  [/Güven yükseltilmedi: /g, () => "Confidence not raised: "],
  [/; sonuçlar ilan edilen güvenle uyumlu\./g, () => "; outcomes are consistent with the stated confidence."],
  [/; yükseltme için en az (\d+) ölçülmüş sonuç gerekir\./g, (_m, n) => `; raising requires at least ${n} measured outcomes.`],
  [/(\d+) gün$/g, (_m, d) => `${d} ${d === "1" ? "day" : "days"}`],
  [/^Seri (\d+) gözlem; son değer ([^.]+?)\.$/g, (_m, n, v) => `Series of ${n} observations; latest value ${enNum(v)}.`],
  [/^Veri seti: /g, () => "Dataset: "],
  [/ \(sonradan eklendi\)/g, () => " (added later)"],
  // --- Karar özeti (decision-brief.ts) ---
  [/^(Kritik|Yüksek|Dikkat): /g, (_m, h) => `${({ Kritik: "Critical", Yüksek: "High", Dikkat: "Attention" } as Record<string, string>)[h]}: `],
  [/(^|\. )([^.;]+?) için beklenen değer ([^;]+?); kötü senaryo \(P90\) (.+?)\.(?= |$)/g, (_m, pre, label, p50, p90) =>
    `${pre}Expected value for ${label}: ${enNum(p50)}; worst case (P90) ${enNum(p90)}.`],
  [/Önümüzdeki (\d+) dönem için (\S+) modelinin aralığı (.+?)\.$/g, (_m, h, model, range) =>
    `Range of the ${model} model for the next ${h} ${h === "1" ? "period" : "periods"}: ${enNum(range)}.`],
  [/^Gelecek projeksiyonu için yeterli bağlı veri yok\.$/g, () => "Not enough linked data for a forward projection."],
  [/^(.+?): (\S+) modeli, \+(\d+) dönem beklenen (.+?) \(P10–P90: ([^)]*)\)$/g, (_m, label, model, h, p50, range) =>
    `${label}: ${model} model, expected ${enNum(p50)} in +${h} ${h === "1" ? "period" : "periods"} (P10–P90: ${enNum(range)})`],
  [/^(.+?) sapma: skor (\S+) \((üst|alt) yönde\)/g, (_m, label, sc, dir) =>
    `${label === "KPI serisinde" ? "KPI series" : label} deviation: score ${enNum(sc)} (${DIR_EN[dir]} baseline)`],
  [/^Vakaya bağlı (\d+) kritik\/yüksek sinyal: /g, (_m, n) => `${n} critical/high ${n === "1" ? "signal" : "signals"} linked to the case: `],
  [/Vaka güveni %(\d+) \(/g, (_m, n) => `Case confidence ${n}% (`],
  [/^Vaka güveni %(\d+)\.$/g, (_m, n) => `Case confidence ${n}%.`],
  [/^Vaka kanıtı kapsamı: (\d+)\/6 kaynak türü mevcut\.$/g, (_m, n) => `Case evidence coverage: ${n}/6 source types present.`],
  [/^Tahmin kanıt düzeyi: (\S+)\.$/g, (_m, l) =>
    `Forecast evidence level: ${({ yüksek: "high", orta: "medium", düşük: "low" } as Record<string, string>)[l] ?? l}.`],
  [/(\d+) kanıt \((\d+) şirket verisi, (\d+) sektör referansı\); kanıt gücü ([\d.,]+)\./g, (_m, n, a, b, st) =>
    `${n} evidence items (${a} company data, ${b} sector reference); evidence strength ${enNum(st)}.`],
  [/Veri kapsamı: (\d+)\/(\d+) gerekli KPI mevcut \(([\d.,]+)\)\./g, (_m, a, b, r) => `Data coverage: ${a}/${b} required KPIs present (${enNum(r)}).`],
  [/Karşılaştırılabilir bağımsız sinyal yok; uyum nötr \(([\d.,]+)\) varsayıldı\./g, (_m, v) =>
    `No comparable independent signal; neutral agreement (${enNum(v)}) assumed.`],
  [/Veri yaşı (\d+) gün; tazelik ([\d.,]+)\./g, (_m, d, f) => `Data age ${d} ${d === "1" ? "day" : "days"}; freshness ${enNum(f)}.`],
  [/Sinyal uyumu: (\d+) destekleyen, (\d+) çelişen sinyal \(([\d.,]+)\)\./g, (_m, a, b, r) =>
    `Signal agreement: ${a} supporting, ${b} contradicting (${enNum(r)}).`],
  [/Geçmiş sonuç kalibrasyonu yok veya yetersiz; skor kalibre edilmemiştir\./g, () =>
    "No or insufficient past-outcome calibration; the score is not calibrated."],
  [/Birleşik vaka: güven ana sinyalin güvenidir; (\d+) destekleyici sinyal aynı gözlemlerden türediği için bağımsız kanıt sayılmadı ve güveni artırmadı\./g,
    (_m, n) => `Merged case: confidence is the primary signal's confidence; ${n} supporting ${n === "1" ? "signal was" : "signals were"} derived from the same observations, so ${n === "1" ? "it was" : "they were"} not counted as independent evidence and did not raise confidence.`],
  [/(\d+) sinyal aynı KPI serisinde birleştirildi; ana gerekçe en yüksek öncelik skorlu sinyal \((\w+), skor ([\d.,]+)\)\. Önem alt sinyallerin en kötüsüdür \((\w+)\)\./g,
    (_m, n, id, sc, sev) => `${n} signals were merged for the same KPI series; the primary reason is the highest-priority signal (${id}, score ${enNum(sc)}). Severity is the worst of the sub-signals (${sev}).`],
  // --- Sektör çözüm vakaları (solution-case.ts; eski kayıtlar dahil) ---
  [/^(.+?) — (.+?) \((\d+) satır\)$/g, (_m, tool, src, n) =>
    `${tool} — ${src === "yüklenen veri" ? "uploaded data" : src} (${n} ${n === "1" ? "row" : "rows"})`],
  [/^Sektörel bağlam: /g, () => "Sector context: "],
  [/Deterministik hesap; (\d+) satır kullanıldı, (\d+) satır reddedildi\./g, (_m, a, b) =>
    `Deterministic calculation; rows used: ${a}, rows rejected: ${b}.`],
  [/Güven, veri kapsamına göre belirlenir; nedensellik iddia edilmez\./g, () =>
    "Confidence is set by data coverage; no causal claim is made."],
  [/Güven kanıt\/veri gücünü gösterir; doğruluk garantisi veya nedensellik iddiası değildir\./g, () =>
    "Confidence reflects evidence/data strength; it is not a guarantee of accuracy or a causal claim."],
  [/^Yöntem: /g, () => "Method: "],
  [/^Sektörel sorun: (.+) \(kanıt düzeyi: (\S+)\)\.$/g, (_m, t, l) => `Sector problem: ${t} (evidence level: ${l}).`],
  [/^(.+): (.+) risk altında kalır\.$/g, (_m, label, v) => `${label}: ${v} remains at risk.`],
  [/^Sorumlu: (.+); hedef süre (\d+) gün\.$/g, (_m, owner, d) => `Owner: ${owner}; target duration ${d} ${d === "1" ? "day" : "days"}.`],
  [/^Başarı ölçütü: /g, () => "Success criterion: "],
  [/^Aynı aracı bir sonraki dönem verisiyle yeniden çalıştırıp (.+) değişimini karşılaştır\.$/g, (_m, k) =>
    `Re-run the same tool with next period's data and compare the change in ${k}.`],
  // --- Veri seti etiketleri ---
  [/KPI dosya yüklemesi/g, () => "KPI file upload"],
  [/Manuel KPI girişi/g, () => "Manual KPI entry"],
  // --- Ölçüm yöntemi ---
  [/Eylem oluşturulmadan önceki ve eylem tamamlandıktan sonraki son KPI gözlemleri karşılaştırıldı; yön kayıtlı KPI eşiklerinden türetildi\. Bu, gözlenen değişimdir; eylemin nedensel etkisi kanıtlanmamıştır\./g,
    () =>
      "The latest KPI observations before the action was created and after it was completed were compared; direction comes from the recorded KPI thresholds. This is an observed change; the action's causal effect is not proven."],
];

/**
 * Saklanmış Türkçe sunucu metnini dile çevirir. TR için metin aynen döner.
 * Kalıba uymayan bölümler değişmeden kalır.
 */
/** Motor formül metnindeki Türkçe terimler (değişken adları dahil) İngilizceye. */
function enFormula(f: string): string {
  return f
    .replace(/son_değer/g, "latest_value")
    .replace(/kritik eşik/g, "critical threshold")
    .replace(/uyarı eşiği/g, "warning threshold")
    .replace(/\byön=/g, "direction=")
    .replace(/OLS eğimi/g, "OLS slope")
    .replace(/\(son − ortalama\) \/ std/g, "(latest − mean) / std")
    .replace(/taban n=/g, "baseline n=")
    .replace(/eşikler %(\d+)\/%(\d+)/g, "thresholds $1%/$2%")
    .replace(/\|ortalama\|/g, "|mean|")
    .replace(/(\S+) ≥ (\d+) uyarı, ≥ (\d+) kritik/g, "$1 ≥ $2 warning, ≥ $3 critical")
    .replace(/tahmin\(adım (\d+)\) değeri/g, "forecast(step $1) value")
    .replace(/adım=(\d+) gün/g, (_m, d) => `step=${d} ${d === "1" ? "day" : "days"}`);
}

/** Saklı Türkçe metne sızmış İngilizce enum değerlerinin Türkçesi. */
const ENUM_TR: Record<string, string> = {
  critical: "kritik",
  warning: "uyarı",
  info: "bilgi",
  high: "yüksek",
  medium: "orta",
  low: "düşük",
};

/**
 * TR temizlik geçişi: üreticiler (ve eski saklı kayıtlar) Türkçe cümleye ham
 * enum ("(critical)", "kritiklik: warning", "düzeyi: medium") veya noktalı
 * ondalık ("son değer 9.5", "tazelik 0.99") yazabiliyor. Enum'lar yalnızca
 * bilinen kalıplarda dönüştürülür; tarih, kimlik ve sürümlere dokunulmaz.
 */
function localizeTr(text: string): string {
  return text
    .replace(/\((critical|warning|info)\)/g, (_m, e) => `(${ENUM_TR[e]})`)
    .replace(/\[(critical|warning|info)\]/g, (_m, e) => `[${ENUM_TR[e]}]`)
    .replace(/(kritiklik|önem|seviye): (critical|warning|info)\b/g, (_m, k, e) => `${k}: ${ENUM_TR[e]}`)
    .replace(/(kanıt düzeyi|güven düzeyi|veri kalitesi|belirsizlik): (high|medium|low)\b/gi, (_m, k, e) => `${k}: ${ENUM_TR[e.toLowerCase()]}`)
    // Ondalık nokta → virgül. Tam 3 haneli kesir TR binlik ayracı olabilir
    // ("12.500"), dokunulmaz; tarih (03.12.2026), sürüm (v1.2), kimlik ve
    // model adları (qwen3.8) harf/nokta komşuluğu nedeniyle eşleşmez.
    .replace(/(?<![\w.,])(-?\d+)\.(\d{1,2}|\d{4,})(?![\w,]|\.\d)/g, "$1,$2");
}

/** Kayıtta Türkçe duran sabit can güvenliği adımı (`safety-steps.ts`). */
const SAFETY_STEP_KEYS = [
  "aiSafety.stepTitle", "aiSafety.stepAfter", "aiSafety.stepTradeoff",
  "aiSafety.caseCategory", "aiSafety.caseImpact", "aiSafety.caseConfidence", "aiSafety.caseSource",
  "aiSafety.alertBody", "aiSafety.alertBodyMachine", "aiSafety.alertBodyOther",
] as const;
for (const key of SAFETY_STEP_KEYS) EXACT_EN[t("tr", key)] = t("en", key);

export function localizeServerText(text: string | null | undefined, locale: Locale): string {
  if (text === null || text === undefined) return "";
  if (locale === "tr") return localizeTr(text);
  const exact = EXACT_EN[text.trim()];
  if (exact) return exact;
  let out = text;
  for (const [re, fn] of RULES) {
    re.lastIndex = 0;
    out = out.replace(re, (...args: unknown[]) => {
      const groups = args.slice(0, -2).map((g) => (g === undefined ? "" : String(g)));
      return fn(...groups);
    });
  }
  return out;
}

const TITLE_TEMPLATES: Record<SignalTitleKey, Record<Locale, (p: SignalTitleParams, l: Locale) => string>> = {
  "signal.threshold": {
    tr: (p, l) => `KPI riski: ${p.label} — Son değer ${p.level === "critical" ? "kritik eşik" : p.level === "warning" ? "uyarı eşiği" : "hedef"} aşıldı (${fmtNum(p.value as number, l)} ${p.op} ${fmtNum(p.limit as number, l)})`,
    en: (p, l) =>
      `KPI risk: ${p.label} — ${p.level === "target" ? "Latest value missed the target" : `Latest value breached the ${p.level === "critical" ? "critical" : "warning"} threshold`} (${fmtNum(p.value as number, l)} ${p.op} ${fmtNum(p.limit as number, l)})`,
  },
  "signal.trend": {
    tr: (p, l) => `KPI riski: ${p.label} — Son ${p.window} gözlemde ${p.rising ? "yükselen" : "düşen"} eğilim (%${fmtNum(p.pct as number, l, 1)})`,
    en: (p, l) => `KPI risk: ${p.label} — ${p.rising ? "Rising" : "Falling"} trend over the last ${p.window} observations (${fmtNum(p.pct as number, l, 1)}%)`,
  },
  "signal.anomalyZ": {
    tr: (p, l) => `KPI riski: ${p.label} — Son değer olağan aralığın dışında (z=${fmtNum(p.z as number, l, 1)})`,
    en: (p, l) => `KPI risk: ${p.label} — Latest value outside the usual range (z=${fmtNum(p.z as number, l, 1)})`,
  },
  "signal.forecast": {
    tr: (p, l) => `Tahmin riski: ${p.label} ~${p.days} gün içinde ${p.level === "critical" ? "kritik" : "uyarı"} eşiğini (${fmtNum(p.limit as number, l)}) aşabilir`,
    en: (p, l) => `Forecast risk: ${p.label} may breach the ${p.level === "critical" ? "critical" : "warning"} threshold (${fmtNum(p.limit as number, l)}) within ~${p.days} ${Number(p.days) === 1 ? "day" : "days"}`,
  },
  "signal.kpiAnomaly": {
    tr: (p, l) => `${p.classification === "opportunity" ? "KPI fırsatı" : p.classification === "risk" ? "KPI riski" : "KPI aykırısı"}: ${p.label} (${p.direction === "above" ? "üst" : "alt"} yönde, skor ${fmtNum(p.score as number, l, 1)})`,
    en: (p, l) => `${p.classification === "opportunity" ? "KPI opportunity" : p.classification === "risk" ? "KPI risk" : "KPI anomaly"}: ${p.label} (${p.direction === "above" ? "above" : "below"} baseline, score ${fmtNum(p.score as number, l, 1)})`,
  },
};

/**
 * Sinyal başlığı: payload'da `titleKey` + `titleParams` varsa şablondan, yoksa
 * eski Türkçe başlığın kalıp çevirisinden üretilir.
 */
export function signalTitleText(
  signal: { title: string; payload?: { titleKey?: unknown; titleParams?: unknown } | null },
  locale: Locale
): string {
  const key = signal.payload?.titleKey;
  const params = signal.payload?.titleParams;
  if (typeof key === "string" && key in TITLE_TEMPLATES && params && typeof params === "object") {
    return TITLE_TEMPLATES[key as SignalTitleKey][locale](params as SignalTitleParams, locale);
  }
  return localizeServerText(signal.title, locale);
}

/** Saklama için: anahtar + parametrelerden TR başlık (DB `title` sütunu geriye dönük uyum için TR kalır). */
export function signalTitleTr(key: SignalTitleKey, params: SignalTitleParams): string {
  return TITLE_TEMPLATES[key].tr(params, "tr");
}
