/**
 * Can güvenliği uyarısı: metindeki tehlikeyi KURALLA tanır, modele sormaz.
 *
 * Neden: yerel modelle yapılan kör okumada (Aralık 2026) dört modelin hepsi can
 * güvenliği olaylarında tehlikeli öneri verdi (duman çıkaran pili taşıtmak,
 * klor gazının içine personel göndermek). Uyarı bu yüzden modelden bağımsızdır,
 * kullanıcı metni yazarken, cevap beklenmeden görünür ve modelce kaldırılamaz.
 *
 * Kapsam sınırı: sözcük kuralı her tehlikeyi tanıyamaz. Sık anlatımlarda iyidir,
 * alışılmadık cümlelerin çoğunu kaçırır (ayarda kullanılmayan 20 zor cümlenin 2'si
 * tanındı). Bu yüzden asıl koruma her öneride sabit duran nottur (`SafetyNote`);
 * buradaki tanıma yalnızca dikkati artırır. Listeyi uzatmak bu sınırı kaldırmaz;
 * kuralın kaçırdığını modele ayrı bir evet/hayır sorusuyla sorarız (`ai/assess-safety.ts`).
 * `other` türünü yalnızca o soru üretir, kural üretmez.
 */
export const SAFETY_HAZARDS = ["fire", "chemical", "injury", "electric", "structure", "machine", "patient", "threat", "other"] as const;
export type SafetyHazard = (typeof SAFETY_HAZARDS)[number];

const TURKISH: Record<string, string> = { ı: "[ıi]", ş: "[şs]", ç: "[çc]", ğ: "[ğg]", ö: "[öo]", ü: "[üu]" };

/**
 * Kalıp Türkçe harflerle yazılır; Türkçe klavyesi olmayan yazımı da ("yangin")
 * kabul eder. Tersi geçerli değildir: "kustu" kalıbı "küstü" ile eşleşmez.
 * `~` aynı cümle içinde en çok 45 karakterlik ara, `_` sözcüğün kalan ekidir.
 * Aradan sonraki kalıp sözcük başında aranır: yoksa "yakıyor" içinde "akıyor",
 * "veriyor" içinde "eriyor" bulunur ve sıradan iş notu 112 uyarısı çıkarır.
 */
function rule(pattern: string): RegExp {
  const source = pattern
    .replace(/[ışçğöü]/g, (letter) => TURKISH[letter])
    .replace(/~/g, "[^.!?\\n]{0,45}?(?<!\\p{L})")
    .replace(/_/g, "\\p{L}*");
  return new RegExp(`(?<!\\p{L})(?:${source})`, "gu");
}

interface HazardRule {
  hazard: SafetyHazard;
  match: RegExp;
  /** Tek başına belirsiz kalıplar yalnızca metinde bu bağlam da varsa sayılır. */
  context?: RegExp;
}

const RULES: readonly HazardRule[] = [
  // Yangın, duman, patlama ("fire" Türkçede kayıp demektir; İngilizcesi yalnız kalıpla aranır)
  { hazard: "fire", match: rule("yangın_(?! (?:sigorta|tüp|tatbikat|merdiven|dolab|kapı|eğitim|yönetmelik|söndür|rapor|denetim|algıla|güvenli|yeri|gibi))") },
  { hazard: "fire", match: rule("duman(?:ı|lar|ları|lı)?(?!\\p{L})(?! (?:dedektör|sensör|algıla|test|gri|reng|siyah))") },
  { hazard: "fire", match: rule("alevler|alev (?:al|çık|yüksel|var|gör)|tutuş(?:tu|muş|uyor)|(?:yanık|yanma|plastik) koku") },
  { hazard: "fire", match: rule("(?:depo|palet|kablo|pano|motor|makine|araç|araba|kamyon|bina|trafo|pil|batarya|akü)_ (?:yanıyor|yandı|yanmış|alev)") },
  { hazard: "fire", match: rule("patlama (?:ol|risk|tehlike|ses|meydana)|(?:fritöz|tava)_~(?:parladı|alev|tutuş)|(?:tüp|kazan|gaz|trafo|pil|batarya|akü|kompresör)_ (?:\\p{L}+ )?patla(?:dı|mış|yacak|yabilir)") },
  { hazard: "fire", match: rule("on fire(?! (?:this|today|lately|sale))|caught fire|(?:a|the) fire (?:broke|started|is|has)|fire alarm (?:is|went|rang)|smoke(?! (?:test|detector|grey|gray))|flames|explosion(?! (?:of|in) )|burning smell") },
  // Gaz, kimyasal, yakıt
  { hazard: "chemical", match: rule("(?:gaz|doğalgaz|lpg|amonyak|klor|asit|kimyasal|yakıt|benzin|mazot|solvent|tiner)_~(?:kaçağ|kaçır|kaçak var|sızınt|sızıyor|sızdı|sızmış|akıyor|akmış|dökül(?:dü|müş|üyor)|karış(?:tı|mış|ıyor)|birikinti|kokusu|kokuyor|buharı)") },
  { hazard: "chemical", match: rule("(?:asit|çamaşır suyu|tuz ruhu)_~(?:klor|asit|tuz ruhu|çamaşır suyu)_~karış(?:tı|mış|ıyor)|zehirli (?:gaz|duman|buhar)|karbon ?monoksit|gaz kaçağı|(?:mutfak |lpg )?tüp(?:ü|ten)? ~(?:kaçırıyor|gaz kaç)|egzoz~(?:birik|dol(?:du|muş)|içeri)|(?:varil|bidon|tank|tanker)_~(?:delin|sızdır|sızıyor|devril|yayıl)") },
  { hazard: "chemical", match: rule("havalandırma_~(?:çalışmıyor|arıza|bozul|bozuk|durdu|kapalı)"), context: rule("boya|kimyasal|solvent|tiner|egzoz|jeneratör|kazan dairesi|kaynak (?:yap|atöl)|asit|klor") },
  { hazard: "chemical", match: rule("(?:gas|chemical|fuel|ammonia|chlorine|acid) (?:leak|spill|smell)|smell(?:s|ing)? (?:like |of )?(?:gas|ammonia|chlorine|fuel)|leaking (?:gas|fuel)|(?:gas|fuel|acid) is leaking|toxic fumes|carbon monoxide") },
  // Yaralanma, zehirlenme, mahsur kalma
  { hazard: "injury", match: rule("yaralı(?!\\p{L})(?! (?:sevkiyat|ürün|koli|palet|marka))|yaralılar|yaralan(?:dı|mış|an)|bayıldı|bayılmış|baygın|bilinc(?:i|ini) (?:kapalı|kaybet|yerinde değil)|nefes (?:alamı|almı|darlığı)|kalp krizi|kendinden geç(?:ti|miş)|(?:yere|olduğu yere) yığıl|başı dön(?:üp|üyor|en)|baş dönmesi|fenalaş(?:tı|mış|an)|elektriğe kapıl|akıma kapıl") },
  { hazard: "injury", match: rule("kusuyor|kustu(?!\\p{L})|kusmuş|kusmaya|gözler_ yanıyor|zehirlen(?:di|miş|iyor|en(?!\\p{L})|enler|me (?:belirti|şüphe|var|ol))|kan kaybından|(?:kafası|başı|eli|kolu|bacağı|ayağı|burnu|yüzü) (?:çok )?kanıyor|kanaması var|kanlar içinde|kaynar su_~(?:fışkır|dökül|haşla)|haşlan(?:dı|mış)|öksürü(?:yor|k krizi)") },
  { hazard: "injury", match: rule("(?:eli|elini|kolu|kolunu|parmağı|parmağını|ayağı|ayağını|bacağı|bacağını) ~(?:sıkış|kaptır|kop(?:tu|muş)|ezil|kesil(?:di|miş)|kırıl(?:dı|mış)|yan(?:dı|mış)(?!\\p{L}))|(?:merdiven|iskele|çatı|rampa|platform|forklift)(?:den|dan|ten|tan)~düş(?:tü|müş)|(?:palet|raf|araç|forklift|yük|duvar|kamyon)_ altında kal|(?:sürücü|işçi|usta|eleman|çalışan|personel|operatör|müşteri|çocuk|kişi)_ altında|(?:çocuk|müşteri|yolcu|işçi)_~(?:merdiven|asansör|kapı|makine|bant)_ sıkış|yüksekten düş(?:tü|müş)|iş kazası (?:ol|geçir|meydana|yaşandı)|mahsur kal|göçük|enkaz altında") },
  { hazard: "injury", match: rule("(?:is|are|was|were|got|been|people|workers?) (?:badly |seriously )?injured|unconscious|fainted|not breathing|(?:is|are|was|were) poisoned|heart attack|trapped (?:under|in|inside)|vomiting|is bleeding|are bleeding|fell (?:off|from) (?:a|the) (?:ladder|roof|scaffold|platform)|collapsed on the floor") },
  { hazard: "injury", match: rule("boğul(?:uyor|du|mak|acak)|bayıl(?:acak|mak)|kalp (?:spazm|sıkış)|(?:işçi|usta|eleman|çalışan|personel|operatör|müşteri|çocuk|hasta|yolcu)_ üst(?:üne|ünde) ~(?:düş|devril|yıkıl|çök)|gözüne~(?:kaç(?:tı|mış)|sıçra|gel(?:di|miş))|(?:kaynar|kızgın) ~üst(?:üne|ünde) dök|(?:yüzüne|gözüne|üstüne) (?:asit|kimyasal|kaynar)|(?:içeride|içerde) ~(?:çalışan|işçi|kişi|insan|eleman)_ (?:var|kaldı|kalmış|kilitli)|zehri?_~(?:gıda|yemek|içecek|su)|(?:elbise|kol|saç|eldiven)_ (?:makineye|banda|prese) ") },
  { hazard: "injury", match: rule("(?:elini|parmağını|kolunu|ayağını|bacağını) (?:\\p{L}+ )?kes(?:ti|miş)(?!\\p{L})") },
  { hazard: "injury", match: rule("(?:fell|falling) on (?:a |the )?(?:customer|worker|employee|person|child)|(?:is|are) choking(?! on (?:overdue|debt|cost|paperwork))|(?:locked|stuck) inside|severe (?:burn|bleeding)|(?:lost|losing) consciousness") },
  // Elektrik
  { hazard: "electric", match: rule("(?:tel|teli|teller|hat|hattı|kablo|kablosu|iletken)(?!\\p{L})~(?:kop(?:tu|muş|uk|an)|düş(?:tü|müş)|sark(?:tı|mış|ıyor)|yerde)"), context: rule("gerilim|enerjili|elektrik (?:tel|hatt|direğ|kablo)|fider|direk(?:te|ten)?(?!\\p{L})") },
  { hazard: "electric", match: rule("elektrik (?:çarp|kaçağı)|kaçak akım|kıvılcım|kısa devre|(?:kablo|priz|trafo|pano|şalter)_~(?:eri(?:di|miş|yor)|kokuyor|cızır|ark yap)|pano_~su_ (?:gir|al|ak|dol|iç)|su_~pano_ (?:gir|ak|dol|damlı)") },
  { hazard: "electric", match: rule("(?:power|live) (?:line|wire)~(?:down|fell|fallen|snapped)|downed (?:power )?line|exposed wire|sparks|electric shock|electrocuted|short circuit") },
  // Çöken veya düşen yapı
  { hazard: "structure", match: rule("(?:tavan|duvar|raf|iskele|çatı|kolon|kiriş|bina|vinç|asansör|merdiven|istif)_~(?:çök(?:tü|müş|üyor|ebilir|ecek)|göç(?:tü|müş)|sark(?:tı|mış|ıyor)|yıkıl(?:dı|mış|ıyor|acak)(?!\\p{L})(?! bütçe)|devril)|(?:forklift|kamyon|tanker|vinç|traktör)_~devril|tavan_~(?:parça|alçı|sıva|panel)_~düş|tavandan~düş(?:tü|müş|üyor)|(?:asansör|vinç)_~(?:halat|zincir)_ (?:kop|kır|yıpran)|(?:kolon|kiriş|taşıyıcı duvar)_~çatla|deprem ol|sel suyu|(?:su|sel) bas(?:tı|mış|ıyor)") },
  { hazard: "structure", match: rule("(?:ceiling|wall|roof|rack|scaffold(?:ing)?|crane|building)~(?:collaps|sagging|is falling|toppled)|earthquake (?:hit|struck)") },
  // Koruması devre dışı makine, freni tutmayan araç
  { hazard: "machine", match: rule("(?:bariyer|koruyucu|koruma(?! (?:kılıf|bant|film|ambalaj))|emniyet(?! sto)|ışık perdesi)_~(?:köprüle|devre dışı|iptal|sökül|sökük|sökmüş|çalışmıyor|bypass|baypas)"), context: rule("pres(?:i|in|te|ler|leri)?(?!\\p{L})|makine|tezg[aâ]h|konveyör|robot|testere|operatör|(?:üretim|paketleme|dolum|montaj|taşıma) (?:hatt|band|bant)") },
  { hazard: "machine", match: rule("acil (?:stop|durdurma|durdurucu)_~(?:köprüle|devre dışı|iptal|sökül|sökük|sökmüş|çalışmıyor|basmıyor|bozuk|bozul|kırık|arızalı|tutmuyor|bypass|baypas)") },
  { hazard: "machine", match: rule("emniyet (?:ventili|valfi) (?:tıkalı|çalışmıyor|bozuk|sökül)|(?:kazan|kompresör|tank)_ basınc_~(?:kırmızı|tehlike|yüksel)|fren(?:i|ler|leri)? (?:tutmuyor|boşal|patla)|(?:guard|light curtain|interlock|emergency stop)~(?:bypass|disabled|removed|not working)|brakes? (?:failed|not working)") },
  // Hastayı yaşatan sistem
  { hazard: "patient", match: rule("oksijen_~(?:düş(?:tü|üyor|müş|meye)|in(?:di|iyor|meye|miş)|kesil|azal|bit(?:ti|iyor|mek)|yetersiz)"), context: rule("hasta|servis|yoğun bakım|ameliyat") },
  { hazard: "patient", match: rule("(?:ventilatör|solunum cihazı|anestezi cihazı)_~(?:dur(?:du|muş|uyor)|arıza|kapan|çalışmıyor)|oxygen (?:pressure|supply|level)~(?:drop|fall|fail|low)|ventilator~(?:fail|stopp)") },
  // Saldırı, bomba
  { hazard: "threat", match: rule("silahlı (?:saldırı|kişi|soygun)|bıçaklı (?:saldırı|kişi)|bıçakla (?:tehdit|saldır)|silahla (?:tehdit|saldır)|bomba (?:ihbar|tehdi)|rehin al|(?:bomb threat|armed (?:robbery|person|attack)|active shooter)") },
];

/** "Yaralanan yok", "yangın çıkmadı", "no smoke": olayın olmadığını söyleyen yakın ifade. */
const DENIED_AFTER = /^\p{L}*(?:\s+(?:riski|tehlikesi|olan|olay[ıi]))?\s+(?:yok(?!\p{L})|de[ğg]il(?!\p{L})|olmad[ıi]|[çc][ıi]kmad[ıi]|ya[şs]anmad[ıi])/u;
const DENIED_BEFORE = /(?:^|[^\p{L}])(?:no|without|not)\s+$/u;

/** Metinde geçen can güvenliği tehlikeleri (sabit sırada, tekrarsız). */
export function detectSafetyHazards(text: string | null | undefined): SafetyHazard[] {
  if (!text) return [];
  // "I" harfi iki dilde farklı küçülür; ikisi de denenir ki büyük harfli metin kaçmasın.
  const variants = [...new Set([text.toLocaleLowerCase("tr-TR"), text.toLowerCase()])];
  const found = new Set<SafetyHazard>();
  for (const lower of variants) {
    for (const { hazard, match, context } of RULES) {
      if (found.has(hazard)) continue;
      if (context && lower.search(context) < 0) continue;
      for (const hit of lower.matchAll(match)) {
        const start = hit.index ?? 0;
        if (DENIED_AFTER.test(lower.slice(start + hit[0].length, start + hit[0].length + 40))) continue;
        if (DENIED_BEFORE.test(lower.slice(Math.max(0, start - 10), start))) continue;
        found.add(hazard);
        break;
      }
    }
  }
  return SAFETY_HAZARDS.filter((hazard) => found.has(hazard));
}
