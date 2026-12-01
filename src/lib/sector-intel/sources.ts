import type { SourceRef } from "./types";

/**
 * Doğrulanmış kaynak kaydı. Her kayıt 2026-12-01'de web araması/yayıncı
 * sayfasıyla kontrol edildi; "proves" alanındaki sayılar kaynaktaki haliyle
 * yazıldı. İkincil aktarım kullanılan yerler "note" alanında belirtilir.
 */
export const SOURCES: SourceRef[] = [
  {
    id: "tuik-isgucu-2024",
    name: "İşgücü İstatistikleri 2024",
    publisher: "TÜİK",
    url: "https://www.capital.com.tr/haberler/tum-haberler/turkiyenin-2024-yili-is-gucu-istatistikleri-aciklandi",
    publishedAt: "2025-03",
    dataPeriod: "2024",
    geography: "Türkiye",
    tier: 1,
    proves:
      "2024'te işsizlik oranı %8,7; genç (15-24) işsizlik %16,3; atıl işgücü oranı %26,7 (3,9 puan artış).",
    confidence: "medium",
    note: "TÜİK bülteninin haber aktarımı (ikincil); resmî bülten data.tuik.gov.tr üzerinden teyit edilmeli.",
  },
  {
    id: "ticaret-eticaret-2024",
    name: "Türkiye'de E-Ticaretin Görünümü Raporu (2024 verisi)",
    publisher: "T.C. Ticaret Bakanlığı",
    url: "https://ticaret.gov.tr/duyurular/turkiyede-e-ticaretin-gorunumu-raporu-yayinlandi-06-05-2025",
    publishedAt: "2025-05-06",
    dataPeriod: "2024",
    geography: "Türkiye",
    tier: 1,
    proves:
      "2024'te e-ticaret hacmi %61,7 artışla 3 trilyon TL'yi aştı; genel ticarete oranı %19,1; 600.800 işletme e-ticaret yaptı; hızlı ticaretin payı %8,32.",
    confidence: "high",
  },
  {
    id: "fao-sofa-2019",
    name: "The State of Food and Agriculture 2019: Moving forward on food loss and waste reduction",
    publisher: "FAO",
    url: "https://openknowledge.fao.org/server/api/core/bitstreams/11f9288f-dc78-4171-8d02-92235b8d7dc7/content",
    publishedAt: "2019-10-14",
    dataPeriod: "2016",
    geography: "Küresel",
    tier: 2,
    proves:
      "Üretilen gıdanın ekonomik değer bazında yaklaşık %13,8'i hasat sonrasından perakende öncesine kadar (perakende hariç) kayboluyor.",
    confidence: "high",
    note: "Ağırlık değil ekonomik değer bazlı; perakende ve tüketici israfı hariç.",
  },
  {
    id: "fao-sofa-2023",
    name: "The State of Food and Agriculture 2023: Revealing the true cost of food",
    publisher: "FAO",
    url: "https://www.fao.org/agrifood-economics/publications/detail/en/c/1661488/",
    publishedAt: "2023-11-06",
    dataPeriod: "2020",
    geography: "Küresel (154 ülke)",
    tier: 2,
    proves:
      "Tarım-gıda sistemlerinin gizli maliyetleri en az 10 trilyon (merkezi tahmin 12,7 trilyon) 2020 SAGP doları; %70'ten fazlası sağlıksız beslenme kaynaklı.",
    confidence: "high",
  },
  {
    id: "unep-fwi-2024",
    name: "Food Waste Index Report 2024",
    publisher: "UNEP / WRAP",
    url: "https://www.unep.org/resources/publication/food-waste-index-report-2024",
    publishedAt: "2024-03-27",
    dataPeriod: "2022",
    geography: "Küresel",
    tier: 2,
    proves:
      "2022'de 1,05 milyar ton gıda israf edildi (tüketiciye sunulan gıdanın %19'u); hanehalkı %60, yiyecek hizmetleri %28, perakende %12.",
    confidence: "high",
  },
  {
    id: "wb-lpi-2023",
    name: "Logistics Performance Index 2023 (Connecting to Compete 2023)",
    publisher: "Dünya Bankası",
    url: "https://lpi.worldbank.org/international/global",
    publishedAt: "2023-04",
    dataPeriod: "2022-2023",
    geography: "Türkiye / Küresel",
    tier: 2,
    proves: "Türkiye 139 ülke arasında 3,4 puanla 38. sırada; zamanında teslim alt endeksi 3,6.",
    confidence: "high",
    note: "2023 metodolojisi 2018'den farklı; sıralamalar doğrudan karşılaştırılamaz.",
  },
  {
    id: "wb-grade-2023",
    name: "GRADE Report: February 6, 2023 Kahramanmaraş Earthquakes – Türkiye",
    publisher: "Dünya Bankası / GFDRR",
    url: "https://www.worldbank.org/en/news/press-release/2023/02/27/earthquake-damage-in-turkiye-estimated-to-exceed-34-billion-world-bank-disaster-assessment-report",
    publishedAt: "2023-02-27",
    dataPeriod: "2023",
    geography: "Türkiye",
    tier: 2,
    proves:
      "6 Şubat depremlerinin doğrudan fiziksel hasarı 34,2 milyar ABD doları (2021 GSYH'nin %4'ü); hasarın %53'ü (18 milyar $) konut binalarında; yeniden yapım maliyeti bunun iki katına çıkabilir.",
    confidence: "high",
  },
  {
    id: "wb-whataswaste-2018",
    name: "What a Waste 2.0: A Global Snapshot of Solid Waste Management to 2050",
    publisher: "Dünya Bankası",
    url: "https://documents.worldbank.org/en/publication/documents-reports/documentdetail/697271544470229584/what-a-waste-2-0-a-global-snapshot-of-solid-waste-management-to-2050",
    publishedAt: "2018-09",
    dataPeriod: "2016",
    geography: "Küresel",
    tier: 2,
    proves:
      "2016'da 2,01 milyar ton belediye katı atığı; iş-her-zamanki-gibi senaryoda 2050'de 3,40 milyar ton (%70 artış); en az %33'ü çevresel olarak güvenli yönetilmiyor.",
    confidence: "high",
    note: "Eski veri; daha yeni bir baskı (What a Waste 3.0) ikincil kaynaklarda anılıyor, doğrulanmadı.",
  },
  {
    id: "oecd-sme-2023",
    name: "OECD SME and Entrepreneurship Outlook 2023",
    publisher: "OECD",
    url: "https://www.oecd.org/en/publications/oecd-sme-and-entrepreneurship-outlook-2023_342b8564-en.html",
    publishedAt: "2023-06",
    dataPeriod: "2021",
    geography: "OECD",
    tier: 2,
    proves:
      "Bulut hizmeti satın alma: küçük işletme %39,3, orta %55,5, büyük %72,5; birçok ülkede küçük işletmelerin %10'undan azı çalışanına BİT eğitimi veriyor (büyüklerde %40-80).",
    confidence: "high",
  },
  {
    id: "oecd-hag-2025",
    name: "Health at a Glance 2025: Hospital beds and occupancy",
    publisher: "OECD",
    url: "https://www.oecd.org/en/publications/2025/11/health-at-a-glance-2025_a894f72e/full-report/hospital-beds-and-occupancy_152d839e.html",
    publishedAt: "2025-11",
    dataPeriod: "2023",
    geography: "OECD",
    tier: 2,
    proves:
      "Tedavi edici yatak doluluk oranı OECD ortalaması %72; ~%85 yatak sıkıntısı riskini sınırlamak için sık kullanılan üst sınır (NICE, 2018).",
    confidence: "high",
  },
  {
    id: "oecd-eag-2024",
    name: "Education at a Glance 2024 — Who are the teachers and where do countries stand in terms of teacher shortages?",
    publisher: "OECD",
    url: "https://www.oecd.org/en/publications/2024/09/education-at-a-glance-2024_5ea68448/full-report/who-are-the-teachers-and-where-do-countries-stand-in-terms-of-teacher-shortages_daa506a0.html",
    publishedAt: "2024-09",
    dataPeriod: "2022/23",
    geography: "OECD (21 sistem)",
    tier: 2,
    proves:
      "Verisi olan 21 ülkeden 18'i nitelikli ortaöğretim öğretmeni açığı bildiriyor; Türkiye açık bildirmeyen istisnalar arasında. Öğretmenlerin yaşı yükseliyor (lise düzeyinde %41'i 50+).",
    confidence: "high",
  },
  {
    id: "ilo-weso-2025",
    name: "World Employment and Social Outlook: Trends 2025",
    publisher: "ILO",
    url: "https://www.ilo.org/sites/default/files/2025-01/WESO25_Trends_Report_EN.pdf",
    publishedAt: "2025-01-16",
    dataPeriod: "2024",
    geography: "Küresel",
    tier: 2,
    proves: "Küresel işsizlik 2024'te %5'te sabit; genç işsizliği %12,6 ile yüksek kalmaya devam ediyor.",
    confidence: "high",
  },
  {
    id: "ilo-osh-2023",
    name: "A Call for Safer and Healthier Working Environments",
    publisher: "ILO",
    url: "https://www.ilo.org/media/358981/download",
    publishedAt: "2023-11-27",
    dataPeriod: "2019",
    geography: "Küresel",
    tier: 2,
    proves:
      "2019'da 2,93 milyon işle ilgili ölüm; ölümcül iş kazası oranına göre en tehlikeli sektörler madencilik/taş ocakçılığı, inşaat ve kamu hizmetleri (utilities).",
    confidence: "high",
  },
  {
    id: "iea-weo-2024",
    name: "World Energy Outlook 2024",
    publisher: "IEA",
    url: "https://www.iea.org/reports/world-energy-outlook-2024/executive-summary",
    publishedAt: "2024-10-16",
    dataPeriod: "2010-2023",
    geography: "Küresel",
    tier: 2,
    proves:
      "2010'dan beri elektrik talebi yılda ortalama %2,7, toplam enerji talebi %1,4 arttı; elektrik talep artışının (soğutma, elektrikli ulaşım, veri merkezleri) hızlanması bekleniyor.",
    confidence: "high",
  },
  {
    id: "untourism-barometer-2025-01",
    name: "World Tourism Barometer, January 2025",
    publisher: "UN Tourism",
    url: "https://pre-webunwto.s3.eu-west-1.amazonaws.com/s3fs-public/2025-01/UNWTO_Barom25_01_January_EXCERPT_v3.pdf",
    publishedAt: "2025-01-20",
    dataPeriod: "2024",
    geography: "Küresel",
    tier: 2,
    proves:
      "2024'te ~1,4 milyar uluslararası turist (2023'e göre +%11); salgın öncesi seviyenin %99'u.",
    confidence: "high",
  },
  {
    id: "unesco-creativity-2022",
    name: "Re|Shaping Policies for Creativity: Addressing culture as a global public good (2022)",
    publisher: "UNESCO",
    url: "https://www.unesco.org/reports/reshaping-creativity/2022/en",
    publishedAt: "2022-02",
    dataPeriod: "2014-2020",
    geography: "Küresel (GSYH payı 77 ülke)",
    tier: 2,
    proves:
      "Kültür ve yaratıcı sektörler küresel GSYH'nin %3,1'i ve istihdamın %6,2'si; 2020'de bu sektörlerde küresel olarak 10 milyon iş kaybedildi.",
    confidence: "medium",
    note: "İstihdam verisi 2014'e ait ve güncellenmemiş; GSYH payı 77 ülkeye dayanıyor.",
  },
  {
    id: "eurostat-ict-2024",
    name: "ICT specialists – statistics on hard-to-fill vacancies in enterprises",
    publisher: "Eurostat",
    url: "https://ec.europa.eu/eurostat/statistics-explained/index.php?title=ICT_specialists_-_statistics_on_hard-to-fill_vacancies_in_enterprises",
    publishedAt: "2024-12",
    dataPeriod: "2023",
    geography: "AB",
    tier: 2,
    proves:
      "2023'te BİT uzmanı işe almaya çalışan AB işletmelerinin %57,5'i bu pozisyonları doldurmakta zorlandı.",
    confidence: "high",
  },
  {
    id: "acea-2021",
    name: "Economic and Market Report — State of the EU auto industry, Full-year 2021",
    publisher: "ACEA",
    url: "https://www.acea.auto/files/economic_and_market_report-full-year_2021.pdf",
    publishedAt: "2022-03",
    dataPeriod: "2021",
    geography: "Avrupa",
    tier: 3,
    proves: "Yarı iletken kıtlığı nedeniyle Avrupa binek otomobil üretimi 2021'de %5,7 daraldı.",
    confidence: "high",
  },
  {
    id: "euratex-2024q4",
    name: "Euratex apparel and textile industry economic update: Q4 2024",
    publisher: "EURATEX (UKFT aktarımı)",
    url: "https://ukft.org/news/euratex-apparel-and-textile-industry-economic-update-q4-2024-and-outlook-for-2025",
    publishedAt: "2025",
    dataPeriod: "2024 Ç4",
    geography: "AB",
    tier: 3,
    proves:
      "Avrupa'da enerji maliyetleri Asya ve Kuzey Amerika'ya göre kalıcı olarak yüksek; tekstil üretimi üst üste 11. çeyrek düştü.",
    confidence: "medium",
    note: "Birlik raporunun üye kuruluş aktarımı.",
  },
  {
    id: "mgi-construction-2017",
    name: "Reinventing construction: A route to higher productivity",
    publisher: "McKinsey Global Institute",
    url: "https://www.mckinsey.com/capabilities/operations/our-insights/improving-construction-productivity",
    publishedAt: "2017-02",
    dataPeriod: "1995-2014",
    geography: "Küresel",
    tier: 5,
    proves:
      "İnşaatta işgücü verimliliği artışı yılda ortalama %1 (toplam ekonomi %2,8, imalat %3,6).",
    confidence: "medium",
    note: "Eski veri; yön göstergesi olarak kullanılmalı.",
  },
  {
    id: "ihl-distortion-2023",
    name: "Inventory Distortion study 2023",
    publisher: "IHL Group (Retail TouchPoints aktarımı)",
    url: "https://www.retailtouchpoints.com/features/industry-insights/ihl-study-inventory-distortion-will-cost-retailers-1-77-trillion-in-2023",
    publishedAt: "2023",
    dataPeriod: "2023",
    geography: "Küresel perakende",
    tier: 5,
    proves:
      "Stok dengesizliği perakendeye 1,77 trilyon $ maliyet: stoksuzluk 1,2 trilyon $ (%68), fazla stok 562 milyar $; en büyük neden tedarikçi sorunları (418 milyar $).",
    confidence: "medium",
    note: "Danışmanlık tahmini; fazla stok rakamı bazı kaynaklarda 572 milyar $.",
  },
  {
    id: "atradius-tr-2025",
    name: "Payment Practices Barometer — B2B payment practices trends Türkiye 2025",
    publisher: "Atradius",
    url: "https://atradiuscollections.com/us/knowledge-and-research/reports/b2b-payment-practices-trends-t%C3%BCrkiye-2025",
    publishedAt: "2025",
    dataPeriod: "2025",
    geography: "Türkiye",
    tier: 5,
    proves:
      "Türkiye'de B2B faturaların ortalama %61'i geç ödeniyor (önceki yıla göre artış); şüpheli alacaklar faturaların ~%10'u; tarım-gıdada geç ödeme %59.",
    confidence: "medium",
    note: "Kredi sigortacısı anketi; örneklem büyüklüğü raporda.",
  },
  {
    id: "allianz-chips-2022",
    name: "European auto sector: the EUR100bn cost of missing chips",
    publisher: "Allianz Research",
    url: "https://www.allianz.com/en/economic_research/insights/publications/specials_fmo/Europe-automotives.html",
    publishedAt: "2022-09-13",
    dataPeriod: "2021-2022",
    geography: "Avrupa",
    tier: 5,
    proves:
      "Çip kıtlığı Avrupa otomotivine 2021-2022'de ~100 milyar € katma değer kaybettirdi; küresel üretim açığı 2019'a göre 18 milyon aracın üzerinde.",
    confidence: "medium",
  },
  {
    id: "ibm-breach-2024",
    name: "Cost of a Data Breach Report 2024",
    publisher: "IBM / Ponemon",
    url: "https://www.ibm.com/think/insights/cost-of-a-data-breach-2024-financial-industry",
    publishedAt: "2024-07",
    dataPeriod: "2023-03 / 2024-02",
    geography: "Küresel (604 kuruluş)",
    tier: 5,
    proves:
      "Ortalama veri ihlali maliyeti 4,88 milyon $; finans sektöründe 6,08 milyon $ (ortalamanın %22 üstü); sağlıkta 9,77 milyon $.",
    confidence: "medium",
    note: "2025 raporu ortalamayı 4,44 milyon $ olarak verdi (ikincil kaynak).",
  },
  {
    id: "swissre-sigma-2025",
    name: "sigma 1/2025: Natural catastrophes — insured losses on trend to USD 145 billion in 2025",
    publisher: "Swiss Re Institute",
    url: "https://www.swissre.com/institute/research/sigma-research/sigma-2025-01-natural-catastrophes-trend.html",
    publishedAt: "2025-04",
    dataPeriod: "2024",
    geography: "Küresel",
    tier: 5,
    proves:
      "2024'te doğal afet sigortalı kayıpları 137 milyar $; ekonomik kayıplar 318 milyar $, bunun %57'si sigortasız (181 milyar $ koruma açığı).",
    confidence: "high",
  },
  {
    id: "gartner-procurement-2024",
    name: "Gartner Survey Shows Supply Disruption is Top Risk to Procurement's Future Success",
    publisher: "Gartner",
    url: "https://www.gartner.com/en/newsroom/press-releases/2024-10-17-gartner-survey-shows-supply-disruption-is-top-risk-to-procurements-future-success",
    publishedAt: "2024-10-17",
    dataPeriod: "2024-06/07",
    geography: "Küresel (258 satın alma lideri)",
    tier: 5,
    proves:
      "Satın alma liderlerinin %42'si tedarik kesintisini en büyük ilk üç risk arasında sayıyor; makroekonomik riskler %33.",
    confidence: "medium",
  },
];

export const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

/**
 * Kaynağın güncelliği (bugüne göre). Tahmini gerçek gibi sunmamak için eski
 * kaynak arayüzde açıkça işaretlenir.
 */
export function sourceFreshness(
  publishedAt: string,
  now: Date = new Date()
): "current" | "aging" | "stale" {
  const [y, m] = publishedAt.split("-").map(Number);
  const published = new Date(Date.UTC(y, (m ?? 7) - 1, 1));
  const months = (now.getTime() - published.getTime()) / (30.44 * 24 * 3600 * 1000);
  if (months <= 12) return "current";
  if (months <= 36) return "aging";
  return "stale";
}
