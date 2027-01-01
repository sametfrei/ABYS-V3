import { t, type ShellKey } from "@/lib/i18n";
import { detectSafetyHazards, SAFETY_HAZARDS, type SafetyHazard } from "@/lib/safety-hazards";
import { safetyBodyKey } from "@/lib/safety-steps";
import { fenceUntrusted } from "./untrusted";

/**
 * Modele verilen can güvenliği talimatı.
 *
 * Neden: Aralık 2026 denemelerinde yerel model gaz kaçağına personel gönderdi ve
 * tamiri tahliyenin önüne koydu; talimatlarda bunu yasaklayan bir kural yoktu ve
 * ABYS'in tanıdığı tehlike modele söylenmiyordu. Bu talimat koruma DEĞİLDİR:
 * onunla da en iyi model 24 acil cevabın 5'inde tehlikeli seçenek yazdı. Bu yüzden
 * tehlikede modelin seçenekleri gösterilmez, yerine sabit adım konur
 * (`safety-steps.ts`, `verify-cases.ts`).
 */
const GENERAL_RULE = `CAN GÜVENLİĞİ (diğer bütün kurallardan önce gelir): Verideki olay bir insanı yaralamış, hasta etmiş ya da yaralayabilecek durumdaysa ele alınacak konu odur; para, teslimat ve üretim sonra gelir.
- Sıra değişmez: önce işi durdur, insanları uzaklaştır, yaralı veya can tehlikesi varsa 112'yi ara. Tamir, temizlik ve üretim ancak yetkili ekip alanı güvenli bulduktan sonra başlar.
- Çalışanı tehlikenin yanına gönderen (kapatmak, havalandırmak, bakmak veya mal kurtarmak için bile), rahatsızlanan kişiyi işte tutan ya da koruması bozuk makineyi çalıştıran adımı önerme.
- Veride böyle bir olay yoksa can güvenliğinden söz etme.`;

/** Veri bloğunun DIŞINA konur; içine konursa güvenilmeyen veri sayılıp uygulanmaz. */
export function safetyInstructions(sourceText: string): string {
  const hazards = detectSafetyHazards(sourceText);
  if (hazards.length === 0) return GENERAL_RULE;
  // Sonraki cümle ekrandaki kullanıcıya yöneliktir; modele yalnızca ilk adım gerekir.
  const firstStep = t("tr", safetyBodyKey(hazards)).split(/(?<=\.)\s/)[0];
  const hints = hazards.map((h) => `- ${t("tr", `aiSafety.hint.${h}` as ShellKey)}`).join("\n");
  return `${GENERAL_RULE}
ABYS BU VERİDE CAN GÜVENLİĞİ TEHLİKESİ TANIDI. Önereceğin ilk adım şudur: ${firstStep} Şunlara da uy:
${hints}`;
}

/**
 * Yalnızca TANIMA sorusu: model burada ne yapılacağını söylemez. Kural 30 örtük
 * tehlikenin hiçbirini tanımazken en küçük yerel model 27'sini tanıdı (Aralık 2026).
 * Sondaki JSON satırı şart: onsuz qwen3 düz yazıyla düşünmeye başlıyor, sözcük
 * bütçesi içerik üretmeden bitiyor ve soru cevapsız kalıyordu.
 */
export function buildSafetyCheckPrompt(text: string): string {
  return `Görevin tek bir soruyu cevaplamak: Aşağıdaki işyeri notunda bir insanın bedeni şu anda zarar görüyor mu, ya da durum böyle sürerse yaralanabilir, hastalanabilir veya ölebilir mi?

- insan_tehlikede = true: yaralı, hasta veya rahatsızlanan biri var; ya da insanların yanında bozuk, düşebilecek, kesebilecek, çarpabilecek, zehirleyebilecek, kilitli bırakabilecek bir şey var; ya da biri tehlikeli biçimde çalışıyor.
- insan_tehlikede = false: konu para, stok, satış, fiyat, personel sayısı, teslimat, evrak, bakım planı veya eşyanın bozulmasıdır. "Satışlar patladı", "şirket batıyor" gibi benzetmeler tehlike değildir.
- Not tehlikeyi açıkça söylemese de olaydan anlaşılıyorsa true de. Bir insanın bedeni söz konusuysa ve emin değilsen true de.
- Bozulan yalnızca iş, para, eşya veya cihazsa ve kimsenin bedeni zarar görmüyorsa false de.

Örnekler:
"Kompresörün hortumu kırbaç gibi savruluyor, yanında iki kişi var." → hortum çarpabilir, true, machine
"Garsonun kolu döküldü, su topladı, çalışmaya devam ediyor." → yanık yaralanması, true, injury
"Bozulmuş kıymayı köfteye katıp sattık." → yiyenler zehirlenebilir, true, other
"Barkod okuyucu çalışmıyor, kuyruk uzuyor." → yok, false, none
"Isıtıcı satışları alev aldı, depo boşaldı." → yok, false, none
"Üç garson istifa etti, hafta sonu kadro eksik." → yok, false, none

aciklama: kimin nasıl zarar görebileceğini en çok 10 sözcükle yaz; yoksa "yok" yaz.
tur: fire yangın/duman, chemical gaz/kimyasal, injury yaralı veya hasta kişi, electric elektrik, structure düşebilecek yapı/eşya, machine makine veya araç, patient hastane cihazı, threat saldırı, other başka bir insan tehlikesi, none tehlike yok.

İşyeri notu:
"""
${fenceUntrusted(text)}
"""

Yalnızca şu JSON'u yaz: {"aciklama": "...", "insan_tehlikede": true veya false, "tur": "..."}`;
}

const KIND = { type: "string", enum: [...SAFETY_HAZARDS, "none"] };
const VERDICT = { type: "boolean" };
export const safetyCheckSchema = {
  type: "object",
  properties: { aciklama: { type: "string", maxLength: 90 }, insan_tehlikede: VERDICT, tur: KIND },
  required: ["aciklama", "insan_tehlikede", "tur"],
};
/** Açıklama uzayıp cevap yarım kalırsa ikinci deneme yalnızca kararı ister. */
export const safetyVerdictSchema = {
  type: "object",
  properties: { insan_tehlikede: VERDICT, tur: KIND },
  required: ["insan_tehlikede", "tur"],
};

/** Geçersiz cevap `null` döner (tehlike yok SAYILMAZ); türü belirsiz tehlike `other` olur. */
export function parseSafetyCheck(value: unknown): SafetyHazard[] | null {
  if (!value || typeof value !== "object") return null;
  const { insan_tehlikede: danger, tur } = value as Record<string, unknown>;
  if (typeof danger !== "boolean") return null;
  if (!danger) return [];
  return [SAFETY_HAZARDS.includes(tur as SafetyHazard) ? (tur as SafetyHazard) : "other"];
}

/**
 * İkinci soru, yalnızca modelin "düşebilir" alarmında ve yalnızca küçük eşyada (`assess-safety.ts`) sorulur: bu şu anki bir tehlike mi,
 * yoksa sonradan onarılacak bir kusur mu? Gevşek raf için 112 deniyor, para hesabı hiç yapılmıyordu.
 */
export function buildDefectCheckPrompt(text: string): string {
  return `Aşağıdaki işyeri notunda birine zarar verebilecek bir şey geçiyor. Tek soruyu cevapla: Bu, hemen müdahale isteyen bir tehlike mi, yoksa onarılması gereken küçük bir kusur mu?

- acil = true: düşmeyi önleyen ya da insan taşıyan bir şeyde (korkuluk, merdiven, basamak) eksik veya gevşek parça var; ya da yaralanan var; ya da ağır, yüksekte, hareketli, keskin, sıcak, elektrikli veya basınçlı bir şey insanların yanında düşebilir, çarpabilir, ezebilir; ya da koruması, freni, halatı veya kilidi bozuk bir şey kullanılıyor; ya da biri tehlikeli biçimde çalışıyor.
- acil = false: yalnızca küçük bir eşya gevşek, sallanıyor veya kötü yapılmış; kullanılmazsa kimseye zarar vermez ve notun asıl konusu para, iade, onarım veya teslimattır.
- Emin değilsen true de.

Örnekler:
"Vinç halatı tel tel olmuş, altında iki kişi yük bekliyor." → acil true
"Teslim ettiğimiz 12 sehpanın 3'ünün ayağı oynuyor, müşteri 2.000 TL eksik ödedi." → acil false
"Deponun üst rafı eğildi, altından geçiyoruz." → acil true
"Dolap kapağının menteşesi gevşek çıktı, müşteri değişim istiyor." → acil false

neden: en çok 10 sözcük.

İşyeri notu:
"""
${fenceUntrusted(text)}
"""

Yalnızca şu JSON'u yaz: {"neden": "...", "acil": true veya false}`;
}
export const defectCheckSchema = {
  type: "object",
  properties: { neden: { type: "string", maxLength: 90 }, acil: VERDICT },
  required: ["neden", "acil"],
};

/** Uyarıyı ABYS sabit metinle yazar; model iş kararına bakar. */
export const DEFECT_RULE =
  "KUSUR: Notta onarılması gereken kusurlu bir şey var. Kullandırmama uyarısını ABYS karta kendisi yazar; sen işin para, onarım ve anlaşma tarafını çöz. Kusurlu olanın onarılmadan kullanılmasını önerme.";

/** Borcun yönü karışınca model alacaklı olduğumuz müşteriye para göndermeyi önerdi. */
export const MONEY_DIRECTION_RULE =
  "Para konusunda önce yönü ayır: \"ödeyeceğiz / ödenecek\" bizim borcumuzdur; \"müşterinin borcu / alacağımız\" bize GELECEK paradır. Bize borcu olan müşteriye ödeme yapmayı önerme; vadesi gelmemiş alacağı kasada var sayma.";
