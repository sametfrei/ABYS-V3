import type { AiProvider } from "@/lib/ai/provider";
import { detectSafetyHazards, type SafetyHazard } from "@/lib/safety-hazards";
import { logSafeServerError } from "@/lib/server-diagnostics";

/**
 * Metinde insan için tehlike var mı? Önce kural, kural bulamazsa modele tek bir
 * evet/hayır sorusu. Model burada TAVSİYE vermez; yalnızca tanır. Yapılacakları
 * sabit metin söyler (`safety-steps.ts`).
 *
 * Soru cevapsız kalırsa kuralın sonucu geçerlidir ve öneride sabit uyarı notu durur.
 */
export async function assessSafety(
  provider: Pick<AiProvider, "classifySafety">,
  text: string
): Promise<SafetyHazard[]> {
  const byRule = detectSafetyHazards(text);
  if (byRule.length > 0 || !provider.classifySafety) return byRule;
  try {
    const byModel = await provider.classifySafety(text);
    // Model tehlikeyi tanıyor ama türünü karıştırabiliyor (karbonmonoksit → "yaralı",
    // bozuk motosiklet → "yapı"). Bu yüzden her türde doğru olan genel uyarı da eklenir.
    return byModel.length > 0 ? [...new Set<SafetyHazard>([...byModel, "other"])] : [];
  } catch (err) {
    logSafeServerError("ai-safety-check", err);
    return [];
  }
}

/** Yere yakın, küçük eşya. Bunlardan biri geçmiyorsa ikinci soru hiç sorulmaz. */
const SMALL_ITEM = /(?<!\p{L})(?:sandalye|tabure|sehpa|masa(?!j)|çekmece|menteşe|ayakkabılı[kğ]|(?:okul\p{L}*\s+(?:\p{L}+\s+|\d+\s+){0,2})?sıra(?:sı|nın|lar))/u;
/** Açıkça hafif bir kusur yazmıyorsa ("dağılıyor", "ayağı kopuyor") ikinci soru sorulmaz. */
const MILD = /(?<!\p{L})(?:sallan|oynuyor|oynama|gevşe|gevşi|dengesiz|takılıyor|gıcırd|tam (?:basmıyor|kapanmıyor|oturmuyor))/u;
/** Model balkon korkuluğunun eksik vidasını "küçük kusur" saydı (3/3 koşu, 1 Ocak 2027). Bu sözlerde karar modele bırakılmaz. */
const NEVER_MINOR =
  /(?<!\p{L})(?:korkulu|parmaklı|merdiven|basama|iskele|asansör|balkon|teras|çatı|tavan|duvar|asma|asılı|askı|astı|vinç|halat|zincir|fren|lastik|direksiyon|kamyon|araba|araç|forklift|makine|motor|siper|bıçak|testere|elektri|kablo|priz|çarp|sıcak|kaynar|yan(?:dı|ık|ıyor)|ocak|tüp|cam|ayna|çatla|kır[ıi]l|kırı[kğ]|çök|çürü|devril|düş|yarala|kana|sıkış|ezil|acı|hastane|hasta|sedye|ameliyat|muayene|masaj|tekerlekli|engelli|yaşlı|hamile|bebek|beşi[kğ]|karyola|ranza|mama|çocu[kğ]|kreş|anaokul|salınca|kaydıra|pota|oyun|raf(?:ı|ta|lar)|yüksek|üst kat|üstüne çık|üzerine çık|üstünde|üzerinde|altında|altından|ağır|kop(?!ya)|dağıl|yırt|incit|bel(?:i|ini|im)(?!\p{L})|bacağı|parma[kğ]|kafası|başına|çivi|sivri|keskin|demir|mermer|kaydı|kayıyor|çıkıp|çıkıyor|tırman|ampul|torun|dede|nine|anneanne|babaanne|öğrenci(?:ler)?\s+(?:düş|yaral)|ilaç|kilit)/u;

/**
 * Acil olmayan kusur mu? (gevşek sehpa ayağı gibi) Evetse normal kart, sabit uyarıyla birlikte çıkar.
 * Her belirsizlikte cevap "hayır"dır, yani 112 kartı kalır: küçük eşyada hafif bir kusur yazmıyorsa, yukarıdaki sözlerden biri
 * geçiyorsa, kuralın tanıdığı metinde, düşme dışındaki türlerde, model yoksa veya cevap veremezse.
 */
export async function isMinorDefect(
  provider: Pick<AiProvider, "isMinorDefect">,
  text: string,
  hazards: readonly SafetyHazard[]
): Promise<boolean> {
  if (!provider.isMinorDefect || !hazards.includes("structure") || hazards.some((h) => h !== "structure" && h !== "other")) return false;
  const lowered = text.toLocaleLowerCase("tr");
  if (!SMALL_ITEM.test(lowered) || !MILD.test(lowered) || NEVER_MINOR.test(lowered) || detectSafetyHazards(text).length > 0) return false;
  try {
    return await provider.isMinorDefect(text);
  } catch (err) {
    logSafeServerError("ai-defect-check", err);
    return false;
  }
}
