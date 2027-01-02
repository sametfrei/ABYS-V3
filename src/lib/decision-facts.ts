import type { ModelCalculations } from "@/lib/model-calculations";

/**
 * "Bir araç daha tutarsak günde 4 sefer fazla yaparız": iş henüz başlamamış. Hesap zarar gösterdiğinde yerel model
 * yine de işi büyütmeyi önerdi ve sürüyormuş gibi anlattı; genel kural yetmedi (1 Ocak 2027). Fiil kipini kod görür.
 * Yalnızca açık kalıpta ve tek bir net zararda konuşur; emin değilse boş döner.
 */
const PLANNED = /(?<!\p{L})(?:\p{L}+(?:[ıiuüae]rsak|[ıiuüae]rsek)|(?:daha|fazla(?:dan)?)\s+(?:\p{L}+\s+)?\p{L}+[ıiuüae]r[ıiuü]z|(?:açmayı|almayı|tutmayı|kurmayı|kiralamayı|başlamayı)\s+(?:düşünüyoruz|planlıyoruz|istiyoruz))(?!\p{L})/u;
/** Ödeme sırası, borç ya da kiradan satın almaya geçiş: eksi sonuç "işe başlama" demek değildir. */
const CASH_OR_SWAP = /(?<!\p{L})(?:kasada|hesapta|bankada|borcumuz|çek(?:i|imiz)?(?!\p{L})|vade|taksit|indirim|satın al)/u;
const NET = /(?<!\p{L})(?:net|zarar)(?!\p{L}).*|kâr\s*(?:\/|veya|ya da)\s*zarar/u;
const RESULT = /kâr|kazanç|sonuç|zarar|gelir/u;

export function unstartedLossForPrompt(text: string, calculations: ModelCalculations): string {
  const lowered = text.toLocaleLowerCase("tr");
  if (!PLANNED.test(lowered) || CASH_OR_SWAP.test(lowered)) return "";
  const nets = calculations.items.filter((item) => {
    const label = item.label.toLocaleLowerCase("tr");
    return item.unit.toLocaleLowerCase("tr").startsWith("tl") && NET.test(label) && RESULT.test(label);
  });
  if (nets.length === 0 || nets.some((item) => item.result >= 0)) return "";
  return "KARAR (metindeki fiilden ve hesaptan): Bu iş henüz BAŞLAMADI ve bu hâliyle zarar ediyor. 1. seçenek bu hâliyle başlamamak olsun. Daha çok iş bularak zararı kapatmak en fazla 2. seçenek olabilir, o da iş kesinleştikten sonra başlamak şartıyla. Sürüyormuş gibi anlatma.";
}

/*
 * Aşağıdakiler yerel modelin istemde kural yazılınca da düzeltemediği hesap ve okuma hatalarıdır (Ocak 2027).
 * Hepsi açık kalıp ve modelin kendi kurduğu işlem birlikte bulunursa konuşur; yoksa susar.
 */
const WORDS = ["bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz"];
const COUNT = `(\\d{1,2}|${WORDS.join("|")})`;
const count = (word: string) => (WORDS.includes(word) ? WORDS.indexOf(word) + 1 : Number(word));
const TEAM = new RegExp(`(?<![\\p{L}\\d.,])${COUNT}\\s+(?:kişi|usta|eleman|çalışan|personel|işçi)(?!\\p{L}*\\s*(?:lik|lık))`, "u");
/** "biri 40 dakika sürüyor" */
const EACH = /(?<!\p{L})(?:her\s+)?(?:biri|tanesi)\s+(?:yaklaşık\s+)?(\d{1,3})\s*(dakika|saat)/u;
/** "iki gün çalıştılar" */
const WORKED = new RegExp(`(?<![\\p{L}\\d.,])${COUNT}\\s+gün\\s+çalış(?:tı|tılar|tık|ıldı)(?!\\p{L})`, "u");
const EXPIRED = /(?<!\p{L})(?:yılbaşı|bayram|sezon|sezonu|mevsim|mevsimi|modası)\s+(?:geçti|bitti|geçmiş)(?!\p{L})/u;

/** "gidiş dönüş 40 dakika" */
const ROUND_TRIP = /(?<!\p{L})gidiş[\s-]*(?:dönüş|geliş)\p{L}*\s+(?:yaklaşık\s+|toplam\s+)?(\d{1,3})\s*(dakika|saat)/u;
const TRIP_TIME = "Bütün seferlerin süresi";

const lowerTr = (text: string) => text.toLocaleLowerCase("tr");
const round = (value: number) => Number(value.toFixed(2));
const isProduct = (expression: string, left: number, right: number) => expression === `${left} * ${right}` || expression === `${right} * ${left}`;

type Items = ModelCalculations["items"];

/** Bir iş iki kişiye bölünmez: kişi sürelerini toplamak, yetişmeyen işi yetişir gösterir. */
function indivisibleWork(text: string, items: Items): Items | null {
  const each = text.match(EACH);
  const team = text.match(TEAM);
  if (!each || !team) return null;
  const [minutes, people] = [Number(each[1]), count(team[1])];
  if (people < 2) return null;
  const sameUnit = items.filter((item) => lowerTr(item.unit) === each[2]);
  const work = sameUnit.find((item) => Number.isInteger(item.result / minutes) && isProduct(item.expression, item.result / minutes, minutes));
  const total = sameUnit.find((item) => item !== work && (item.expression.endsWith(` * ${people}`) || item.expression.startsWith(`${people} * `)));
  if (!work || !total || work.result > total.result) return null;
  const jobs = Math.ceil(work.result / minutes / people);
  const [longest, window] = [jobs * minutes, round(total.result / people)];
  const late = round(longest - window);
  if (jobs < 2 || late <= 0) return null;
  const unit = each[2];
  const spare = round(total.result - work.result);
  return [
    ...items.filter((item) => item !== total && !(lowerTr(item.unit) === unit && Math.abs(item.result) === spare && item.expression.includes(" - "))),
    { label: "En çok iş düşen kişinin süresi", expression: `${jobs} * ${minutes}`, result: longest, unit },
    { label: "Verilen süreden taşan", expression: `${longest} - ${window}`, result: late, unit },
  ];
}

/** İş başlamış, sonra biri ayrılmış: yapılan kısım düşülür, kalan iş kalan kişiye bölünür. */
function partlyDoneWork(text: string, items: Items): Items | null {
  const worked = text.match(WORKED);
  const team = text.match(TEAM);
  if (!worked || !team) return null;
  const [done, people] = [count(worked[1]), count(team[1])];
  const total = items.find((item) => lowerTr(item.unit).includes("gün") && Number.isInteger(item.result / people) && isProduct(item.expression, people, item.result / people));
  const left = items.find((item) => lowerTr(item.unit) === "kişi" && item.expression.startsWith(`${people} - `) && item.result > 0);
  if (!total || !left) return null;
  const days = total.result / people;
  const rest = total.result - people * done;
  if (done >= days || items.some((item) => item.result === rest)) return null;
  const need = round(rest / left.result);
  const late = round(done + need - days);
  if (late <= 0) return null;
  return [
    ...items,
    { label: "Kalan iş", expression: `${total.result} - ${people} * ${done}`, result: rest, unit: total.unit },
    { label: "Kalan işin süresi", expression: `${rest} / ${left.result}`, result: need, unit: "gün" },
    { label: "Gecikme", expression: `${done} + ${need} - ${days}`, result: late, unit: "gün" },
  ];
}

/** Model sefer sayısını bulup toplam süreyi atlayabiliyor; o zaman yetişmeyen işe "yetişir" diyor. */
function missingTripTime(text: string, items: Items): Items | null {
  const each = text.match(ROUND_TRIP);
  const trips = Number(items.map((item) => item.label.match(/\((\d+) sefer gerekir\)/)?.[1]).find(Boolean));
  if (!each || !(trips >= 2)) return null;
  const [minutes, unit] = [Number(each[1]), each[2]];
  const total = trips * minutes;
  if (items.some((item) => lowerTr(item.unit) === unit && item.result === total)) return null;
  return [...items, { label: TRIP_TIME, expression: `${trips} * ${minutes}`, result: total, unit }];
}

/** Karta girecek eksik işlemleri tamamlar, yanıltanı çıkarır. */
export function completeWorkCalculations(source: string, calculations: ModelCalculations): ModelCalculations {
  const text = lowerTr(source);
  const found = indivisibleWork(text, calculations.items) ?? partlyDoneWork(text, calculations.items) ?? missingTripTime(text, calculations.items);
  return found ? { ...calculations, items: found } : calculations;
}

/** Yer toplamda yetiyor ama aynı anda yetmiyor: sığması gelenleri saatlere bölmeye bağlıdır. */
function seatingFact(items: Items): string {
  const rounds = Number(items.map((item) => item.label.match(/\(tam (\d+) tur sığar\)/)?.[1]).find(Boolean));
  if (!(rounds >= 2)) return "";
  const capacity = items.find((item) => Number.isInteger(item.result / rounds) && isProduct(item.expression, item.result / rounds, rounds));
  const places = capacity ? capacity.result / rounds : 0;
  const expected = Number(items.map((item) => item.expression.match(new RegExp(`^${capacity?.result} - (\\d+)$`))?.[1]).find(Boolean));
  if (!capacity || !(expected > places) || expected > capacity.result) return "";
  return `Aynı anda ${places} yer var, ${expected} bekleniyor: hepsi birden SIĞMAZ. Sığması gelenleri ${rounds} ayrı saate bölmeye bağlı. 1. seçenek saatleri bölüp müşterilere haber vermek olsun; yeni müşteri almak değil.`;
}

/** Seferlerin toplamı eldeki süreyi aşıyorsa söylenir; son dönüş gerekmeyebilir, bu yüzden "kesin yetişmez" denmez. */
function tripTimeFact(text: string, items: Items): string {
  const each = text.match(ROUND_TRIP);
  const trips = Number(items.map((item) => item.label.match(/\((\d+) sefer gerekir\)/)?.[1]).find(Boolean));
  if (!each || !(trips >= 2)) return "";
  const total = trips * Number(each[1]);
  const limit = items.find((item) => lowerTr(item.unit) === each[2] && item.result > 0 && item.result < total && /limit|müsait|mevcut süre|eldeki|kalan süre|verilen süre/u.test(lowerTr(item.label)));
  return limit
    ? `${trips} sefer dönüşlerle ${total} ${each[2]} tutuyor, eldeki süre ${limit.result} ${each[2]}: süre YETMİYOR ya da ancak son dönüş sayılmazsa ucu ucuna yetiyor. Rahat yetişir deme. 1. seçenek hemen başlayıp ikinci bir araç ayarlamak olsun.`
    : "";
}

/** Yalnızca tamirden kurtulmak için yapılan ve yıllarca kendini çıkarmayan yenileme. */
function longPaybackFact(text: string, items: Items): string {
  if (!/(?<!\p{L})(?:tamir|bakım)/u.test(text)) return "";
  const payback = items.find((item) => lowerTr(item.unit) === "yıl" && / \/ /.test(item.expression) && /amorti|geri dön|geri öde|karşıla|çıkar/u.test(lowerTr(item.label)));
  return payback && payback.result >= 5
    ? "Yenileme, tamirden kazandırdığıyla kendini beş yıldan uzun sürede çıkarıyor. 1. seçenek şimdilik eldekiyle devam etmek olsun; tamir büyürse ya da işi aksatırsa yeniden bakılır."
    : "";
}

/** Zamanı geçen malda alış fiyatı geri gelmez; karşılaştırma teklif ile elde kalması arasındadır. */
function expiredStockFact(text: string): string {
  return EXPIRED.test(text) && /(?<!\p{L})(?:elimizde|elde|kaldı)(?!\p{L})/u.test(text) && /(?<!\p{L})(?:veriyor|veririm|teklif|almak istiyor)/u.test(text)
    ? "Bu malın zamanı GEÇTİ; bekledikçe değeri düşer ve alış parası geri gelmez. Teklifi alış fiyatıyla değil, elde kalmasıyla karşılaştır. 1. seçenek fiyatı biraz artırmayı deneyip olmazsa teklifi kabul etmek olsun; zararı da açıkça yaz."
    : "";
}

/** Modele giden sabit cümleler. Kullanıcı metni taşımaz. */
export function decisionFactsForPrompt(source: string, calculations: ModelCalculations): string {
  const text = lowerTr(source);
  const items = calculations.items;
  const late = items.find((item) => item.label === "Verilen süreden taşan");
  const jobs = items.find((item) => item.label === "En çok iş düşen kişinin süresi")?.expression.split(" * ")[0];
  const facts = [
    late && jobs ? `İş kişiler arasında yarım bölünmez; en çok iş düşen kişi ${jobs} iş yapar. Bu hâliyle YETİŞMEZ, ${late.result} ${late.unit} geç kalınır. 1. seçenek o kadar erken başlamak ya da bir işi başka saate almak olsun.` : "",
    items.some((item) => item.label === "Kalan işin süresi")
      ? "İşin bir kısmı YAPILDI; toplam işi değil kalan işi ve gecikmeyi yaz. 1. seçenek ayrılanın yerine birini bulmak, aynı gün müşteriye yeni tarihi bildirmek olsun." : "",
    seatingFact(items),
    tripTimeFact(text, items),
    longPaybackFact(text, items),
    expiredStockFact(text),
  ].filter(Boolean);
  return [unstartedLossForPrompt(source, calculations), ...facts.map((fact) => `KARAR (metinden ve hesaptan): ${fact}`)].filter(Boolean).join("\n");
}
