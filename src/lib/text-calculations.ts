/**
 * Kullanıcının yazdığı metindeki sayılardan kesin hesaplar.
 *
 * "Sayıyı kod hesaplar, model açıklar": yerel model bölme, fark ve yüzde
 * hesabında yanılır ya da hesabı hiç yapmaz. Sık sorulan birkaç hesap burada
 * yapılır; hem kullanıcıya gösterilir hem modele REFERANS HESAPLAR olarak verilir.
 *
 * Kural: emin değilse susar. Bir nicelik metinde farklı değerlerle birden çok
 * kez geçiyorsa (iki ürün, iki ödeme) veya hesabın girdileri birbirinden uzaksa
 * o hesap üretilmez. Hesapsız metin hata değildir. Yalnız Türkçe metin okunur.
 */
import { parseLocaleNumber } from "./ai/number-claims";
import { t, type Locale, type ShellKey } from "./i18n";

export const CALCULATION_KINDS = [
  "stockCover", "stockGap", "stockSlack", "minOrderCost", "minOrderDays",
  "priceUp", "priceDown", "offerSaves", "offerAboveNew", "offerAboveOld",
  "scrapUp", "scrapDown", "scrapCostUp", "scrapCostDown",
  "discount", "cashGap", "cashLeft", "cashAfterGap", "cashAfterLeft",
  "cashExpectedGap", "cashExpectedLeft", "cashExpectedLate",
] as const;
export type CalculationKind = (typeof CALCULATION_KINDS)[number];

export interface TextCalculation {
  kind: CalculationKind;
  values: Record<string, number>;
}

/** Sayı + isteğe bağlı ölçek. Sayının veya "bin"in yarısı eşleşip değeri bozamaz. */
const NUM = "(?<![\\d.,%])(\\d+(?:[.,]\\d+)*)(?![.,]?\\d)(?:\\s*(bin(?!a)|milyon|milyar))?(?!\\s*(?:bin(?!a)|milyon|milyar))";
/** Etiket ile sayı arası: başka sayı veya cümle sonu geçilmez. */
const GAP = "[^.!?;\\n\\d%]{0,25}?";
const TL = "\\s*(?:tl|₺|lira)";
const NOT_COUNT = "(?!\\s*(?:tl|₺|lira|euro|dolar|usd|eur|%|gün|hafta|ay(?!\\p{L}|r)|saat|kişi))";
const FROM = "['’]?\\s*(?:den|dan|ten|tan)";
const TO = "['’]?\\s*(?:ye|ya|e|a|na|ne)(?!\\p{L})";
const UNIT = "(gönderi|adet|kg|kilo|litre|lt|sefer|koli|paket|ton|metre|palet|kutu|sipariş|kargo|saat|müşteri|öğün|parça)";
/** Stok adedi: ardından ölçü birimi ya da cümle/satır sonu gelmeli ("stokta 3 binada" adet değildir). */
const COUNT = "(?=\\s*(?:adet|kg|kilo|litre|lt|koli|paket|ton|kutu|birim|parça|metre|şişe|çuval|palet|[,;\\n(]|\\.(?:\\s|$)|$))";
/** Bir hesabın girdileri bu kadar karakterden uzağa yayılıyorsa aynı konu sayılmaz. */
const MAX_SPAN = 300;

const MEASURE = "adet|kg|kilo|litre|lt|koli|paket|ton|kutu|birim|parça|metre|şişe|çuval|palet|gönderi|sefer|sipariş|kargo";
/** Sayı güncel bir düzeyi değil değişimi, farkı, gecikmeyi ya da eski değeri anlatıyor ("85 adet düştü", "120 adetten"). */
const NOT_LEVEL = new RegExp(
  `^\\s*(?:bin|milyon|milyar)?\\s*(?:${MEASURE}|tl|₺|lira|gün|hafta)?(?:['’]?(?:den|dan|ten|tan)(?!\\p{L})` +
    "|\\s*(?:[-–/]|ila|ile)\\s*\\d|\\s*(?:düş|azal|art[ıtm]|arttı|eksil|eksik|fazla|gerid|gecik|geç(?!\\p{L})|erken|açık|açığ|fark|hedef|sonra|önce|vardı|idi|kaybett))",
  "u"
);
/** Kasaya girecek para. "Gelecek hafta" bir tarih, "gelmeyecek" ise giriş değildir. */
const INCOMING_WORD = "(?:tahsilat(?!\\p{L}*(?: \\p{L}+)? (?:yok|gelme|gecik|iptal))|gelecek(?!ti| hafta| ay| yıl| sene| pazar| salı| çarş| perş| cuma)|gelir(?! vergi)(?!\\p{L})|girecek(?!ti)|yatacak(?!tı))";
const INCOMING = new RegExp(`(?:tl|₺|lira) (?:\\p{L}+ ){0,2}${INCOMING_WORD}`, "u");
const NOT_CURRENT = /hedef|geçen|eski|önceki|planlan|tahmin/u;

interface Found { value: number; at: number; unit: string | null }

function parse(digits: string, scale: string | undefined): number | null {
  const value = parseLocaleNumber(digits, "tr");
  if (value === null) return null;
  return value * (scale === "bin" ? 1e3 : scale === "milyon" ? 1e6 : scale === "milyar" ? 1e9 : 1);
}

/** Kalıpların bulduğu tek değer; hiç yoksa, sıfırsa ya da çelişiyorsa null. */
function single(text: string, patterns: readonly string[]): Found | null {
  let found: Found | null = null;
  for (const pattern of patterns) {
    for (const match of text.matchAll(new RegExp(pattern, "gu"))) {
      const value = parse(match[1], match[2]);
      if (value === null || value <= 0) return null;
      if (found && found.value !== value) return null;
      const start = match[0].indexOf(match[1]);
      const at = match.index ?? 0;
      const tail = text.slice(at + start + match[1].length);
      if (NOT_LEVEL.test(tail) || NOT_CURRENT.test(match[0].slice(0, start))) return null;
      const unit = tail.match(new RegExp(`^\\s*(?:(?:bin|milyon) )?(${MEASURE})`, "u"))?.[1] ?? null;
      found ??= { value, at, unit: unit === "kilo" ? "kg" : unit === "lt" ? "litre" : unit };
    }
  }
  return found;
}

/** "X'den Y'ye": tek bir değişim varsa. */
function change(text: string, pattern: string): { from: number; to: number; at: number } | null {
  const matches = [...text.matchAll(new RegExp(pattern, "gu"))];
  if (matches.length !== 1) return null;
  const from = parse(matches[0][1], matches[0][2]);
  const to = parse(matches[0][3], matches[0][4]);
  if (from === null || to === null || from <= 0 || to <= 0 || from === to) return null;
  return { from, to, at: matches[0].index ?? 0 };
}

const near = (...items: { at: number }[]) =>
  Math.max(...items.map((i) => i.at)) - Math.min(...items.map((i) => i.at)) <= MAX_SPAN;
/** Koli ile adet bölünmez; birimi yazılmamış sayı her birimle uyumludur. */
const sameUnit = (a: Found, b: Found) => !a.unit || !b.unit || a.unit === b.unit;
/** İkili kayan nokta artığını siler (0,1 + 0,2). */
const clean = (value: number, digits = 2) => Number(value.toFixed(digits));

function stockCalculations(text: string, out: TextCalculation[]) {
  const stock = single(text, [
    `(?<!emniyet |güvenlik |asgari |minimum |fazla )sto(?:k|ğ)(?:ta|u|umuz|umuzda|unda|lar|larda)?(?!\\p{L})${GAP}${NUM}${COUNT}`,
    `${NUM}\\s*(?:adet|kg|kilo|litre|koli|paket|ton|kutu)\\s+(?:stok|stoğ)`,
  ]);
  const daily = single(text, [
    `günlük (?:ortalama )?(?:satış|tüketim|kullanım|talep|çıkış)\\p{L}*${GAP}${NUM}${NOT_COUNT}`,
    `günde (?:ortalama |yaklaşık )?${NUM}\\s*(?:adet|kg|kilo|litre|koli|paket|ton|kutu)?\\s*(?:sat[ıi]|tüket|kullan|çık|gid)`,
  ]);
  if (!stock || !daily || !near(stock, daily) || !sameUnit(stock, daily)) return;
  const cover = stock.value / daily.value;
  out.push({ kind: "stockCover", values: { stock: stock.value, daily: daily.value, days: clean(cover, 1) } });

  const leadDays = single(text, [`(?:tedarik|temin|termin|teslim(?:at)? süre)\\p{L}*(?: süre\\p{L}*)?${GAP}${NUM}\\s*gün(?!lük)`]);
  const leadWeeks = single(text, [`(?:tedarik|temin|termin|teslim(?:at)? süre)\\p{L}*(?: süre\\p{L}*)?${GAP}${NUM}\\s*hafta(?!lık)`]);
  const lead = leadDays && leadWeeks ? null : leadDays ?? (leadWeeks && { ...leadWeeks, value: leadWeeks.value * 7 });
  if (lead && near(stock, daily, lead)) {
    if (lead.value > cover) {
      out.push({ kind: "stockGap", values: {
        lead: lead.value, days: clean(cover, 1), gap: clean(lead.value - cover, 1),
        units: clean(lead.value * daily.value - stock.value, 0), daily: daily.value, stock: stock.value,
      } });
    } else {
      out.push({ kind: "stockSlack", values: { lead: lead.value, slack: Math.floor(cover - lead.value) } });
    }
  }

  const minOrder = single(text, [`(?:en az|minimum|asgari|min\\.?) sipariş\\p{L}*${GAP}${NUM}${NOT_COUNT}`]);
  if (!minOrder || !near(stock, daily, minOrder) || !sameUnit(minOrder, daily)) return;
  out.push({ kind: "minOrderDays", values: { qty: minOrder.value, daily: daily.value, days: clean(minOrder.value / daily.value, 1) } });
  const cost = unitCost(text);
  if (cost && near(minOrder, cost)) {
    out.push({ kind: "minOrderCost", values: { qty: minOrder.value, cost: cost.value, total: clean(minOrder.value * cost.value) } });
  }
}

function unitCost(text: string): Found | null {
  return single(text, [`(?:birim|adet|parça) (?:maliyet|alış fiyat)\\p{L}*${GAP}${NUM}${TL}`]);
}

function priceCalculations(text: string, out: TextCalculation[]) {
  // Birim fiyat olduğu "gönderi başına" gibi açıkça yazılmalı; toplam tutar hacimle çarpılmaz.
  const units = new Set([...text.matchAll(new RegExp(`${UNIT} başına`, "gu"))].map((m) => m[1]));
  if (units.size !== 1) return;
  const unit = [...units][0];
  const price = change(text, `${NUM}(?:${TL})?${FROM}\\s+${NUM}${TL}${TO}`);
  const volume = single(text, [
    `(?:ayda|aylık) (?:ortalama |yaklaşık |toplam )?${NUM}\\s*${unit}`,
    `aylık ${unit}\\p{L}*${GAP}${NUM}${NOT_COUNT}`,
  ]);
  if (!price || !volume || !near(price, volume)) return;
  const { from, to } = price;
  const monthly = (difference: number) => clean(Math.abs(difference) * volume.value);
  out.push({ kind: to > from ? "priceUp" : "priceDown", values: { from, to, volume: volume.value, total: monthly(to - from) } });

  const offer = single(text, [`${NUM}${TL}(?:${TO})? (?:fiyat )?(?:teklif|öner)`, `teklif\\p{L}*${GAP}${NUM}${TL}`]);
  if (!offer || !near(price, volume, offer)) return;
  const values = { offer: offer.value, volume: volume.value };
  if (offer.value < to) out.push({ kind: "offerSaves", values: { ...values, to, total: monthly(to - offer.value) } });
  if (offer.value > to) out.push({ kind: "offerAboveNew", values: { ...values, to, total: monthly(offer.value - to) } });
  if (to > from && offer.value > from && offer.value < to) {
    out.push({ kind: "offerAboveOld", values: { ...values, from, total: monthly(offer.value - from) } });
  }
}

function scrapCalculations(text: string, out: TextCalculation[]) {
  const percent = "(?:%|yüzde )\\s*(\\d+(?:,\\d+|\\.\\d{1,2})?)(?![.,]?\\d)()";
  const rate = change(text, `(?:fire|hurda|ıskarta)\\p{L}*(?: oran\\p{L}*)?[^.!?;\\n\\d%]{0,25}?${percent}${FROM}\\s+${percent}${TO}`);
  const production = single(text, [
    `(?:aylık|ayda) (?:ortalama |yaklaşık |toplam )?üretim\\p{L}*${GAP}${NUM}${NOT_COUNT}`,
    `(?:ayda|aylık) (?:ortalama |yaklaşık |toplam )?${NUM}\\s*(?:adet|kg|kilo|parça|paket)?\\s*üret`,
  ]);
  if (!rate || !production || rate.from > 100 || rate.to > 100 || !near(rate, production)) return;
  const up = rate.to > rate.from;
  const units = clean((Math.abs(rate.to - rate.from) / 100) * production.value, 0);
  out.push({ kind: up ? "scrapUp" : "scrapDown", values: { from: rate.from, to: rate.to, production: production.value, units } });
  const cost = unitCost(text);
  if (cost && near(rate, production, cost)) {
    out.push({ kind: up ? "scrapCostUp" : "scrapCostDown", values: { units, cost: cost.value, total: clean(units * cost.value) } });
  }
}

function cashCalculations(text: string, out: TextCalculation[]) {
  const amount = single(text, [
    `${NUM}(?:${TL})?['’]?\\s*(?:lik|lık|luk|lük)?(?:${TL})?['’]?(?:lik|lık)? (?:borc|borç|alaca|fatura|hakediş)`,
    `(?:borc|borç|alacak|alacağ|fatura)(?!\\p{L}*(?:lı|sız))\\p{L}*${GAP}${NUM}${TL}`,
  ]);
  const percent = single(text, ["(?:%|yüzde )\\s*(\\d+(?:,\\d+|\\.\\d{1,2})?)(?![.,]?\\d)() (?:\\p{L}+ )?(?:indirim|iskonto)"]);
  let net: Found | null = null;
  // İndirim ile tutar aynı cümlede olmalı; rakibin indirimi müşterinin borcuna uygulanmaz.
  const between = amount && percent ? text.slice(Math.min(amount.at, percent.at), Math.max(amount.at, percent.at)) : "";
  const linked = !/[.!?;]\s|\n|rakip/u.test(between);
  if (amount && percent && percent.value < 100 && linked) {
    const cut = clean((amount.value * percent.value) / 100);
    net = { value: clean(amount.value - cut), at: amount.at, unit: null };
    out.push({ kind: "discount", values: { pct: percent.value, amount: amount.value, net: net.value, cut } });
  }

  // Para kime ait belli değilse nakit hesabı yapılmaz: "bize 240 bin TL ödenecek" bir gider değildir.
  if (/(?<!\p{L})(?:bize|tarafımıza|hesabımıza)(?!\p{L})/u.test(text)) return;
  const receivable = /müşteri|bayi(?!l)|alacak|alacağ/u.test(text) && !/borcum|tedarikçi|satıcı|faturamız/u.test(text);
  const cash = single(text, [`(?:kasada|kasamızda|hesapta|hesabımızda|bankada)(?!\\p{L})${GAP}${NUM}${TL}`, `${NUM}${TL} nakit`]);
  const due = single(text, [
    `${NUM}${TL} (?:\\p{L}+ ){0,2}(?:ödenecek(?!ti)|ödeyeceğiz|ödememiz|ödemem|ödemesi var|ödemek zorunda)`,
  ]);
  if (!cash || !due || !near(cash, due)) return;
  // Metinde bu hesaba girmeyen başka bir ödeme varsa "kalır" cümlesi yanlıştır: 60.000'den yalnız maaş değil kira da çıkacak.
  const other = new RegExp(`${NUM}${TL} (?:\\p{L}+ ){0,2}(?:fatura|kira|maaş|taksit|çek|senet|vergi|stopaj|sgk|mal parası|vereceğiz|lazım)`, "gu");
  const counted = [cash.value, due.value, amount?.value, net?.value];
  for (const match of text.matchAll(other)) {
    const value = parse(match[1], match[2]);
    if (!counted.slice(0, 2).includes(value ?? undefined) && !(receivable && counted.includes(value ?? undefined))) return;
  }
  // Kasaya girecek başka para yazılmışsa onu saymayan "eksik" yanıltır: 22.000 + 9.500 varken
  // 37.200 için açık 15.200 değil 5.700'dür. Zamanı bilinmediği için cümle koşullu kurulur.
  if (INCOMING.test(text)) {
    const expected = single(text, [`${NUM}${TL} (?:\\p{L}+ ){0,2}${INCOMING_WORD}`]);
    if (!expected || expected.at === due.at || expected.at === cash.at || !near(cash, due, expected)) return;
    const total = clean(cash.value + expected.value);
    const after = clean(total - due.value);
    out.push({ kind: after < 0 ? "cashExpectedGap" : "cashExpectedLeft", values: { cash: cash.value, expected: expected.value, total, due: due.value, left: Math.abs(after) } });
    // Para ödemeden sonra da gelebilir: maaş cuma, tahsilat pazartesiyse cuma günkü açık yazılmalı.
    if (cash.value < due.value) {
      out.push({ kind: "cashExpectedLate", values: { cash: cash.value, expected: expected.value, due: due.value, left: clean(due.value - cash.value) } });
    }
    return;
  }
  const left = clean(cash.value - due.value);
  out.push({ kind: left < 0 ? "cashGap" : "cashLeft", values: { cash: cash.value, due: due.value, left: Math.abs(left) } });
  if (net && receivable && near(cash, due, net)) {
    const total = clean(cash.value + net.value);
    const after = clean(total - due.value);
    out.push({ kind: after < 0 ? "cashAfterGap" : "cashAfterLeft", values: { cash: cash.value, net: net.value, total, due: due.value, left: Math.abs(after) } });
  }
}

/** Metinden güvenle yapılabilen hesaplar; yoksa boş liste. */
export function calculateFromText(text: string | null | undefined): TextCalculation[] {
  if (!text) return [];
  const lower = text.toLocaleLowerCase("tr-TR").replace(/\s*\n\s*/g, "\n").replace(/[ \t]+/g, " ");
  const out: TextCalculation[] = [];
  stockCalculations(lower, out);
  priceCalculations(lower, out);
  scrapCalculations(lower, out);
  cashCalculations(lower, out);
  return out;
}

export function calculationLine(calculation: TextCalculation, locale: Locale): string {
  const format = new Intl.NumberFormat(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 2 });
  const params = Object.fromEntries(Object.entries(calculation.values).map(([key, value]) => [key, format.format(value)]));
  return t(locale, `calc.${calculation.kind}` as ShellKey, params);
}

/** Modele giden blok. Yalnız sabit cümle ve sayı içerir; kullanıcı metni taşımaz. */
export function calculationsForPrompt(calculations: readonly TextCalculation[]): string {
  if (calculations.length === 0) return "";
  return (
    "REFERANS HESAPLAR (operasyonel veriden kod tarafından hesaplandı, doğrudan alıntılanabilir):\n" +
    calculations.map((calculation) => `- ${calculationLine(calculation, "tr")}`).join("\n")
  );
}
