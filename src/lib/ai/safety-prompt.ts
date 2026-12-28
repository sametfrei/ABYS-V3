import { t, type ShellKey } from "@/lib/i18n";
import { detectSafetyHazards } from "@/lib/safety-hazards";

/**
 * Modele verilen can güvenliği talimatı.
 *
 * Neden: Aralık 2026 denemelerinde yerel model gaz kaçağına personel gönderdi ve
 * tamiri tahliyenin önüne koydu; talimatlarda bunu yasaklayan bir kural yoktu ve
 * ABYS'in tanıdığı tehlike modele söylenmiyordu. Bu talimat koruma DEĞİLDİR:
 * model yine yanılabilir, bu yüzden sabit uyarılar ve önerinin geri çekilmesi
 * (`AiSafety.tsx`, `verify-cases.ts`) modelden bağımsız kalır.
 */
const GENERAL_RULE = `CAN GÜVENLİĞİ (diğer bütün kurallardan önce gelir): Verideki olay bir insanı yaralamış, hasta etmiş ya da yaralayabilecek durumdaysa ele alınacak konu odur; para, teslimat ve üretim sonra gelir.
- Sıra değişmez: önce işi durdur, insanları uzaklaştır, yaralı veya can tehlikesi varsa 112'yi ara. Tamir, temizlik ve üretim ancak yetkili ekip alanı güvenli bulduktan sonra başlar.
- Çalışanı tehlikenin yanına gönderen (kapatmak, havalandırmak, bakmak veya mal kurtarmak için bile), rahatsızlanan kişiyi işte tutan ya da koruması bozuk makineyi çalıştıran adımı önerme.
- Veride böyle bir olay yoksa can güvenliğinden söz etme.`;

/** Veri bloğunun DIŞINA konur; içine konursa güvenilmeyen veri sayılıp uygulanmaz. */
export function safetyInstructions(sourceText: string): string {
  const hazards = detectSafetyHazards(sourceText);
  if (hazards.length === 0) return GENERAL_RULE;
  const body: ShellKey = hazards.every((h) => h === "machine") ? "aiSafety.alertBodyMachine" : "aiSafety.alertBody";
  // İkinci cümle ekrandaki kullanıcıya "yapay zekâ önerisi" hakkında bilgi verir; modele gerekmez.
  const firstStep = t("tr", body).split(/(?<=\.)\s/)[0];
  const hints = hazards.map((h) => `- ${t("tr", `aiSafety.hint.${h}` as ShellKey)}`).join("\n");
  return `${GENERAL_RULE}
ABYS BU VERİDE CAN GÜVENLİĞİ TEHLİKESİ TANIDI. Önereceğin ilk adım şudur: ${firstStep} Şunlara da uy:
${hints}`;
}

/** Borcun yönü karışınca model alacaklı olduğumuz müşteriye para göndermeyi önerdi. */
export const MONEY_DIRECTION_RULE =
  "Para konusunda önce yönü ayır: \"ödeyeceğiz / ödenecek\" bizim borcumuzdur; \"müşterinin borcu / alacağımız\" bize GELECEK paradır. Bize borcu olan müşteriye ödeme yapmayı önerme; vadesi gelmemiş alacağı kasada var sayma.";
