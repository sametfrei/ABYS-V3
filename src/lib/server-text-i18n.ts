import type { Locale } from "./i18n";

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
};

type Rule = [RegExp, (...m: string[]) => string];

/** Sırası önemlidir: uzun/özel kalıplar önce. Her kalıp bir üretici şablonunun karşılığıdır. */
const RULES: Rule[] = [
  // --- Ask ABYS KPI cevapları (ask/route.ts, ask-kpi-evidence.ts) ---
  [/^Sorunuzla eşleşen kayıtlı KPI verisi bulunamadı; bu konuda sayısal sonuç üretilmedi\. Kayıtlı KPI'lar: (.+)\.$/g, (_m, list) =>
    `No recorded KPI data matched your question; no numeric result was produced. Registered KPIs: ${list}.`],
  [/^Kayıtlı KPI etiketleri: (.+)$/g, (_m, list) => `Registered KPI labels: ${list}`],
  [/^(\d+) açık sinyal izleniyor\.$/g, (_m, n) => `${n} open ${n === "1" ? "signal is" : "signals are"} being tracked.`],
  [/: son değer ([-\d.,]+) \((\d{4}-\d{2}-\d{2})\)/g, (_m, v, d) => `: latest value ${enNum(v)} (${d})`],
  [/Kurum \(elle giriş \/ dosya\)/g, () => "Organization (manual entry / file)"],
  [/; kaynak: /g, () => "; source: "],
  [/(^|; )([^.;:]+?) son değeri ([-\d.,]+)\.$/g, (_m, pre, label, v) => `${pre}Latest value of ${label}: ${enNum(v)}.`],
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
  [/^Tahmin kanıt düzeyi: (\w+)\.$/g, (_m, l) => `Forecast evidence level: ${l}.`],
  [/(\d+) kanıt \((\d+) şirket verisi, (\d+) sektör referansı\); kanıt gücü ([\d.,]+)\./g, (_m, n, a, b, st) =>
    `${n} evidence items (${a} company data, ${b} sector reference); evidence strength ${enNum(st)}.`],
  [/Veri kapsamı: (\d+)\/(\d+) gerekli KPI mevcut \(([\d.,]+)\)\./g, (_m, a, b, r) => `Data coverage: ${a}/${b} required KPIs present (${enNum(r)}).`],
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

export function localizeServerText(text: string | null | undefined, locale: Locale): string {
  if (text === null || text === undefined) return "";
  if (locale === "tr") return text;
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
