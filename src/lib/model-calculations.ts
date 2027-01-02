import { parseLocaleNumber } from "@/lib/ai/number-claims";
import type { Locale } from "@/lib/i18n";
import { withTurkishLetters } from "@/lib/plain-turkish";
import type { TextCalculation } from "@/lib/text-calculations";

/**
 * Modelin yazdığı işlemi kodun hesaplaması.
 *
 * Neden: 40 soruluk kör denemede yerel modele işlemi yazdırıp sonucu koda buldurmak
 * sayı doğruluğunu 47'den 60'a (80 üzerinden) çıkardı ve para yönü hatasını sıfırladı
 * (Aralık 2026). Model hâlâ yanlış işlem kurabiliyor; bu yüzden sonuç ekranda her
 * zaman işlemiyle birlikte durur ve burada şüpheli işlem gösterilmek yerine elenir.
 */
export interface ProposedCalculation {
  name: string;
  label: string;
  expression: string;
  unit: string;
}

export interface ModelCalculation {
  label: string;
  /** Adları yerine değerleri yazılmış işlem: "90000 - 35000". */
  expression: string;
  result: number;
  unit: string;
}

export interface ModelCalculations {
  items: ModelCalculation[];
  /** Metinde TL olarak yazan ama hiçbir işleme girmeyen tutarlar. */
  unusedAmounts: number[];
}

export const NO_MODEL_CALCULATIONS: ModelCalculations = { items: [], unusedAmounts: [] };
export const MAX_MODEL_CALCULATIONS = 6;
/** İkinci soruda eklenebilecek eksik hesap. */
export const MAX_MISSING_CALCULATIONS = 2;

const SCALE: Record<string, number> = { bin: 1e3, milyon: 1e6, milyar: 1e9 };
const NUMBER = /(?<![\d.,])(\d+(?:[.,]\d+)*)(?:\s*(bin|milyon|milyar)(?!\p{L}))?(\s*['’]?\s*(?:er |ar )?(?:tl|₺|lira))?/gu;
/** Metinde yazmasa da anlamı sabit olan sayılar; yalnızca konusu geçiyorsa. */
const CONSTANTS: [RegExp, number[]][] = [
  [/(?<!\p{L})(?:gün|hafta)/u, [7]],
  [/(?<!\p{L})(?:gün|ay(?:da|lık|lar|ı|ın)?(?!\p{L}))/u, [28, 29, 30, 31]],
  [/(?<!\p{L})(?:yıl|sene|ay(?:da|lık|lar|ı|ın)?(?!\p{L}))/u, [12]],
  [/(?<!\p{L})(?:yıl|sene)/u, [365]],
  [/(?<!\p{L})(?:gram|gr|ml|mililitre)(?!\p{L})/u, [1000]],
  // "yarın" bir tarihtir, "yarısı" ikiye bölmektir.
  [/(?<!\p{L})yarı(?:sı\p{L}*|ya|yı)?(?!\p{L})/u, [2, 0.5]],
  [/(?<!\p{L})çeyre[kğ]/u, [4, 0.25]],
  [/(?<!\p{L})(?:yarım|buçuk)(?!\p{L})/u, [0.5]],
  [/(?<!\p{L})(?:dakika|dk)/u, [60]],
];
/** "üçü", "ikişer", "beşinin" sayıdır; "altında", "ondan" değildir. */
const DIGIT_WORDS = ["iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"].map(
  (word, index) => [new RegExp(`(?<!\\p{L})${word.replace(/t$/, "[td]")}(?:ş?[ae]r|[td][ae]|s[iı]|[iıuü](?:n[iıuü]n?)?)?(?!\\p{L})`, "u"), index + 2] as const
);

/** "iki hafta" 14 gün, "3 yıl" 36 aydır; model çarpımı çoğu kez kendisi yapıp yazar. */
const SPAN = /(?<![\p{L}\d.,])(\d{1,2}|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on)\s+(hafta|yıl|sene)(?!\p{L}*[ıi]nc[ıi])/gu;
const SPAN_WORDS = ["iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"];

const clean = (value: number) => Number(value.toFixed(2));
const clean4 = (value: number) => Number(value.toFixed(4));
const lower = (text: string) => text.toLocaleLowerCase("tr-TR");

/** Elimizde duran emanet para: "elimizde 24.000 TL depozitosu var". Bizim alacağımız gibi toplanmaz. */
const HELD = /(?<!\p{L})(?:elimizde|bizde)(?!\p{L})[^.!?\n\d]{0,30}(\d+(?:[.,]\d+)*)(?:\s*(bin|milyon|milyar))?\s*(?:tl|₺|lira)\p{L}*\s+(?:depozito|kapora|avans|emanet)(?:su|sı|ları|u|ı)?(?!\p{L})/gu;
const AFTERNOON = /(?<!\p{L})(?:öğlen|öğleden sonra|akşam|akşamüstü)\s+(?:saat\s+)?(\d{1,2})(?![\d.,]*\d)(?=\s*['’]|\s*(?:ile|ve|-|–)\s*\d|[.:]\d{2})/gu;
/** "70 tanesi duruyor", "70 kaldı": kalan zaten yazılı. Alınandan bunu çıkarmak satılanı verir. */
const REMAINING = /(?<![\d.,])(\d+(?:[.,]\d+)*)(?:\s*(bin|milyon|milyar)(?!\p{L}))?\s+(?!(?:gün|hafta|ay|yıl|saat|dakika)(?!\p{L}))(?:\p{L}+\s+){0,2}(?:duruyor|kaldı|satılmadı)(?!\p{L})/gu;
/** "12 tanesi bayatlıyor": bozulan zaten yazılı. Toplamdan bunu çıkarmak sağlam kalanı verir. */
const SPOILED = /(?<![\d.,])(\d+(?:[.,]\d+)*)(?:\s*(bin|milyon|milyar)(?!\p{L}))?\s+(?!(?:gün|hafta|ay|yıl|saat|dakika)(?!\p{L}))(?:\p{L}+\s+){0,2}(?:bayatl|bozul|çöpe|çürü|kırıl|ziyan)\p{L}*/gu;
/** "dükkân sabah 8'de açılıyor" */
const OPENING = /(?<![\d.,])(\d{1,2})\s*['’]?\s*(?:de|da|te|ta)\s+(?:açılıyor|açılır|açılacak|açıyor|açıyoruz)(?!\p{L})/u;
/** Süre değil, günün saatini anlatan adlar: "en geç başlama saati", "bitiş saati". */
const CLOCK_LABEL = /(?<!\p{L})(?:en geç|en erken|(?:başla|bitiş|bitme|çıkış|varış|teslim|kalkış|hareket)\p{L}*\s+(?:gereken\s+)?saat)/u;
/** Hesaba girmesi beklenmeyen sayı: geçmiş süre ("20 gün geçti") ve takvim günü ("14 Şubat"). */
const NOT_FOR_CALCULATION =
  /^\s*(?:(?:gün|hafta|ay|yıl|saat)\s+(?:geçti|gecikti|gecikmiş|önce|oldu)|ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?!\p{L})/u;
/** "kasada 40.000 TL var": aynı para iki ayrı ödemeden sonra ayrı ayrı kalmış gibi karşılaştırılamaz. */
const CASH = /(?<!\p{L})(?:kasada|kasamızda|hesapta|hesabımızda|bankada|elimizde)(?!\p{L})[^.!?\n\d]{0,20}(\d+(?:[.,]\d+)*)(?:\s*(bin|milyon|milyar))?\s*(?:tl|₺|lira)/gu;
/** "6 alana 1 bedava": bir takım 7 adettir. */
const FREE_WITH = /(?<![\d.,])(\d{1,4})\s*(?:\p{L}+\s+)?alana\s+(\d{1,3})\s*(?:\p{L}+\s+)?(?:bedava|hediye|ücretsiz)/gu;
/** "müşteri saat 4'te gelecek": iş saatinde 16'dır. Sabah ya da gece yazıyorsa olduğu gibi kalır. */
const LATE_HOUR = /(?<!(?:sabah|gece)\s)(?<!\p{L})saat\s+([1-6])\s*['’]?\s*(?:de|da|te|ta|e|a|ye|ya)(?!\p{L})/gu;
/** "yılda 45 gün kullanıyoruz": yıllık masraf 365'e değil, kullanılan güne bölünür. */
const DAYS_USED = /(?<!\p{L})(?:yılda|senede)\s+(?:yaklaşık\s+|toplam\s+)?\d{1,3}\s+gün/u;
/** "5 ay boyunca ayda 8.000 TL": çarpımı bir mevsimin toplamıdır; masraf buna bölününce sonuç ay değil, mevsimdir. */
const MONTHS = /(?<![\d.,])(\d{1,2})\s+ay(?!\p{L})/gu;
const SEASONS: [RegExp, string][] = [
  [/(?<!\p{L})kış(?:ın|ları|lık)?(?!\p{L})/u, "kış"],
  [/(?<!\p{L})(?:yazın|yazları|yaz (?:boyu|ay|sezon)\p{L}*)(?!\p{L})/u, "yaz"],
  [/(?<!\p{L})(?:sezon|mevsim)/u, "sezon"],
];
/** Haftalık ücret ile aylık teklif: "ayda 4 hafta" metinde yazmaz ama karşılaştırma onsuz kurulamaz. */
const WEEK = /(?<!\p{L})hafta/u;
const MONTH = /(?<!\p{L})(?:ay(?:da|lık|lığı|a|ı)?|aylığına)(?!\p{L})/u;
const WEEKS_PER_MONTH = [4, 4.3, 4.33];
/** "Şimdi saat 10 buçuk" */
const NOW = /(?<!\p{L})(?:şimdi|şu an(?:da)?)\s+saat\s+(\d{1,2})(?:[.:](\d{2})|\s+(buçuk))?(?![\d.,]*\d)/u;
/** "müşteri 2 saat oturuyor": açık kalınan süre buna bölününce çıkan, bir yere sığan tur sayısıdır. */
const STAY = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:saat|dakika)\s+(?:oturuyor|oturur|kalıyor|kalır|duruyor)(?!\p{L})/u;
const TIME_CONSTANTS = [7, 12, 28, 29, 30, 31, 365];

interface Source {
  allowed: Set<number>;
  /** Metinde rakamla yazan sayılar; sabitler dahil değildir. */
  stated: Set<number>;
  held: Set<number>;
  remaining: Set<number>;
  spoiled: Set<number>;
  cash: Set<number>;
  /** "5 ay boyunca" gibi süreler ve mevsimin adı. */
  months: Set<number>;
  season: string;
  amounts: number[];
  /** Öğleden sonra olduğu yazılmamış saatler: "saat 4". */
  lateHours: Set<number>;
  /** Bir müşterinin yeri tuttuğu süre. */
  stay: number | null;
  /** Metinde yazan şu anki saat: 10 buçuk = 10,5. */
  now: number | null;
  /** Metinde yazan açılış saati. */
  opening: number | null;
  /** Hesaba girmesi beklenen her sayı; yüzdeler için kabul edilen karşılıklarıyla. */
  expected: number[][];
  count: number;
}

function readSource(source: string): Source {
  const text = lower(source);
  const stated = new Set<number>();
  const matched = (pattern: RegExp) =>
    new Set(
      [...text.matchAll(pattern)].flatMap((match) => {
        const plain = parseLocaleNumber(match[1], "tr");
        return plain === null ? [] : [plain * (SCALE[match[2]] ?? 1)];
      })
    );
  const held = matched(HELD);
  const allowed = new Set([1, 100]);
  const amounts: number[] = [];
  const expected: number[][] = [];
  let count = 0;
  for (const match of text.matchAll(NUMBER)) {
    const plain = parseLocaleNumber(match[1], "tr");
    if (plain === null) continue;
    count += 1;
    const value = plain * (SCALE[match[2]] ?? 1);
    allowed.add(value);
    stated.add(value);
    if (match[3] && !amounts.includes(value)) amounts.push(value);
    if (/(?:%|yüzde)\s*$/u.test(text.slice(0, match.index)) || text[(match.index ?? 0) + match[0].length] === "%") {
      const shares = [plain / 100, 1 - plain / 100, 1 + plain / 100].map(clean4);
      shares.forEach((share) => allowed.add(share));
      expected.push([value, ...shares]);
    } else if (!NOT_FOR_CALCULATION.test(text.slice((match.index ?? 0) + match[0].length))) expected.push([value]);
  }
  for (const [pattern, values] of CONSTANTS) if (pattern.test(text)) values.forEach((value) => allowed.add(value));
  for (const [pattern, value] of DIGIT_WORDS) {
    if (!pattern.test(text)) continue;
    allowed.add(value);
    count += 1;
  }
  // "öğlen 1'de çıkıyor" 13'tür; "akşam 5" 17'dir.
  for (const match of text.matchAll(AFTERNOON)) if (Number(match[1]) < 12) allowed.add(Number(match[1]) + 12);
  const lateHours = matched(LATE_HOUR);
  lateHours.forEach((hour) => allowed.add(hour + 12));
  const opening = text.match(OPENING)?.[1];
  for (const match of text.matchAll(FREE_WITH)) allowed.add(Number(match[1]) + Number(match[2]));
  for (const [, amount, period] of text.matchAll(SPAN)) {
    const times = SPAN_WORDS.includes(amount) ? SPAN_WORDS.indexOf(amount) + 2 : Number(amount);
    allowed.add(times * (period === "hafta" ? 7 : 12));
  }
  if (WEEK.test(text) && MONTH.test(text)) WEEKS_PER_MONTH.forEach((weeks) => allowed.add(weeks));
  const now = text.match(NOW);
  const stay = text.match(STAY)?.[1];
  if (DAYS_USED.test(text) && !stated.has(365)) allowed.delete(365);
  if (/(?<!\p{L})on(?!\p{L})/u.test(text)) allowed.add(10);
  return { allowed, stated, held, remaining: matched(REMAINING), spoiled: matched(SPOILED), lateHours, cash: matched(CASH), months: matched(MONTHS), season: SEASONS.find(([pattern]) => pattern.test(text))?.[1] ?? "dönem", stay: stay ? parseLocaleNumber(stay, "tr") : null, now: now ? Number(now[1]) + (now[3] ? 0.5 : Number(now[2] ?? 0) / 60) : null, opening: opening ? Number(opening) : null, amounts, expected, count };
}

/** Hesap sorusu sormaya değer mi: en az iki sayı olmalı. */
export const hasNumbersToCalculate = (source: string) => readSource(source).count >= 2;

interface Value { months?: boolean; seasonTotal?: boolean; seasons?: boolean; value: number; unit: string | null; held?: boolean; timeConstant?: boolean; leftOf?: number }
interface Named extends Value { used: Set<number> }
/** Yarım sefer olmaz: 3,2 sefer 4 kez gidip gelmektir. Ortalama ise kesirli kalır. */
const wholeTrips = (entry: ProposedCalculation, value: number) =>
  (/^(?:sefer|tur)$/u.test(lower(entry.unit.trim())) || /(?<!\p{L})sefer sayısı/u.test(lower(entry.label))) &&
  !/ortalama|başına|günde|günlük/u.test(lower(entry.label)) && value > 0 ? Math.ceil(clean4(value)) : value;

/** Bir masaya ya da kişiye düşen tur yukarı değil aşağı yuvarlanır: yarım kalan tur kimseye yetmez. */
const ROUNDS_EACH = /(?<!\p{L})(?:masa|kişi|usta|koltuk|makine|araç|sandalye|oda)\p{L}* başına(?!.*ortalama)/u;
const wholeRounds = (entry: ProposedCalculation, value: number, stay: number | null) =>
  value >= 1 && ((stay !== null && !/^(?:saat|dakika|tl|%)$/u.test(lower(entry.unit.trim())) && new RegExp(`^[^*/]+/${String(stay).replace(".", "\\.")}$`, "u").test(entry.expression.replace(/\s+/g, "").replace(",", "."))) || ROUNDS_EACH.test(lower(entry.label)) && (/^(?:sefer|tur)$/u.test(lower(entry.unit.trim())) || /(?<!\p{L})(?:tur|sefer) sayısı/u.test(lower(entry.label))))
    ? Math.floor(clean4(value)) : wholeTrips(entry, value);

/** Yalnızca sayı, önceki ad, + - * / ve parantez. Tanınmayan her şey hatadır; `eval` yoktur. */
function evaluate(expression: string, { allowed, stated, held, cash, months }: Source, names: ReadonlyMap<string, Named>) {
  // "1,5 * 60": üç haneli olmayan virgül ondalıktır; "1,500" belirsizdir ve reddedilir.
  const tokens = expression.replace(/(?<![\d.,])(\d+),(\d{1,2})(?![\d.,])/g, "$1.$2").match(/\d+(?:\.\d+)?|[\p{L}_][\p{L}\d_]*|[+\-*/()]|\S/gu) ?? [];
  if (tokens.length === 0 || tokens.length > 40) throw new Error("uzunluk");
  const used = new Set<number>();
  const shown: string[] = [];
  let at = 0;
  let operations = 0;

  function atom(): Value {
    const token = tokens[at++];
    if (token === "(") {
      shown.push("(");
      const inner = sum();
      if (tokens[at++] !== ")") throw new Error("parantez");
      shown.push(")");
      return inner;
    }
    if (token === undefined) throw new Error("eksik");
    if (token === "-") {
      shown.push("-");
      const inner = atom();
      return { value: -inner.value, unit: inner.unit };
    }
    if (/^\d/.test(token)) {
      // "30.000" otuz mu otuz bin mi belli değil; kural binlik ayırıcıyı yasaklar.
      if (/\.\d{3}$/.test(token)) throw new Error("ayırıcı");
      const value = Number(token);
      if (!allowed.has(value)) {
        // Model önceki sonucun adı yerine kendisini yazabiliyor: h1 = 45 * 380, h2 = 17100 - 22000.
        const same = [...names.values()].filter((named) => clean(named.value) === value);
        if (same.length !== 1) throw new Error("metinde yok");
        same[0].used.forEach((source) => used.add(source));
        shown.push(token);
        return { value: same[0].value, unit: same[0].unit, leftOf: same[0].leftOf, seasonTotal: same[0].seasonTotal };
      }
      used.add(value);
      shown.push(token);
      return { value, unit: null, months: months.has(value), held: held.has(value), timeConstant: TIME_CONSTANTS.includes(value) && !stated.has(value) };
    }
    const named = names.get(token);
    if (!named) throw new Error("tanımsız ad");
    named.used.forEach((value) => used.add(value));
    const value = clean(named.value);
    shown.push(value < 0 ? `(${value})` : String(value));
    return { value: named.value, unit: named.unit, leftOf: named.leftOf, seasonTotal: named.seasonTotal };
  }

  function product(): Value {
    let left = atom();
    let divisions = 0;
    let timeDivision = false;
    while (tokens[at] === "*" || tokens[at] === "/") {
      const operator = tokens[at++];
      shown.push(operator);
      operations += 1;
      const right = atom();
      if (operator === "/" && right.value <= 0) throw new Error("payda");
      if (right.value === 1) throw new Error("etkisiz işlem");
      // "21.600 ÷ 600 ÷ 30 = 1,2 gün": ay sonucu güne çevrilirken bölünmüş; hangisi istendiği belli değil.
      if (operator === "/") {
        divisions += 1;
        timeDivision ||= right.timeConstant === true;
      }
      if (divisions > 1 && timeDivision) throw new Error("çift bölme");
      left = {
        value: operator === "*" ? left.value * right.value : left.value / right.value,
        unit: null,
        seasonTotal: operator === "*" && [left, right].some((side) => side.months || side.seasonTotal),
        seasons: operator === "/" && right.seasonTotal,
      };
    }
    return left;
  }

  function sum(): Value {
    let left = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      const operator = tokens[at++];
      shown.push(operator);
      operations += 1;
      const right = product();
      // TL ile adet, aylık ile tek seferlik toplanmaz.
      if (left.unit && right.unit && left.unit !== right.unit) throw new Error("birim");
      if (operator === "+" && (left.held || right.held) && left.value > 0 && right.value > 0) throw new Error("emanet para");
      // "3.000 kaldı − 25.000 kaldı": ikisi de aynı kasadan; fark ne açık ne de kalan paradır.
      if (operator === "-" && left.leftOf !== undefined && left.leftOf === right.leftOf) throw new Error("aynı para");
      left = { value: operator === "+" ? left.value + right.value : left.value - right.value, unit: left.unit ?? right.unit, seasonTotal: left.seasonTotal || right.seasonTotal };
    }
    return left;
  }

  const { value, unit, seasonTotal, seasons } = sum();
  if (at !== tokens.length || !Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error("geçersiz");
  const written = shown.join(" ").replace(/\( /g, "(").replace(/ \)/g, ")");
  const base = Number(written.match(/^(\d+(?:\.\d+)?) - /)?.[1]);
  return { value, unit, used, operations, expression: written, leftOf: cash.has(base) ? base : undefined, seasonTotal, seasons };
}

/** "Kalan adet: 300 − 70" yanlış addır: 70 zaten kalandır. "Eksik kalan" ve "gereken" başka şeydir. */
function mislabelsRemaining(label: string, expression: string, { remaining, spoiled }: Pick<Source, "remaining" | "spoiled">): boolean {
  const name = lower(label);
  if (/(?<!\p{L})(?:bozul|bayat|çöpe|çürü|kırıl|ziyan)(?!\p{L}*(?:ma[dy]an|me[dy]en))/u.test(name) && /^\d+(?:\.\d+)? - \d+(?:\.\d+)?$/.test(expression) && spoiled.has(Number(expression.split(" - ")[1]))) return true;
  if (!/(?<!\p{L})(?:kalan|elde|duran|mevcut)/u.test(name) || /eksik|gerek|ihtiya|açık|lazım/u.test(name)) return false;
  return [...expression.matchAll(/ - (\d+(?:\.\d+)?)/g)].some((match) => remaining.has(Number(match[1])));
}

function cleanLabel(label: string, allowed: ReadonlySet<number>): string | null {
  // "(eksiyse zarar)" açıklamasını model ters yazabiliyor; işaret zaten sonuçta görünür.
  const words = label.replace(/\([^)]*(?:eksi|pozitif|negatif|değilse)[^)]*\)?/giu, "").replace(/[\p{C}"`<>#*|_]/gu, " ").replace(/\s+/g, " ").trim();
  // Uzun ad kesilince kapanmayan parantez kalmasın; model bazen adı değişken gibi yazar.
  const cut = withTurkishLetters(words.slice(0, 80).replace(/\s*\([^)]*$/u, "").trim());
  const text = cut.charAt(0).toLocaleUpperCase("tr-TR") + cut.slice(1);
  if (!text) return null;
  // Adın içine metinde olmayan sayı (ör. modelin kendi tahmini) yazılamaz.
  for (const match of lower(text).matchAll(NUMBER)) {
    const value = parseLocaleNumber(match[1], "tr");
    if (value === null || !allowed.has(value * (SCALE[match[2]] ?? 1))) return null;
  }
  return text;
}

/**
 * "Kapasite açığı: 21 − 24 = −3" fazlalık, "Nakit açığı: 12.000 − 55.000 = −43.000" açıktır. İşaretin
 * anlamı işlemin sırasına bağlı ve kod bunu bilemez; bu yüzden ad tarafsız yazılır, işlem yanında durur.
 */
function neutralShortage(label: string, result: number): string {
  const name = lower(label);
  const shortage = /(?<!\p{L})(?:açık|açığı|eksik|eksiği|yetersizlik|yetersizliği)(?!\p{L})/u.test(name);
  return result < 0 && shortage && !/(?<!\p{L})(?:fazla|k[aâ]r)/u.test(name) ? "Fark" : label;
}

const isClock = (label: string, unit: string) => lower(unit.trim()) === "saat" && CLOCK_LABEL.test(lower(label));

/** "En geç çıkış saati: 17 − (13 + 5) = −1" saat değildir; yanlış kurulmuş işlemdir. */
const impossibleClock = (entry: ProposedCalculation, result: number) => isClock(entry.label, entry.unit) && (result < 0 || result > 24);

/** "Gecikme: 17 − 4 = 13 saat": 4 aslında 16'dır. */
const mixesClocks = (entry: ProposedCalculation, expression: string, lateHours: ReadonlySet<number>) =>
  lower(entry.unit.trim()) === "saat" && [...expression.matchAll(/^(\d+(?:\.\d+)?) - (\d+)$/g)].some(([, left, right]) => Number(left) >= 12 && Number(left) <= 24 && lateHours.has(Number(right)));

/** "45 / 300" birimi % yazılmışsa oranın kendisi doğrudur, 100 ile çarpmak unutulmuştur. */
function asPercent<Run extends { value: number; expression: string; operations: number }>(run: Run, unit: string): Run {
  if (unit.trim() !== "%" || !/^\d+(?:\.\d+)? \/ \d+(?:\.\d+)?$/.test(run.expression) || run.expression.endsWith("/ 100")) return run;
  return { ...run, value: run.value * 100, expression: `${run.expression} * 100`, operations: run.operations + 1 };
}

/** Yer açılmadan başlamak gerekiyorsa bunu kod söyler; model "3'te başla" deyip geçebiliyor. */
const clockNote = (entry: ProposedCalculation, result: number, opening: number | null) =>
  opening !== null && isClock(entry.label, entry.unit) && lower(entry.label).includes("en geç") && result < opening ? ` (açılış saati ${opening}, ondan önce)` : "";

/** "En geç 2'de başla" ile "şimdi 10 buçuk" yan yana konmazsa model yetişen işe yetişmez diyebiliyor. */
function nowNote(entry: ProposedCalculation, result: number, now: number | null): string {
  if (now === null || !isClock(entry.label, entry.unit) || !/en geç.*başla/u.test(lower(entry.label))) return "";
  const latest = result < 7 && now >= 7 ? result + 12 : result;
  const minutes = Math.round((latest - now) * 60);
  if (Math.abs(minutes) > 8 * 60) return "";
  return minutes >= 0 ? ` (şimdi başlanırsa yetişir, ${minutes} dakika pay var)` : ` (şimdi başlansa da ${-minutes} dakika geç kalır)`;
}

/** Model sefer sayısını bulup sonra "(250 / 60) * 40" diye baştan yazıyor; o zaman da tam sefer çarpılır. */
function withWholeRounds(expression: string, rounded: ReadonlyMap<string, string>): string {
  let text = expression.replace(/\s+/g, "");
  for (const [raw, name] of rounded) {
    text = text.replaceAll(`(${raw})`, name);
    if (text.startsWith(`${raw}*`)) text = name + text.slice(raw.length);
  }
  return text;
}

/** Güvenilir olmayan işlem ve ona dayanan bütün işlemler elenir; hiçbiri kalmazsa boş döner. */
export function runModelCalculations(
  proposed: readonly ProposedCalculation[],
  source: string,
  known: readonly TextCalculation[] = []
): ModelCalculations {
  const facts = readSource(source);
  const { items, used } = compute(proposed, facts, known);
  if (items.length === 0) return NO_MODEL_CALCULATIONS;
  known.forEach((calculation) => Object.values(calculation.values).forEach((value) => used.add(value)));
  return { items, unusedAmounts: facts.amounts.filter((amount) => !used.has(amount)) };
}

function compute(proposed: readonly ProposedCalculation[], facts: Source, known: readonly TextCalculation[]) {
  const { allowed } = facts;
  const already = new Set(known.flatMap((calculation) => Object.values(calculation.values)));
  const names = new Map<string, Named>();
  const taken = new Set<string>();
  const rounded = new Map<string, string>();
  const items: ModelCalculation[] = [];
  const used = new Set<number>();
  for (const entry of proposed.slice(0, MAX_MODEL_CALCULATIONS + MAX_MISSING_CALCULATIONS)) {
    const name = entry.name.trim();
    // Aynı ad iki kez verilirse hangisinin kastedildiği belli değildir.
    if (taken.has(name)) {
      names.delete(name);
      continue;
    }
    taken.add(name);
    try {
      const run = asPercent(evaluate(withWholeRounds(entry.expression, rounded), facts, names), entry.unit);
      if (wholeRounds(entry, run.value, facts.stay) !== run.value) rounded.set(entry.expression.replace(/\s+/g, ""), name);
      if (mislabelsRemaining(entry.label, run.expression, facts) || impossibleClock(entry, run.value) || mixesClocks(entry, run.expression, facts.lateHours)) continue;
      const written = entry.unit.replace(/[^\p{L}%₺/ ]/gu, "").trim().slice(0, 16);
      const unit = run.seasons && lower(written) === "ay" ? facts.season : written;
      if (unit === "%" && run.unit !== "%" && !/(?<!\d)100(?!\d)/.test(run.expression)) continue;
      names.set(name, { value: wholeRounds(entry, run.value, facts.stay), unit: lower(unit) || null, used: run.used, leftOf: run.leftOf, seasonTotal: run.seasonTotal });
      const label = cleanLabel(unit === written ? entry.label : entry.label.replace(/\s*\(ay\)/iu, ""), allowed);
      const result = clean(run.value);
      if (run.operations === 0 || !unit || !label || already.has(Math.abs(result))) continue;
      const whole = wholeRounds(entry, result, facts.stay);
      const wholeNote = whole === result ? "" : whole < result ? ` (tam ${whole} tur sığar)` : ` (${whole} sefer gerekir)`;
      if (items.some((item) => item.expression === run.expression || (Math.abs(item.result) === Math.abs(result) && lower(item.unit) === lower(unit)))) continue;
      items.push({ label: neutralShortage(label, result) + clockNote(entry, result, facts.opening) + nowNote(entry, result, facts.now) + wholeNote, expression: run.expression, result, unit });
      run.used.forEach((value) => used.add(value));
    } catch {
      // Ad tanımsız kalır; ona dayanan işlemler de elenir.
    }
  }
  return { items, used };
}

export function formatAmount(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 2 }).format(value).replace("-", "−");
}

/** "Kalan alacak: 90.000 − 35.000 = 55.000 TL" */
export function modelCalculationLine(calculation: ModelCalculation, locale: Locale): string {
  const expression = calculation.expression
    .replace(/\d+(?:\.\d+)?/g, (digits) => new Intl.NumberFormat(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 4 }).format(Number(digits)))
    .replace(/-/g, "−").replace(/\*/g, "×").replace(/\//g, "÷");
  const result = formatAmount(calculation.result, locale);
  return `${calculation.label}: ${expression} = ${calculation.unit === "%" ? (locale === "en" ? `${result}%` : `%${result}`) : `${result} ${calculation.unit}`.trim()}`;
}

export function modelCalculationsForPrompt(calculations: ModelCalculations): string {
  if (calculations.items.length === 0) return "";
  return (
    "REFERANS HESAPLAR (operasyonel veriden kod tarafından hesaplandı, doğrudan alıntılanabilir):\n" +
    calculations.items.map((item) => `- ${modelCalculationLine(item, "tr").replace(/−/g, "-")}`).join("\n")
  );
}

const shownNumber = (shown: string) => parseLocaleNumber(shown.replace(/[^\d.,]/g, ""), "tr");
const resultsIn = (text: string) => [...text.matchAll(/ = (?:%)?(-?)([\d.]+(?:,\d+)?)/g)].flatMap(([, sign, digits]) => {
  const value = parseLocaleNumber(digits, "tr");
  return value === null ? [] : [sign ? -value : value];
});
/** 21,27 ay için "21-22 ay", 488,89 adet için "489 adet" uydurma değildir. Küçük sayıda yuvarlama anlamı değiştirir. */
const isRounding = (whole: number, exact: number) =>
  Number.isInteger(whole) && !Number.isInteger(exact) && Math.abs(exact) >= 10 && Math.abs(whole - Math.abs(exact)) < 1;

/** Sayı, yapılmış bir hesabın tam sayıya yuvarlanmış hâli mi? */
export function roundedFromResults(shown: string, results: string): boolean {
  const whole = shownNumber(shown);
  return whole !== null && resultsIn(results).some((exact) => isRounding(whole, exact));
}

/**
 * Karar cümlesindeki sayının işlemi. Önce okumanın kendi hesaplarına bakılır; yoksa metindeki ve önceki
 * sonuçlardaki iki sayının tek işlemi aranır. Yalnızca tek bir işlem bu sayıyı veriyorsa ve birimi yazılıysa kabul edilir.
 */
export function supportingCalculations(
  claims: readonly string[],
  missing: readonly string[],
  proposed: readonly ProposedCalculation[],
  source: string,
  results: string
): ModelCalculation[] {
  const own = runModelCalculations(proposed, source).items;
  const { stated, amounts } = readSource(source);
  // 40 TL ile 15 adet toplanıp "55 adet" yazılmaz; birimi bilinen sayılar yalnızca kendi türüyle toplanır.
  const money = new Set(amounts);
  const counted = new Set([...results.matchAll(/ = (-?)([\d.]+(?:,\d+)?) (\p{L}+)/gu)].flatMap(([, , digits, unit]) => {
    const value = parseLocaleNumber(digits, "tr");
    if (value === null) return [];
    if (lower(unit) !== "tl") return [value];
    money.add(value);
    return [];
  }));
  const mixed = (left: number, right: number) =>
    (money.has(left) && counted.has(right) && !counted.has(left)) || (money.has(right) && counted.has(left) && !counted.has(right));
  const pool = [...new Set([...stated, ...resultsIn(results).map(Math.abs)])];
  return missing.flatMap((shown) => {
    const wanted = shownNumber(shown);
    if (!wanted) return [];
    const same = (value: number) => Math.abs(Math.abs(value) - wanted) <= Math.max(0.005, wanted * 0.002);
    const known = own.find((item) => same(item.result)) ?? own.find((item) => isRounding(wanted, item.result));
    // Aynı sonuç kartta zaten varsa ikinci kez yazılmaz.
    if (known) return resultsIn(results).some((result) => Math.abs(result) === Math.abs(known.result)) ? [] : [known];
    const at = claims.map((claim) => claim.split(shown)[1]).find((rest) => rest !== undefined) ?? "";
    const unit = lower(at).match(/^\s*(tl|adet|gün|ay|saat|kilo|kg|litre|metre|kişi)(?!\p{L})/u)?.[1];
    if (!unit) return [];
    const ways = pool.flatMap((left, index) => pool.slice(index + 1).flatMap((right) => {
      const [big, small] = left > right ? [left, right] : [right, left];
      const sums = mixed(big, small) ? [] : [[`${big} - ${small}`, big - small], [`${big} + ${small}`, big + small]];
      return [...sums, [`${big} * ${small}`, big * small], [`${big} / ${small}`, big / small]] as [string, number][];
    })).filter(([, value]) => same(value));
    return ways.length === 1 ? [{ label: "Karara esas sonuç", expression: ways[0][0], result: clean(ways[0][1]), unit: unit === "tl" ? "TL" : unit }] : [];
  });
}

/** Okumanın dayandığı işlemler karta eklenir; içlerinde geçen tutar artık "hesaba girmedi" sayılmaz. */
export function withAdded(calculations: ModelCalculations, added: readonly ModelCalculation[]): ModelCalculations {
  const used = new Set(added.flatMap((item) => (item.expression.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)));
  return { items: [...calculations.items, ...added], unusedAmounts: calculations.unusedAmounts.filter((amount) => !used.has(amount)) };
}

/**
 * İkinci soruda gelen eksik hesaplar sona eklenir. Modele silme yetkisi verilmez: denemede
 * kararın dayandığı doğru hesapları da sildi (Aralık 2026). Elemeyi yalnızca kod yapar.
 */
export function withMissing(proposed: readonly ProposedCalculation[], missing: readonly ProposedCalculation[]): ProposedCalculation[] {
  const first = proposed.slice(0, MAX_MODEL_CALCULATIONS);
  const names = new Set(first.map((entry) => entry.name.trim()));
  // Aynı adla gelen ek hesap ilkini geçersiz kılmasın.
  return [...first, ...missing.slice(0, MAX_MISSING_CALCULATIONS).filter((entry) => !names.has(entry.name.trim()))];
}

/**
 * İkinci soru yalnızca ilk hesap boş kaldıysa ya da metindeki bir sayı (tutar, adet, saat) hiçbir işleme girmediyse sorulur.
 * Denemede ilk hesap yeterliyken eklenenlerin çoğu kararı bulandırdı (Aralık 2026).
 */
export function needsCompletion(proposed: readonly ProposedCalculation[], source: string): boolean {
  const facts = readSource(source);
  const { items, used } = compute(proposed, facts, []);
  return items.length === 0 || facts.expected.some((values) => !values.some((value) => used.has(value)));
}

/** İkinci soruya giden liste: yalnızca koddan geçen hesaplar, adı ve sonucuyla. */
export function namedResults(proposed: readonly ProposedCalculation[], source: string): string {
  const facts = readSource(source);
  const names = new Map<string, Named>();
  const rounded = new Map<string, string>();
  return proposed.slice(0, MAX_MODEL_CALCULATIONS).flatMap((entry) => {
    const name = entry.name.trim();
    try {
      const run = asPercent(evaluate(withWholeRounds(entry.expression, rounded), facts, names), entry.unit);
      if (wholeRounds(entry, run.value, facts.stay) !== run.value) rounded.set(entry.expression.replace(/\s+/g, ""), name);
      const label = cleanLabel(entry.label, facts.allowed);
      if (names.has(name) || !label || mislabelsRemaining(entry.label, run.expression, facts) || impossibleClock(entry, run.value)) return [];
      names.set(name, { value: wholeRounds(entry, run.value, facts.stay), unit: lower(entry.unit.trim()) || null, used: run.used, leftOf: run.leftOf });
      return [`${name} | ${label} | ${entry.expression} = ${clean(run.value)} ${entry.unit}`];
    } catch {
      return [];
    }
  }).join("\n");
}
