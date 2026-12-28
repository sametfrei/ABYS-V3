import type { SectorId } from "./sectors";

/**
 * Sektör bilgi paketi: modelin "iş alanında zeki" olmasını sağlayan
 * eşik değerler, maliyet katsayıları ve süreç normları.
 *
 * İlke: model sayı UYDURMAZ — sayısal tahmin gerekiyorsa ya operasyonel
 * verideki sayıları ya da buradaki katsayıları kullanır. Çarpma/projeksiyon
 * gibi hesaplar modele bırakılmaz; REFERANS HESAPLAR bölümünü bu dosyadaki
 * kod üretir, model hazır sonucu alıntılar.
 *
 * Değerler sektör ortalaması varsayılanlardır (dayanak her satırda yazar);
 * şirkete özel değerlerle güncellenmesi hedeflenir.
 */

export interface CostFactor {
  label: string;
  value: number;
  unit: string; // "€/dk", "TL/saat" gibi
  basis: string; // dayanak — bu sayı nereden geliyor
  /** Verilirse kod tarafında referans hesap üretilir: steps × value */
  reference?: { stepLabel: string; steps: number[] };
}

export interface KnowledgePack {
  thresholds: string[]; // eşikler ve kurallar
  costFactors: CostFactor[];
  norms: string[]; // süreç normları
}

const PACKS: Partial<Record<SectorId, KnowledgePack>> = {
  aviation: {
    thresholds: [
      "Dar gövde turnaround hedefi 45 dk; 60 dk üzeri gecikmeler rotasyonun sonraki bacaklarına yayılma eğilimindedir.",
      "CTOT (slot) toleransı -5/+10 dk; pencere kaçırılırsa yeni slot tipik olarak +30 dk ve üzeridir.",
      "İç hat transfer için minimum bağlantı süresi ~40 dk; altında kalan bağlantılar riskli sayılır.",
      "Tazminat eşiği (EU261/SHY-Yolcu): varışta 3 saat ve üzeri gecikme — uçuş mesafesine göre yolcu başı 250-600 €.",
      "Vardiya devri sırasında yer hizmeti kapasitesi geçici düşer (tipik 10-15 dk).",
    ],
    costFactors: [
      {
        label: "Rötar dakika maliyeti (dar gövde, tüm kalemler)",
        value: 100,
        unit: "€/dk",
        basis: "EUROCONTROL ortalama taktik gecikme maliyeti — sektör ortalaması varsayılan",
        reference: { stepLabel: "dk rötar", steps: [15, 30, 60] },
      },
      {
        label: "Rush (uçağa yetişmeyen transfer) bagaj işlem maliyeti",
        value: 50,
        unit: "€/bagaj",
        basis: "Sektör ortalaması varsayılan",
        reference: { stepLabel: "bagaj", steps: [14] },
      },
    ],
    norms: [
      "Turnaround kritik yolu çoğunlukla boarding'dir; bagaj ve yakıt paralel ilerler.",
      "Tek yakıt aracı iki uçağı sıralı besler: ikinci uçak için tipik ek bekleme 20-30 dk.",
      "Uzak park pozisyonu, körüklü kapıya göre boarding süresini tipik 10-15 dk uzatır (otobüs turu).",
    ],
  },
  manufacturing: {
    thresholds: [
      "Hurda oranında %2 üzeri sapma kök neden araştırması gerektirir.",
      "Montaj hattı beslemesinde 8 saatin altındaki stok kritik seviye kabul edilir.",
      "Ceza maddeli siparişlerde tipik gecikme cezası: sözleşme bedelinin haftalık %0,5-1'i.",
    ],
    costFactors: [
      {
        label: "Hat duruş maliyeti",
        value: 5000,
        unit: "TL/saat",
        basis: "Örnek varsayılan — şirket verisiyle güncellenmeli",
        reference: { stepLabel: "saat duruş", steps: [1, 4, 8] },
      },
      {
        label: "Sözleşme cezalı sipariş gecikme cezası",
        value: 6000,
        unit: "TL/gün gecikme",
        basis:
          "Sektör tipik/tahmini değer — sözleşme bedelinin haftalık %0,5-1'i eşiğinden türetilmiş günlük karşılık; gerçek sözleşme değeriyle güncellenmeli",
        reference: { stepLabel: "gün gecikme", steps: [1, 2, 3] },
      },
      {
        label: "Hurda (ıskarta) parça birim maliyeti",
        value: 350,
        unit: "TL/parça",
        basis: "Sektör tipik/tahmini değer — CNC işlenmiş parça malzeme+işçilik ortalaması",
        reference: { stepLabel: "ıskarta parça", steps: [5, 10] },
      },
      {
        label: "Hızlandırılmış (ekspres) tedarik/kaplama ek maliyeti",
        value: 20,
        unit: "% sipariş bedeli",
        basis: "Sektör tipik/tahmini değer — tedarikçi ekspres hizmet priminin ortalaması",
      },
      {
        label: "Fazla mesai (ek vardiya) işçilik maliyeti",
        value: 450,
        unit: "TL/saat",
        basis: "Sektör tipik/tahmini değer — normal ücretin ek mesai zammı dahil ortalaması",
        reference: { stepLabel: "saat fazla mesai", steps: [4, 8] },
      },
    ],
    norms: [
      "Darboğaz tezgahta kuyruk normalin 2 katını aşarsa teslim tarihleri yeniden planlanmalıdır.",
      "Operatör yoğunluğu ile hurda oranı koreledir; %95 üzeri doluluk kalite riskini artırır.",
    ],
  },
  logistics: {
    thresholds: [
      "AETR: kesintisiz sürüş max 4,5 saat, günlük sürüş max 9 saat; ihlal cezası ve güvenlik riski yüksektir.",
      "Soğuk zincirde sıcaklık payı aşılırsa yük sigorta kapsamı dışına çıkabilir.",
      "SLA kesim saatine 2 saatten az pay kalan teslimatlar kritik kabul edilir.",
    ],
    costFactors: [
      {
        label: "Araç bekleme/rölanti maliyeti",
        value: 400,
        unit: "TL/saat",
        basis: "Örnek varsayılan — şirket verisiyle güncellenmeli",
        reference: { stepLabel: "saat bekleme", steps: [2, 4] },
      },
      {
        label: "SLA kesim saati kaçırma cezası",
        value: 750,
        unit: "TL/teslimat",
        basis: "Sektör tipik/tahmini değer — kurumsal SLA sözleşmelerindeki tipik ceza maddesi ortalaması",
        reference: { stepLabel: "kaçırılan teslimat", steps: [6, 46] },
      },
      {
        label: "Soğuk zincir sıcaklık payı aşım fire maliyeti",
        value: 1200,
        unit: "TL/teslimat",
        basis: "Sektör tipik/tahmini değer — frigorifik yük bozulma/sigorta kapsam dışı kalma ortalaması",
        reference: { stepLabel: "frigorifik teslimat", steps: [6] },
      },
      {
        label: "AETR (sürücü süre) ihlali idari para cezası",
        value: 5000,
        unit: "TL/ihlal",
        basis: "Sektör tipik/tahmini değer — kara yolu taşımacılığı idari para cezası ortalaması",
      },
      {
        label: "Devir noktası (araç değişimi) ek operasyon maliyeti",
        value: 600,
        unit: "TL/devir",
        basis: "Sektör tipik/tahmini değer — buluşma noktası yakıt+zaman ek maliyeti ortalaması",
      },
    ],
    norms: [
      "Ana hat gecikmesi aktarma deposundaki dağıtım turlarına katlanarak yayılır (1 saat ana hat ≈ 2-3 saat ağ etkisi).",
      "Devir noktalı araç değişimi, sürücü süre ihlalinden her zaman daha ucuzdur.",
    ],
  },
  customerops: {
    // Sayısal eşik/maliyet yok: SLA hedefi, eskalasyon sınırı ve maliyetler kurumdan gelir.
    thresholds: [
      "Sayısal eşik, hedef ve maliyet katsayısı tanımlı değildir; kurumun kendi KPI tanımı veya ölçülmüş verisiyle girilmelidir.",
      "SLA hedefi ve eskalasyon sınırı kurumun müşteri sözleşmesinden veya KPI tanımından alınır; ABYS varsayılan hedef kullanmaz.",
      "Ortalama görüşme süresindeki ani artış önce sistem/altyapı ve süreç değişiklikleriyle kontrol edilir; tek başına temsilci performansı sayılmaz.",
    ],
    costFactors: [],
    norms: [
      "Kesim günü gibi öngörülebilir pikler için vardiya planı kurumun geçmiş çağrı hacmi verisine göre önceden ayarlanır.",
      "Yetkinlik darboğazında (teknik kuyruk) genel takviye sorunu çözmez; çapraz eğitimli temsilci gerekir.",
    ],
  },
  food: {
    // Sayısal eşik yok: kurum verisi olmadan genel fırın normu uydurulmaz.
    thresholds: [
      "Satılmayan ürün oranındaki artış, ertesi günün üretim planı düşürülmeden önce satış noktası (POS) verisiyle doğrulanmalıdır.",
      "Hammadde fire oranındaki ani artış önce reçete/tartım ve fırın sıcaklık kayıtlarıyla kontrol edilir; tek başına tedarikçi sorunu sayılmaz.",
    ],
    costFactors: [],
    norms: [
      "Raf ömrü kısa ürünlerde (ekmek, simit, pasta) üretim gün içi satış hızına göre partilere bölünür; tek seferde gün boyu üretim fireyi artırır.",
      "Gıda güvenliği sapmasında (HACCP kritik kontrol noktası) ürün güvenliği kararı maliyet optimizasyonundan önce verilir.",
    ],
  },
  retail: {
    thresholds: [
      "Kampanya ürününde kalan stok / günlük satış hızı < 2 gün ise stockout riski kritiktir.",
      "Stockout durumunda ikame ürüne dönüş tipik %30-35; kalan talep kaybedilir.",
    ],
    costFactors: [
      {
        label: "Hızlandırılmış tedarik ek maliyeti",
        value: 18,
        unit: "% sipariş bedeli",
        basis: "Örnek varsayılan — tedarikçi sözleşmesine göre güncellenmeli",
      },
    ],
    norms: ["Depolar arası dengeleme (1 gün), mağazalar arası transferden (2+ gün) her zaman önce değerlendirilmelidir."],
  },
  finance: {
    thresholds: [
      "30+ gün gecikme oranında 6 haftada %30 üzeri artış erken müdahale eşiğidir.",
      "Kısmi ödeme davranışındaki artış, tam temerrüdün öncü göstergesidir (tipik 2-3 ay önden).",
      "Erken yeniden yapılandırmada kurtarma oranı, geç kalınana göre yaklaşık 2 kat yüksektir.",
    ],
    costFactors: [],
    norms: ["Konsantrasyon limiti %85 üzerindeyken aynı sektöre yeni risk alınması limit ihlali doğurabilir."],
  },
  health: {
    thresholds: [
      "Yoğun bakım doluluğu %85 üzeri: elektif vaka planı gözden geçirilmeli; %90 üzeri: sevk/taburcu aksiyonu şart.",
      "Viral dalga gecelerinde 02:00-05:00 arası ek yoğun bakım talebi tipik 2-3 hastadır.",
    ],
    costFactors: [],
    norms: [
      "Taburcu edilebilir hastaların sabah vizitesi beklenmeden değerlendirilmesi, en hızlı kapasite kazanım yoludur.",
      "Ek çağrı personelinin ulaşım süresi kapasiteye dahil edilmeden plan yapılmaz.",
    ],
  },
  energy: {
    // Sayısal eşik/maliyet yok: yük sınırları, tarifeler ve piyasa primleri kurumdan gelir.
    thresholds: [
      "Sayısal eşik, hedef ve maliyet katsayısı tanımlı değildir; kurumun kendi KPI tanımı veya ölçülmüş verisiyle girilmelidir.",
      "Trafo ve hat yük sınırları ekipman üreticisi ve kurum işletme talimatından alınır; ABYS genel bir yük eşiği varsaymaz.",
      "Kritik yük (hastane, veri merkezi) barındıran bölgede planlı kesinti son çaredir.",
    ],
    costFactors: [],
    norms: ["Yük aktarımı manevrası ekip sahaya varmadan başlatılamaz; ekip yol süresi karar zamanlamasının parçasıdır."],
  },
  agri: {
    // Sayısal eşik/maliyet yok: nem sınırı, kayıp oranı ve maliyetler kurum verisinden gelir.
    thresholds: [
      "Sayısal eşik, hedef ve maliyet katsayısı tanımlı değildir; kurumun kendi KPI tanımı veya ölçülmüş verisiyle girilmelidir.",
      "Hasat penceresi kalan alan ve kurumun ölçtüğü günlük hasat kapasitesiyle, hava tahmini dikkate alınarak planlanır.",
      "Nemli hasatta kurutma maliyeti ve fire artar; büyüklüğü kurumun kendi kurutma ve kayıp kayıtlarından alınmalıdır.",
    ],
    costFactors: [],
    norms: ["Gece vardiyası yalnızca aydınlatmalı makinelerle planlanabilir."],
  },
  other: {
    // Kaynaksız genel kural konmaz: "%5 gecikme cezası" ve "%90 doluluk" kira, iade ve kur
    // sorularının cevabına olgu diye sızdı (40 soruluk kör deneme, Aralık 2026).
    thresholds: [
      "Bu kurum için tanımlı eşik, ceza oranı veya maliyet katsayısı yoktur; yalnızca operasyonel verideki sayılar kullanılır.",
    ],
    costFactors: [],
    norms: [],
  },
};

function formatNumber(n: number): string {
  return n.toLocaleString("tr-TR");
}

/**
 * Sektörün bilgi paketini prompt'a girecek metin bloğuna çevirir.
 * REFERANS HESAPLAR bölümündeki çarpımlar burada, kodda yapılır —
 * model hazır sonucu alıntılar, kendisi hesap yapmaz.
 */
export function buildKnowledgeBlock(sectorId: SectorId): string {
  const pack = PACKS[sectorId] ?? PACKS.other;
  if (!pack) return "";

  const parts: string[] = [];

  if (pack.thresholds.length > 0) {
    parts.push("Eşikler ve kurallar:\n" + pack.thresholds.map((t) => `- ${t}`).join("\n"));
  }

  if (pack.costFactors.length > 0) {
    parts.push(
      "Maliyet katsayıları (dayanağıyla):\n" +
        pack.costFactors
          .map((f) => `- ${f.label}: ${formatNumber(f.value)} ${f.unit} (${f.basis})`)
          .join("\n")
    );

    const refs = pack.costFactors
      .filter((f) => f.reference)
      .flatMap((f) =>
        f.reference!.steps.map((s) => {
          const total = s * f.value;
          const currency = f.unit.split("/")[0];
          return `- ${s} ${f.reference!.stepLabel} ≈ ${formatNumber(total)} ${currency} (${s} × ${formatNumber(f.value)} ${f.unit} — ${f.label})`;
        })
      );
    if (refs.length > 0) {
      parts.push("REFERANS HESAPLAR (kod tarafından hesaplandı, doğrudan alıntılanabilir):\n" + refs.join("\n"));
    }
  }

  if (pack.norms.length > 0) {
    parts.push("Süreç normları:\n" + pack.norms.map((n) => `- ${n}`).join("\n"));
  }

  return parts.join("\n\n");
}
