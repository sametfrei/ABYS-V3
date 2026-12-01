import type { NaceNode } from "./types";

/**
 * NACE Rev. 2 (AB ekonomik faaliyet sınıflaması; TÜİK de kullanır):
 * 21 bölüm (A–U), 88 bölüm (division, 01–99). Ek olarak resmî sınıflamada
 * birden çok koda yayılan "odak alt sektörler" (e-ticaret, savunma-havacılık,
 * biyoteknoloji, afet yönetimi vb.) ilgili NACE sınıflarına bağlanır.
 */
const S = (code: string, nameTr: string, nameEn: string): NaceNode => ({ code, section: code, nameTr, nameEn, level: "section" });
const D = (section: string, code: string, nameTr: string, nameEn: string): NaceNode => ({ code, section, nameTr, nameEn, level: "division" });
const F = (section: string, code: string, nameTr: string, nameEn: string, naceRefs: string[]): NaceNode => ({ code, section, nameTr, nameEn, level: "focus", naceRefs });

export const NACE_NODES: NaceNode[] = [
  S("A", "Tarım, ormancılık ve balıkçılık", "Agriculture, forestry and fishing"),
  D("A", "01", "Bitkisel ve hayvansal üretim, avcılık", "Crop and animal production, hunting"),
  D("A", "02", "Ormancılık ve tomrukçuluk", "Forestry and logging"),
  D("A", "03", "Balıkçılık ve su ürünleri yetiştiriciliği", "Fishing and aquaculture"),

  S("B", "Madencilik ve taş ocakçılığı", "Mining and quarrying"),
  D("B", "05", "Kömür ve linyit çıkartılması", "Mining of coal and lignite"),
  D("B", "06", "Ham petrol ve doğal gaz çıkarımı", "Extraction of crude petroleum and natural gas"),
  D("B", "07", "Metal cevherleri madenciliği", "Mining of metal ores"),
  D("B", "08", "Diğer madencilik ve taş ocakçılığı", "Other mining and quarrying"),
  D("B", "09", "Madenciliği destekleyici hizmet faaliyetleri", "Mining support service activities"),

  S("C", "İmalat", "Manufacturing"),
  D("C", "10", "Gıda ürünleri imalatı", "Manufacture of food products"),
  D("C", "11", "İçecek imalatı", "Manufacture of beverages"),
  D("C", "12", "Tütün ürünleri imalatı", "Manufacture of tobacco products"),
  D("C", "13", "Tekstil ürünleri imalatı", "Manufacture of textiles"),
  D("C", "14", "Giyim eşyası imalatı", "Manufacture of wearing apparel"),
  D("C", "15", "Deri ve ilgili ürünlerin imalatı", "Manufacture of leather and related products"),
  D("C", "16", "Ağaç, ağaç ürünleri ve mantar ürünleri imalatı (mobilya hariç)", "Manufacture of wood and products of wood and cork"),
  D("C", "17", "Kâğıt ve kâğıt ürünleri imalatı", "Manufacture of paper and paper products"),
  D("C", "18", "Kayıtlı medyanın basılması ve çoğaltılması", "Printing and reproduction of recorded media"),
  D("C", "19", "Kok ve rafine petrol ürünleri imalatı", "Manufacture of coke and refined petroleum products"),
  D("C", "20", "Kimyasalların ve kimyasal ürünlerin imalatı", "Manufacture of chemicals and chemical products"),
  D("C", "21", "Temel eczacılık ürünleri ve preparatları imalatı", "Manufacture of basic pharmaceutical products and preparations"),
  D("C", "22", "Kauçuk ve plastik ürünlerin imalatı", "Manufacture of rubber and plastic products"),
  D("C", "23", "Diğer metalik olmayan mineral ürünlerin imalatı", "Manufacture of other non-metallic mineral products"),
  D("C", "24", "Ana metal sanayii", "Manufacture of basic metals"),
  D("C", "25", "Fabrikasyon metal ürünleri imalatı (makine ve teçhizat hariç)", "Manufacture of fabricated metal products"),
  D("C", "26", "Bilgisayar, elektronik ve optik ürünlerin imalatı", "Manufacture of computer, electronic and optical products"),
  D("C", "27", "Elektrikli teçhizat imalatı", "Manufacture of electrical equipment"),
  D("C", "28", "Başka yerde sınıflandırılmamış makine ve ekipman imalatı", "Manufacture of machinery and equipment n.e.c."),
  D("C", "29", "Motorlu kara taşıtı, treyler ve yarı treyler imalatı", "Manufacture of motor vehicles, trailers and semi-trailers"),
  D("C", "30", "Diğer ulaşım araçlarının imalatı", "Manufacture of other transport equipment"),
  D("C", "31", "Mobilya imalatı", "Manufacture of furniture"),
  D("C", "32", "Diğer imalatlar", "Other manufacturing"),
  D("C", "33", "Makine ve ekipmanların kurulumu ve onarımı", "Repair and installation of machinery and equipment"),

  S("D", "Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı", "Electricity, gas, steam and air conditioning supply"),
  D("D", "35", "Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı", "Electricity, gas, steam and air conditioning supply"),

  S("E", "Su temini; kanalizasyon, atık yönetimi ve iyileştirme", "Water supply; sewerage, waste management and remediation"),
  D("E", "36", "Suyun toplanması, arıtılması ve dağıtılması", "Water collection, treatment and supply"),
  D("E", "37", "Kanalizasyon", "Sewerage"),
  D("E", "38", "Atığın toplanması, ıslahı ve bertarafı; maddelerin geri kazanımı", "Waste collection, treatment and disposal; materials recovery"),
  D("E", "39", "İyileştirme faaliyetleri ve diğer atık yönetimi hizmetleri", "Remediation activities and other waste management services"),

  S("F", "İnşaat", "Construction"),
  D("F", "41", "Bina inşaatı", "Construction of buildings"),
  D("F", "42", "Bina dışı yapıların inşaatı", "Civil engineering"),
  D("F", "43", "Özel inşaat faaliyetleri", "Specialised construction activities"),

  S("G", "Toptan ve perakende ticaret; motorlu kara taşıtlarının onarımı", "Wholesale and retail trade; repair of motor vehicles"),
  D("G", "45", "Motorlu kara taşıtları ticareti ve onarımı", "Wholesale and retail trade and repair of motor vehicles"),
  D("G", "46", "Toptan ticaret (motorlu taşıtlar hariç)", "Wholesale trade"),
  D("G", "47", "Perakende ticaret (motorlu taşıtlar hariç)", "Retail trade"),

  S("H", "Ulaştırma ve depolama", "Transportation and storage"),
  D("H", "49", "Kara taşımacılığı ve boru hattı taşımacılığı", "Land transport and transport via pipelines"),
  D("H", "50", "Su yolu taşımacılığı", "Water transport"),
  D("H", "51", "Hava yolu taşımacılığı", "Air transport"),
  D("H", "52", "Taşımacılık için depolama ve destekleyici faaliyetler", "Warehousing and support activities for transportation"),
  D("H", "53", "Posta ve kurye faaliyetleri", "Postal and courier activities"),

  S("I", "Konaklama ve yiyecek hizmeti faaliyetleri", "Accommodation and food service activities"),
  D("I", "55", "Konaklama", "Accommodation"),
  D("I", "56", "Yiyecek ve içecek hizmeti faaliyetleri", "Food and beverage service activities"),

  S("J", "Bilgi ve iletişim", "Information and communication"),
  D("J", "58", "Yayımcılık faaliyetleri", "Publishing activities"),
  D("J", "59", "Sinema filmi, video ve TV programı yapımcılığı, ses kaydı ve müzik yayımlama", "Motion picture, video and TV programme production, sound recording"),
  D("J", "60", "Programcılık ve yayıncılık faaliyetleri", "Programming and broadcasting activities"),
  D("J", "61", "Telekomünikasyon", "Telecommunications"),
  D("J", "62", "Bilgisayar programlama, danışmanlık ve ilgili faaliyetler", "Computer programming, consultancy and related activities"),
  D("J", "63", "Bilgi hizmet faaliyetleri", "Information service activities"),

  S("K", "Finans ve sigorta faaliyetleri", "Financial and insurance activities"),
  D("K", "64", "Finansal hizmet faaliyetleri (sigorta ve emeklilik fonları hariç)", "Financial service activities"),
  D("K", "65", "Sigorta, reasürans ve emeklilik fonları", "Insurance, reinsurance and pension funding"),
  D("K", "66", "Finansal hizmetler ve sigorta faaliyetleri için yardımcı faaliyetler", "Activities auxiliary to financial services and insurance"),

  S("L", "Gayrimenkul faaliyetleri", "Real estate activities"),
  D("L", "68", "Gayrimenkul faaliyetleri", "Real estate activities"),

  S("M", "Mesleki, bilimsel ve teknik faaliyetler", "Professional, scientific and technical activities"),
  D("M", "69", "Hukuk ve muhasebe faaliyetleri", "Legal and accounting activities"),
  D("M", "70", "İdare merkezi faaliyetleri; idari danışmanlık", "Activities of head offices; management consultancy"),
  D("M", "71", "Mimarlık ve mühendislik; teknik test ve analiz", "Architectural and engineering activities; technical testing"),
  D("M", "72", "Bilimsel araştırma ve geliştirme", "Scientific research and development"),
  D("M", "73", "Reklamcılık ve piyasa araştırması", "Advertising and market research"),
  D("M", "74", "Diğer mesleki, bilimsel ve teknik faaliyetler", "Other professional, scientific and technical activities"),
  D("M", "75", "Veterinerlik hizmetleri", "Veterinary activities"),

  S("N", "İdari ve destek hizmet faaliyetleri", "Administrative and support service activities"),
  D("N", "77", "Kiralama ve leasing faaliyetleri", "Rental and leasing activities"),
  D("N", "78", "İstihdam faaliyetleri", "Employment activities"),
  D("N", "79", "Seyahat acentesi, tur operatörü ve rezervasyon hizmetleri", "Travel agency, tour operator reservation service"),
  D("N", "80", "Güvenlik ve soruşturma faaliyetleri", "Security and investigation activities"),
  D("N", "81", "Binalar ile ilgili hizmetler ve çevre düzenlemesi", "Services to buildings and landscape activities"),
  D("N", "82", "Büro yönetimi, büro destek ve diğer iş destek faaliyetleri", "Office administrative, office support and other business support"),

  S("O", "Kamu yönetimi ve savunma; zorunlu sosyal güvenlik", "Public administration and defence; compulsory social security"),
  D("O", "84", "Kamu yönetimi ve savunma; zorunlu sosyal güvenlik", "Public administration and defence; compulsory social security"),

  S("P", "Eğitim", "Education"),
  D("P", "85", "Eğitim", "Education"),

  S("Q", "İnsan sağlığı ve sosyal hizmet faaliyetleri", "Human health and social work activities"),
  D("Q", "86", "İnsan sağlığı hizmetleri", "Human health activities"),
  D("Q", "87", "Yatılı bakım faaliyetleri", "Residential care activities"),
  D("Q", "88", "Barınacak yer sağlanmaksızın verilen sosyal yardım", "Social work activities without accommodation"),

  S("R", "Kültür, sanat, eğlence, dinlence ve spor", "Arts, entertainment and recreation"),
  D("R", "90", "Yaratıcı sanatlar, gösteri sanatları ve eğlence", "Creative, arts and entertainment activities"),
  D("R", "91", "Kütüphaneler, arşivler, müzeler ve diğer kültürel faaliyetler", "Libraries, archives, museums and other cultural activities"),
  D("R", "92", "Kumar ve müşterek bahis faaliyetleri", "Gambling and betting activities"),
  D("R", "93", "Spor faaliyetleri, eğlence ve dinlence faaliyetleri", "Sports activities and amusement and recreation activities"),

  S("S", "Diğer hizmet faaliyetleri", "Other service activities"),
  D("S", "94", "Üye olunan kuruluşların faaliyetleri", "Activities of membership organisations"),
  D("S", "95", "Bilgisayarların, kişisel ve ev eşyalarının onarımı", "Repair of computers and personal and household goods"),
  D("S", "96", "Diğer hizmet faaliyetleri", "Other personal service activities"),

  S("T", "Hanehalklarının işveren olarak faaliyetleri", "Activities of households as employers"),
  D("T", "97", "Ev içi çalışan personelin işverenleri olarak hanehalklarının faaliyetleri", "Activities of households as employers of domestic personnel"),
  D("T", "98", "Hanehalklarının kendi kullanımlarına yönelik mal ve hizmet üretim faaliyetleri", "Undifferentiated goods- and services-producing activities of households"),

  S("U", "Uluslararası örgütler ve temsilciliklerinin faaliyetleri", "Activities of extraterritorial organisations and bodies"),
  D("U", "99", "Uluslararası örgütler ve temsilciliklerinin faaliyetleri", "Activities of extraterritorial organisations and bodies"),

  // Odak alt sektörler (resmî sınıflamada birden çok koda yayılan alanlar)
  F("G", "eticaret", "E-ticaret", "E-commerce", ["47.91"]),
  F("C", "savunma-havacilik", "Savunma sanayii ve havacılık", "Defence and aerospace", ["25.40", "30.30", "30.40", "33.16"]),
  F("C", "otomotiv-yan-sanayi", "Otomotiv yan sanayi", "Automotive suppliers", ["29.31", "29.32"]),
  F("M", "biyoteknoloji", "Biyoteknoloji", "Biotechnology", ["72.11", "21.10", "21.20"]),
  F("I", "turizm", "Turizm (konaklama + seyahat)", "Tourism", ["55", "79"]),
  F("N", "ik-ise-alim", "İnsan kaynakları ve işe alım", "HR and recruitment", ["78.10", "78.20", "78.30"]),
  F("N", "tesis-yonetimi", "Tesis yönetimi ve güvenlik hizmetleri", "Facility management and security services", ["81.10", "81.21", "80.10"]),
  F("J", "medya-reklam", "Medya, reklam ve yaratıcı endüstriler", "Media, advertising and creative industries", ["58", "59", "60", "73"]),
  F("O", "yerel-yonetim", "Kamu hizmetleri ve yerel yönetimler", "Public services and local government", ["84.11", "84.13"]),
  F("O", "afet-acil", "Afet yönetimi ve acil durum hizmetleri", "Disaster and emergency management", ["84.24", "84.25"]),
];

export const NACE_BY_CODE = new Map(NACE_NODES.map((n) => [n.code, n]));

export function sectionOf(code: string): NaceNode | undefined {
  const node = NACE_BY_CODE.get(code);
  return node ? NACE_BY_CODE.get(node.section) : undefined;
}

export function childrenOf(section: string): NaceNode[] {
  return NACE_NODES.filter((n) => n.section === section && n.level !== "section");
}
