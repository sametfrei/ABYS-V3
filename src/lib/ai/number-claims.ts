/**
 * Bağlama duyarlı sayı doğrulama (Ask, risk değerlendirmesi ve karar analizi
 * aynı kuralı kullanır; tüm sağlayıcılarda sunucuda uygulanır).
 *
 * Kurallar:
 * 1. Kaynak olgusu: model metnindeki bir sayı, kaynakta AYNI değerle, uyumlu
 *    birimle ve aynı KPI/ölçümle bağlıysa desteklidir. Başka bir KPI'ya ait aynı
 *    sayı (ör. stok hedefi 5) iade oranı hakkındaki bir iddiayı desteklemez.
 * 2. Türetilmiş değer (kat, yüzde değişim, hedefe kalan/aşan fark, kaynaklar
 *    arası fark, işaretli değişim): yalnızca sunucunun deterministik olarak
 *    hesaplayıp yapılandırılmış kanıta eklediği sonuçla ya da kaynakta aynı KPI
 *    için aynen yazılmış türetilmiş ifadeyle desteklenir. Kaynakta aynı sayının
 *    herhangi bir yerde geçmesi yetmez.
 * 3. Sayı biçimi: TR ve EN gösterimleri ayrı ve açık kurallarla ayrıştırılır.
 *    "2,5" her zaman 2.5'tir, asla 25 değildir. Yalnızca "80.000" / "80,000"
 *    gibi tek ayırıcı + üç hane belirsizdir; yerel ayar verilmemişse çözülmez ve
 *    doğrulanmamış sayılır.
 *
 * 4. Eşleşme yapılamıyorsa iddia doğrulanmamıştır: KPI'ya bağlanamayan sayı
 *    başka bir KPI'nın aynı değerini kullanamaz. Bağsız sayılar yalnızca yine
 *    bağsız bir kaynak değeriyle, aynı yakın bağlam sözcüğünü paylaşıyorsa
 *    (ör. "3 gün WMS kesintisi") eşleşir. TR/EN KPI adları için sabit eş
 *    anlamlılar kullanılır (İade oranı = Return rate).
 * 5. Birim: kaynak değerinin birimi (doğrudan, tablo satırından ya da KPI
 *    tanımından) iddianın birimiyle aynı olmalıdır; birimsiz "4,8" iddiası
 *    "%4,8" kaynağıyla, "%4,8" iddiası birimi bilinmeyen kaynakla eşleşmez.
 *    Yalnızca aynı birimin yazım eşdeğerleri (TL = ₺ = TRY, % = yüzde =
 *    percent, gün = day) kabul edilir. Tek istisna: açık işlem ifadesindeki
 *    birimsiz işlenen ("(4,2 − 2,5)") aynı KPI'nın birimli değerine eşlenir.
 * 6. Kullanıcının sorusundaki sayılar kurum verisi değildir; yalnızca aynı
 *    cümlede açıkça varsayım olarak etiketlenmişse ("Sorunuzdaki varsayım:
 *    %25") aktarılabilir.
 *
 * Tarihler, saatler, kaynak referansları (E1, kpi:…@…), kodlar ve satır başı
 * liste numaraları sayı iddiası sayılmaz. 10'a kadar tam sayılar yalnızca
 * adet/sıra anlamında (birimsiz, türetilmiş değil, bir KPI adının hemen
 * ardından gelmiyorsa) serbesttir.
 */

export type NumberLocale = "tr" | "en";
export type NumberUnit = "%" | "x" | "TRY" | "EUR" | "USD" | "day" | "hour" | "point";

export interface NumberOccurrence {
  raw: string;
  index: number;
  end: number;
  /** Ayrıştırılan değer; güvenli biçimde çözülemiyorsa null. */
  value: number | null;
  unit: NumberUnit | null;
  /** Kat, yüzde değişim, fark gibi hesaplanmış bir değer mi. */
  derived: boolean;
  /** Bağlı olduğu KPI/ölçüm (normalize ad) ya da bağsız. */
  metric: string | null;
  /** Adet/sıra/tarih/ölçek gibi denetim dışı kullanım. */
  exempt: boolean;
  /** Kaynak tarafında: sunucunun deterministik hesabından mı geliyor. */
  serverDerived?: boolean;
  /** Yıl (1900–2100) olarak yorumlanan birimsiz tam sayı. */
  year?: boolean;
  /** Sayının yakın bağlamındaki içerik sözcükleri (KPI'sız eşleşme için). */
  anchors: string[];
  /** Açık bir işlem ifadesinin işleneni mi: "(4,2 − 2,5)", "(80.000 / 100.000)", "70.000 → 80.000". */
  operand?: boolean;
}

// ── 1. Sayı ayrıştırma ────────────────────────────────────────────────────

function validGrouping(parts: string[]): boolean {
  return (
    parts[0].length >= 1 &&
    parts[0].length <= 3 &&
    !(parts[0].length > 1 && parts[0].startsWith("0")) &&
    parts[0] !== "0" &&
    parts.slice(1).every((group) => group.length === 3)
  );
}

/**
 * Tek bir sayı gösterimini ayrıştırır. Kurallar:
 * - ayırıcısız: tam sayı;
 * - hem "." hem "," varsa: son ayırıcı ondalık, diğeri üçlü gruplu binlik;
 * - aynı ayırıcı birden çok kez: binlik (üçlü gruplar zorunlu);
 * - tek ayırıcı ve ardından 3 haneden farklı: ondalık ("2,5", "4.8", "14,29");
 * - tek ayırıcı ve ardından tam 3 hane ("80.000", "80,000"): belirsiz → yerel
 *   ayar ister (TR: "." binlik, "," ondalık; EN: "," binlik, "." ondalık).
 */
export function parseLocaleNumber(token: string, locale?: NumberLocale): number | null {
  if (!/^\d+(?:[.,]\d+)*$/.test(token)) return null;
  const separators = token.match(/[.,]/g) ?? [];
  if (separators.length === 0) return Number(token);
  const parts = token.split(/[.,]/);
  const kinds = new Set(separators);
  if (kinds.size === 2) {
    const decimal = separators[separators.length - 1];
    const thousands = decimal === "." ? "," : ".";
    if (separators.slice(0, -1).some((sep) => sep !== thousands)) return null;
    const integerParts = parts.slice(0, -1);
    if (!validGrouping(integerParts)) return null;
    return Number(`${integerParts.join("")}.${parts[parts.length - 1]}`);
  }
  if (separators.length > 1) return validGrouping(parts) ? Number(parts.join("")) : null;
  const [integer, fraction] = parts;
  if (fraction.length !== 3 || !validGrouping(parts)) return Number(`${integer}.${fraction}`);
  if (!locale) return null;
  const sep = separators[0];
  const isThousands = (locale === "tr" && sep === ".") || (locale === "en" && sep === ",");
  return isThousands ? Number(integer + fraction) : Number(`${integer}.${fraction}`);
}

// ── 2. KPI/ölçüm adları ──────────────────────────────────────────────────

const lower = (text: string) => text.toLocaleLowerCase("tr-TR");

interface LabelPattern {
  key: string;
  words: string[];
}

function labelWords(label: string): string[] {
  return (lower(label.replace(/\([^)]*\)/g, " ")).match(/\p{L}+/gu) ?? []).filter((word) => word.length >= 2);
}

function toPattern(label: string): LabelPattern | null {
  const words = labelWords(label);
  if (words.length === 0 || words.join("").length < 3) return null;
  return { key: words.join(" "), words };
}

function wordMatches(labelWord: string, word: string): boolean {
  if (word === labelWord) return true;
  const stem = labelWord.length <= 4 ? labelWord : labelWord.slice(0, Math.max(4, labelWord.length - 1));
  return word.startsWith(stem) && word.length <= labelWord.length + 6;
}

/** TR/EN KPI eş anlamlıları (aynı grup = aynı KPI). */
const KPI_ALIASES: readonly string[][] = [
  ["iade oranı", "return rate", "returns rate", "refund rate"],
  ["satış", "sales"],
  ["hata oranı", "error rate", "defect rate"],
  ["stok devir hızı", "inventory turnover", "stock turnover"],
  ["teslimat süresi", "delivery time", "lead time", "delivery lead time"],
  ["zamanında teslimat oranı", "on time delivery rate", "on-time delivery rate"],
  ["müşteri memnuniyeti", "customer satisfaction"],
  ["müşteri kayıp oranı", "churn rate", "customer churn rate"],
  ["şikayet oranı", "complaint rate"],
  ["gelir", "revenue"],
  ["maliyet", "cost"],
  ["brüt kâr marjı", "gross margin", "gross profit margin"],
  ["kâr marjı", "profit margin"],
  ["doluluk oranı", "occupancy rate"],
  ["stok seviyesi", "inventory level", "stock level"],
];

/**
 * KPI etiketi. `aliases`, aynı KPI'nın doğrulanmış başka adlarıdır (ör. güncel sektör
 * paketinden İngilizce ad); kanonik `name` anahtarına bağlanır, ayrı KPI sayılmaz.
 */
export type KpiLabel = string | { name: string; unit?: string | null; aliases?: readonly string[] };

const GENERIC_LABELS = new Set(["kpi", "not", "note", "kaynak", "source", "toplam", "total", "hesaplanan"]);

/** Sekmeli/;-ayrımlı satırların ilk hücresi ve "Ad: sayı" satırları KPI adı sayılır. */
export function labelsFromText(text: string): string[] {
  const labels: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[;\t|]/).map((cell) => cell.trim());
    if (cells.length >= 3 && /\p{L}/u.test(cells[0]) && !/^\d/.test(cells[0])) {
      if (cells.slice(1).some((cell) => /^[-+]?\d+(?:[.,]\d+)*$/.test(cell))) labels.push(cells[0]);
      continue;
    }
    const colon = line.match(/^\s*([^:\d\n]{3,40}):\s*[-+%]?\d/u);
    if (colon) labels.push(colon[1].trim());
  }
  return labels;
}

/** Kanıt kaynak referanslarından KPI adı: kpi:Satış@…, hesap:Satış ← …, kpi-tanım:Satış. */
export function labelsFromSourceRefs(refs: readonly string[]): string[] {
  const labels: string[] = [];
  for (const ref of refs) {
    for (const match of ref.matchAll(/(?:^|[\s·+←])(?:kpi|hesap|kpi-tanım|kpi-kapsam):([^@←·+\n]+?)(?=@|\s←|\s·|\s\+|$)/gu)) {
      labels.push(match[1].trim());
    }
  }
  return labels;
}

function buildPatterns(labels: readonly string[], aliasLabels: readonly { name: string; aliases: readonly string[] }[] = []): LabelPattern[] {
  const byPhrase = new Map<string, LabelPattern>();
  // Doğrudan KPI adları yetkilidir; küratörlü eş anlamlılar onları asla ezmez.
  const canonical = new Set<string>();
  for (const label of labels) {
    const pattern = toPattern(label);
    if (!pattern || GENERIC_LABELS.has(pattern.key)) continue;
    canonical.add(pattern.key);
    byPhrase.set(pattern.key, pattern);
  }
  for (const key of canonical) {
    // Eş anlamlılar aynı KPI anahtarına bağlanır (ör. "return rate" → "iade oranı").
    const group = KPI_ALIASES.find((names) => names.some((name) => toPattern(name)?.key === key));
    for (const alias of group ?? []) {
      const aliasPattern = toPattern(alias);
      if (aliasPattern && !byPhrase.has(aliasPattern.key)) byPhrase.set(aliasPattern.key, { key, words: aliasPattern.words });
    }
  }
  // Tanımdan gelen doğrulanmış takma adlar (ör. güncel paket İngilizce adı) kanonik ada
  // bağlanır. Kurallar (çapraz KPI sayı eşleşmesi koruması):
  // - doğrudan KPI adıyla çakışırsa takma ad yok sayılır, ad sahibinde kalır;
  // - başka KPI'ya ait küratörlü eş anlamlıyla ya da başka KPI'nın takma adıyla
  //   çakışırsa ifade bu bağlamda belirsizdir: hiçbir KPI'ya bağlanmaz;
  // - aynı KPI'ya aitse korunur.
  const aliasOwners = new Map<string, { keys: Set<string>; words: string[] }>();
  for (const { name, aliases } of aliasLabels) {
    const owner = toPattern(name);
    if (!owner || GENERIC_LABELS.has(owner.key)) continue;
    for (const alias of aliases) {
      const aliasPattern = toPattern(alias);
      if (!aliasPattern || GENERIC_LABELS.has(aliasPattern.key) || aliasPattern.key === owner.key) continue;
      const entry = aliasOwners.get(aliasPattern.key) ?? { keys: new Set<string>(), words: aliasPattern.words };
      entry.keys.add(owner.key);
      aliasOwners.set(aliasPattern.key, entry);
    }
  }
  for (const [phrase, { keys, words }] of aliasOwners) {
    if (canonical.has(phrase)) continue;
    const existing = byPhrase.get(phrase);
    if (keys.size !== 1) {
      byPhrase.delete(phrase);
      continue;
    }
    const [key] = keys;
    if (existing && existing.key !== key) byPhrase.delete(phrase);
    else byPhrase.set(phrase, { key, words });
  }
  // Uzun adlar önce: "iade oranı" "oranı"ndan önce eşleşsin.
  return [...byPhrase.values()].sort((a, b) => b.words.length - a.words.length);
}

function unitFromText(unit: string | null | undefined): NumberUnit | null {
  if (!unit?.trim()) return null;
  for (const [pattern, parsed] of UNIT_AFTER) if (pattern.test(` ${unit.trim()}`)) return parsed;
  return null;
}

interface LabelHit {
  key: string;
  start: number;
  end: number;
}

function labelHits(text: string, patterns: readonly LabelPattern[]): LabelHit[] {
  const words = [...text.matchAll(/\p{L}+/gu)].map((m) => ({ w: lower(m[0]), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const hits: LabelHit[] = [];
  for (let i = 0; i < words.length; i++) {
    for (const pattern of patterns) {
      if (i + pattern.words.length > words.length) continue;
      if (pattern.words.every((lw, k) => wordMatches(lw, words[i + k].w))) {
        hits.push({ key: pattern.key, start: words[i].start, end: words[i + pattern.words.length - 1].end });
        break;
      }
    }
  }
  return hits;
}

// ── 3. Sayı geçişlerinin çıkarılması ─────────────────────────────────────

const MONTHS =
  "ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık|january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";

function mask(text: string): string {
  const blank = (m: string) => " ".repeat(m.length);
  return text
    .replace(/\b\d{4}-\d{2}(?:-\d{2})?(?:T[\d:.]+Z?)?/g, blank) // ISO tarih
    .replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, blank) // 30.11.2026
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, blank) // saat
    .replace(/(?<![\p{L}\d])[A-ZÇĞİÖŞÜ]{1,4}-?\d+(?![\d.,]\d)/gu, blank) // E1, TK-2043, Q4
    .replace(/[\p{L}_]+\d[\p{L}\d_-]*/gu, blank) // abc123, hash parçaları
    .replace(/\d+[\p{L}_][\p{L}\d_]*\d[\p{L}\d_]*/gu, blank) // 9f3a2…
    .replace(/(?:kpi|hesap|kpi-tanım|kpi-kapsam|connector|belge|doc):\S*/gu, blank) // kaynak referansı
    .replace(/^(\s*)(\d{1,2}[.)])(?=\s)/gm, (_m, lead: string, num: string) => lead + blank(num)); // liste no
}

const UNIT_AFTER: [RegExp, NumberUnit][] = [
  [/^\s?%/u, "%"],
  [/^\s*(?:percent|per cent)(?!\p{L})/iu, "%"],
  [/^\s*kat(?:ı|ın|ına|ında|ından|a|tır|ıdır)?(?!\p{L})/iu, "x"],
  [/^\s?[x×](?!\p{L})/iu, "x"],
  [/^\s*(?:times|fold)(?!\p{L})/iu, "x"],
  [/^\s*(?:tl|₺|try|lira)(?!\p{L})/iu, "TRY"],
  [/^\s*(?:eur|euro|€)(?!\p{L})/iu, "EUR"],
  [/^\s*(?:usd|\$|dolar|dollars?)(?!\p{L})/iu, "USD"],
  [/^\s*(?:gün|days?)/iu, "day"],
  [/^\s*(?:saat|hours?)(?!\p{L})/iu, "hour"],
  [/^\s*(?:puan|points?|pp(?!\p{L})|bps(?!\p{L}))/iu, "point"],
];

const DERIVED_NEXT = new RegExp(
  "^[\\s,]*(?:daha\\s+)?(?:" +
    [
      "artış\\p{L}*", "arttı\\p{L}*", "artmış\\p{L}*", "artarak", "artan", "azal\\p{L}*", "düş(?:tü|müş|erek|en|üş)\\p{L}*", "yüksel\\p{L}*",
      "geril\\p{L}*", "iyileş\\p{L}*", "kötüleş\\p{L}*", "üzerinde", "üstünde", "altında", "fazla", "eksik", "az(?!\\p{L})",
      "fark\\p{L}*", "sapma\\p{L}*", "büyüme\\p{L}*", "küçülme\\p{L}*", "değişim\\p{L}*",
      "higher", "lower", "more", "less", "above", "below", "increase\\p{L}*", "decrease\\p{L}*", "rise", "rose", "drop\\p{L}*",
      "decline\\p{L}*", "growth", "gain", "gap", "difference", "change", "over(?!\\p{L})", "under(?!\\p{L})", "up(?!\\p{L})",
      "down(?!\\p{L})", "better", "worse",
    ].join("|") +
    ")",
  "iu"
);
const DERIVED_PREV =
  /(?:^|\s)(?:fark\p{L}*|difference|gap|kalan|remaining|değişim\p{L}*|change|sapma\p{L}*|by|up|down|artış\p{L}*|azalış\p{L}*|düşüş\p{L}*)(?=\s|$)/iu;
/** Dönüşüm eki kesin değeri bildirir ("%4,8'e yükseldi", "5,0'ın altında"); "-lik" sıfat eki bildirmez. */
const LEVEL_SUFFIX = /^['’](?!l[ıiuü]k)\p{L}+/u;
const ANY_SUFFIX = /^['’]\p{L}+/u;
const COPULA_GAP = new RegExp(
  `^(?:\\s|:|['’]\\p{L}+|(?:${MONTHS})\\p{L}*|değeri|değer|seviyesi|olarak|son|güncel|is|was|at|now|currently|stands)*$`,
  "iu"
);

interface ExtractOptions {
  locale?: NumberLocale;
  patterns: readonly LabelPattern[];
  /** Kaynak modu: KPI bağı satır/cümle sonunda sıfırlanır; tablo satırı birimi hücrelere geçer. */
  source?: boolean;
  /** Metinde KPI adı geçmiyorsa kullanılacak KPI (ör. ifadenin atıf yaptığı tek KPI). */
  defaultMetric?: string | null;
}

function rowUnit(line: string): NumberUnit | null {
  const cells = line.split(/[;\t|]/);
  if (cells.length < 3) return null;
  const paren = cells[0].match(/\(([^),]+)/);
  if (!paren) return null;
  for (const [pattern, unit] of UNIT_AFTER) if (pattern.test(` ${paren[1].trim()}`)) return unit;
  return null;
}

export function extractOccurrences(text: string, options: ExtractOptions): NumberOccurrence[] {
  const masked = mask(text);
  const hits = labelHits(text, options.patterns);
  const out: NumberOccurrence[] = [];
  for (const match of masked.matchAll(/(?<![\p{L}\d.,])\d+(?:[.,]\d+)*/gu)) {
    const raw = match[0];
    const index = match.index ?? 0;
    const end = index + raw.length;
    const nextChar = masked[end] ?? "";
    if (/\p{L}/u.test(nextChar) && !/[x×]/iu.test(nextChar)) continue;
    const value = parseLocaleNumber(raw, options.locale);

    // Birim ve işaret (önce)
    let before = masked.slice(Math.max(0, index - 40), index);
    let unit: NumberUnit | null = null;
    const preUnit = before.match(/(%|₺|\$|€|yüzde\s+|percent\s+)$/iu);
    if (preUnit) {
      const p = preUnit[1].trim().toLowerCase();
      unit = p === "₺" ? "TRY" : p === "$" ? "USD" : p === "€" ? "EUR" : "%";
      before = before.slice(0, -preUnit[0].length);
    }
    const signed = /(?:^|[\s(\[:;,])[+−–]$/u.test(before) || /(?:^|[\s(\[:;])-$/u.test(before);
    if (signed) before = before.slice(0, -1);
    const scale = /\/\s*$/.test(before) && (value === 100 || value === 10 || value === 5);

    // Birim (sonra) ve ek
    let rest = masked.slice(end);
    for (const [pattern, u] of UNIT_AFTER) {
      const m = rest.match(pattern);
      if (m) {
        unit = unit ?? u;
        if (u === "x") unit = "x";
        rest = rest.slice(m[0].length);
        break;
      }
    }
    // birimden sonraki sözcük kalıntısı ("günlük")
    rest = rest.replace(/^\p{L}+/u, "");
    const level = LEVEL_SUFFIX.test(rest);
    rest = rest.replace(ANY_SUFFIX, "");

    // Cümle içi yan tümce (önceki ; : ( , sınırına kadar) son 4 sözcük
    const clause = before.split(/[;:()\[\],.!?\n]/u).pop() ?? "";
    const prevWords = clause.trim().split(/\s+/).slice(-4).join(" ");
    const derived =
      unit === "x" ||
      signed ||
      (!level && DERIVED_NEXT.test(rest)) ||
      (unit === "%" && /^\s*of(?!\p{L})/iu.test(rest)) ||
      DERIVED_PREV.test(` ${prevWords}`) ||
      (unit === "%" && /(?:^|\s)hedef(?:in|e göre)(?=\s|$)/iu.test(` ${prevWords}`));

    // KPI bağı: kaynakta satır/cümle içinde, model metninde metin boyunca son geçen ad.
    const scopeStart = options.source ? Math.max(text.lastIndexOf("\n", index), lastSentenceEnd(text, index)) : -1;
    const hit = [...hits].reverse().find((h) => h.end <= index && h.start > scopeStart);
    const metric = hit?.key ?? options.defaultMetric ?? null;
    if (options.source && unit === null) {
      const lineStart = text.lastIndexOf("\n", index) + 1;
      const lineEnd = text.indexOf("\n", index);
      unit = rowUnit(text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd));
    }

    const anchors = [
      ...(clause.match(/\p{L}+/gu) ?? []).slice(-4),
      ...((rest.split(/[;:()\[\],.!?\n]/u)[0] ?? "").match(/\p{L}+/gu) ?? []).slice(0, 3),
    ]
      .map(lower)
      .filter((word) => word.length >= 3 && !ANCHOR_STOPWORDS.has(word) && !MONTH_SET.has(word));

    const operand =
      /(?:[−–\/×*→]|\s[-+])\s*(?:\p{L}+\s+)?$/u.test(before) || /^\s*(?:[−–\/×*→]|[-+]\s)/u.test(masked.slice(end));

    const isInteger = /^\d+$/.test(raw);
    const year = isInteger && unit === null && !derived && value !== null && value >= 1900 && value <= 2100;
    const monthAdjacent =
      new RegExp(`(?:${MONTHS})\\p{L}*\\s*$`, "iu").test(before) || new RegExp(`^\\s*(?:${MONTHS})`, "iu").test(masked.slice(end));
    const dayOfMonth = isInteger && value !== null && value >= 1 && value <= 31 && monthAdjacent && unit === null;
    const rightAfterLabel = !!hit && COPULA_GAP.test(text.slice(hit.end, index));
    const count = isInteger && value !== null && value <= 10 && unit === null && !derived && !rightAfterLabel;
    out.push({
      raw,
      index,
      end,
      value,
      unit,
      derived,
      metric,
      exempt: count || dayOfMonth || scale,
      year,
      anchors,
      operand,
    });
  }
  return out;
}

const MONTH_SET = new Set(MONTHS.split("|"));
const ANCHOR_STOPWORDS = new Set([
  "ile", "için", "olarak", "oldu", "olan", "idi", "ise", "gibi", "daha", "çok", "yaklaşık", "kadar", "göre", "değer",
  "değeri", "son", "toplam", "bir", "bu", "the", "and", "with", "for", "was", "are", "about", "approximately",
  "value", "latest", "from", "than", "this", "that", "yüzde", "percent", "kaynak", "source", "veri", "data",
]);

function anchorsMatch(a: readonly string[], b: readonly string[]): boolean {
  return a.some((x) => b.some((y) => x === y || (x.length >= 5 && y.length >= 5 && x.slice(0, 5) === y.slice(0, 5))));
}

function lastSentenceEnd(text: string, index: number): number {
  let last = -1;
  for (const m of text.slice(0, index).matchAll(/[.!?](?=\s)/g)) last = m.index ?? last;
  return last;
}

// ── 4. Kaynak bağlamı ve iddia denetimi ──────────────────────────────────

export interface NumberSource {
  text: string;
  /** Sunucunun deterministik hesabı (ör. derived_calculation kanıtı). */
  serverDerived?: boolean;
  locale?: NumberLocale;
}

export interface NumberContext {
  patterns: LabelPattern[];
  facts: NumberOccurrence[];
  years: Set<number>;
}

export function buildNumberContext(params: {
  sources: readonly NumberSource[];
  labels?: readonly KpiLabel[];
  locale?: NumberLocale;
}): NumberContext {
  const labels = params.labels ?? [];
  const names = labels.map((label) => (typeof label === "string" ? label : label.name));
  const aliasLabels = labels.flatMap((label) =>
    typeof label !== "string" && label.aliases?.length ? [{ name: label.name, aliases: label.aliases }] : []
  );
  const patterns = buildPatterns([...names, ...params.sources.flatMap((s) => labelsFromText(s.text))], aliasLabels);
  const facts: NumberOccurrence[] = [];
  const years = new Set<number>();
  for (const source of params.sources) {
    for (const m of source.text.matchAll(/(?<!\d)(19\d{2}|20\d{2}|2100)(?!\d)/g)) years.add(Number(m[1]));
    for (const occurrence of extractOccurrences(source.text, { locale: source.locale ?? params.locale, patterns, source: true })) {
      facts.push({ ...occurrence, serverDerived: !!source.serverDerived });
    }
  }
  // KPI birimi birimsiz kaynak değerine uygulanır: önce KPI tanımındaki birim
  // (yetkili), tanımda yoksa kaynakta birimiyle yazılmış ham değerlerden tek bir
  // birim çıkıyorsa o. Birden çok aday birim varsa uygulanmaz (eşleşme olmaz).
  const definitionUnits = new Map<string, Set<NumberUnit>>();
  const observedUnits = new Map<string, Set<NumberUnit>>();
  const addUnit = (map: Map<string, Set<NumberUnit>>, metric: string | null | undefined, unit: NumberUnit | null) => {
    if (!metric || !unit) return;
    map.set(metric, (map.get(metric) ?? new Set<NumberUnit>()).add(unit));
  };
  for (const label of labels) {
    if (typeof label !== "string") addUnit(definitionUnits, toPattern(label.name)?.key, unitFromText(label.unit));
  }
  for (const fact of facts) if (!fact.derived && !fact.serverDerived) addUnit(observedUnits, fact.metric, fact.unit);
  const unitFor = (map: Map<string, Set<NumberUnit>>, metric: string) =>
    new Set([...map].filter(([key]) => sameMetric(key, metric)).flatMap(([, units]) => [...units]));
  for (const fact of facts) {
    if (fact.unit || !fact.metric) continue;
    const defined = unitFor(definitionUnits, fact.metric);
    const known = defined.size > 0 ? defined : unitFor(observedUnits, fact.metric);
    if (known.size === 1) fact.unit = [...known][0];
  }
  return { patterns, facts, years };
}

/**
 * Atıf yapılan kaynak etiketlerinin tek bir KPI'ya çözülmesi (ör. ifade yalnızca
 * "kpi:Satış@…" ve "hesap:Satış ← …" kanıtlarına atıf yapıyorsa "satış").
 * Birden çok KPI ya da hiç KPI yoksa null: sayı KPI'ya bağlanamaz.
 */
export function citedMetric(labels: readonly string[], context: NumberContext): string | null {
  const keys = new Set(labels.flatMap((label) => labelHits(label, context.patterns).slice(0, 1).map((hit) => hit.key)));
  if (keys.size !== 1) return null;
  return [...keys][0];
}

/**
 * Birimler aynı olmalı (yazım eşdeğerleri ayrıştırmada aynı birime çevrilir).
 * Tek tanımlı istisna: açık bir işlem ifadesinin birimsiz işleneni ("(4,2 − 2,5)",
 * "(80.000 / 100.000)") birimli kaynak değerine eşlenebilir; KPI ve değer yine
 * aynı olmak zorundadır. Kat birimi yalnızca kat birimiyle eşleşir.
 */
function unitsCompatible(claim: NumberOccurrence, fact: NumberOccurrence): boolean {
  if (claim.unit === fact.unit) return true;
  return claim.unit === null && !!claim.operand && fact.unit !== null && fact.unit !== "x";
}

/**
 * Aynı KPI ailesi: adlardan birinin sözcükleri diğerinin başıysa ("satış" ve
 * "satış hedefi"). "iade oranı" ile "hata oranı" farklıdır.
 */
function sameMetric(a: string | null, b: string | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.startsWith(`${short} `);
}

function sameValue(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
}

/**
 * İddia ile kaynak değeri aynı şeyi mi anlatıyor: ikisi de KPI'ya bağlıysa aynı
 * KPI ailesi; kaynak KPI'sızsa aynı yakın bağlam sözcüğü. İddia KPI'sızken
 * KPI'ya bağlı kaynak değeri kabul edilmez (başka KPI'nın sayısı olabilir).
 */
function related(claim: NumberOccurrence, fact: NumberOccurrence): boolean {
  if (claim.metric && fact.metric) return sameMetric(claim.metric, fact.metric);
  if (fact.metric) return false;
  return anchorsMatch(claim.anchors, fact.anchors);
}

export function isClaimSupported(claim: NumberOccurrence, context: NumberContext): boolean {
  if (claim.exempt) return true;
  if (claim.value === null) return false;
  if (claim.year) return context.years.has(claim.value);
  const candidates = context.facts.filter(
    (fact) =>
      fact.value !== null &&
      sameValue(fact.value, claim.value as number) &&
      unitsCompatible(claim, fact) &&
      related(claim, fact)
  );
  if (claim.derived) return candidates.some((fact) => fact.serverDerived || fact.derived);
  return candidates.length > 0;
}

/** Cümlede açık varsayım etiketi var mı ("Sorunuzdaki varsayım: …", "assumed"). */
const ASSUMPTION_MARKER =
  /varsayım|varsayalım|varsayarsak|sorunuzda|sorudaki|belirttiğiniz|verdiğiniz|assum|hypothe|your question|you mentioned|you stated|as stated in the question/iu;

function sentenceAt(text: string, index: number): string {
  const start = Math.max(lastSentenceEnd(text, index) + 1, 0);
  const tail = text.slice(index).search(/[.!?](?=\s|$)/);
  return text.slice(start, tail === -1 ? text.length : index + tail + 1);
}

/** Kullanıcının verdiği sayılar (soru): yalnızca açık varsayım cümlesinde, aynı değer ve birimle. */
function isLabeledAssumption(text: string, claim: NumberOccurrence, assumptions: NumberContext | undefined): boolean {
  if (!assumptions || claim.value === null) return false;
  if (!ASSUMPTION_MARKER.test(sentenceAt(text, claim.index))) return false;
  return assumptions.facts.some((fact) => fact.value !== null && sameValue(fact.value, claim.value as number) && fact.unit === claim.unit);
}

/**
 * Metindeki desteksiz sayı iddiaları (KPI bağı metin boyunca korunur).
 * `assumptions`: kullanıcının verdiği değerler (ör. soru); kurum verisi değildir.
 */
export function unsupportedClaims(
  text: string,
  context: NumberContext,
  locale?: NumberLocale,
  assumptions?: NumberContext,
  defaultMetric?: string | null
): NumberOccurrence[] {
  return extractOccurrences(text, { locale, patterns: context.patterns, defaultMetric }).filter(
    (claim) => !isClaimSupported(claim, context) && !isLabeledAssumption(text, claim, assumptions)
  );
}

/** Desteksiz sayı içeren cümleleri çıkarır; KPI bağı tüm metin üzerinden kurulur. */
export function dropUnsupportedSentences(
  text: string,
  context: NumberContext,
  locale?: NumberLocale,
  assumptions?: NumberContext,
  defaultMetric?: string | null
): { text: string; removed: number } {
  const bad = unsupportedClaims(text, context, locale, assumptions, defaultMetric);
  const sentences: { text: string; start: number; end: number }[] = [];
  let start = 0;
  for (const m of text.matchAll(/(?<=[.!?])\s+/gu)) {
    sentences.push({ text: text.slice(start, m.index), start, end: m.index ?? start });
    start = (m.index ?? 0) + m[0].length;
  }
  sentences.push({ text: text.slice(start), start, end: text.length });
  const nonEmpty = sentences.filter((s) => s.text.trim());
  const kept = nonEmpty.filter((s) => !bad.some((claim) => claim.index >= s.start && claim.index < s.end));
  return { text: kept.map((s) => s.text.trim()).join(" ").trim(), removed: nonEmpty.length - kept.length };
}

/** "620 bin" = 620.000, "4,2 milyon" = 4.200.000: aynı değerin iki yazımı eşleşsin. */
function scaleAfter(text: string, end: number): number {
  const word = text.slice(end, end + 12).toLocaleLowerCase("tr-TR").match(/^\s*(bin|milyon|milyar|thousand|million|billion)/u)?.[1];
  if (word === "bin" || word === "thousand") return 1e3;
  if (word === "milyon" || word === "million") return 1e6;
  return word ? 1e9 : 1;
}

function plainValues(text: string, locale: NumberLocale): { shown: string; value: number; scaled: number; skip: boolean }[] {
  return extractOccurrences(text, { locale, patterns: [] }).flatMap((o) => {
    if (o.value === null) return [];
    const scale = scaleAfter(text, o.end);
    const word = scale === 1 ? "" : ` ${text.slice(o.end).match(/\p{L}+/u)?.[0] ?? ""}`;
    const unit = o.unit === "%" ? "%" : "";
    // Küçük adetler ("2 seçenek") ve ayın günleri iddia sayılmaz; ölçekli ya da birimli olanlar sayılır.
    return [{ shown: `${unit}${o.raw}${word}`, value: o.value, scaled: o.value * scale, skip: o.exempt && scale === 1 }];
  });
}

/**
 * "112'yi arayın": acil numara bir ölçüm değildir, "kaynakta olmayan sayı" diye
 * işaretlenmez. Yalnızca arama/haber verme bağlamında; "112 adet" sayı kalır.
 */
export function withoutEmergencyNumber(text: string): string {
  return text.replace(
    /(?<![\d.,])112(?=['’]\p{L}+\s[^.!?\n]{0,60}?(?:ara(?!\p{L})|ara[ynm]|haber|çağır|bildir)|\s+(?:acil|numaral|ara[yn]|arama))/giu,
    "acil numara"
  );
}

/**
 * Kullanıcıya "bunları kontrol edin" diye gösterilecek sayılar: çıktıda olup
 * kaynakların HİÇBİR yerinde geçmeyen değerler. `unsupportedClaims`ten bilerek
 * daha gevşektir (KPI bağı ve birim aranmaz): burada söylenen tek şey "bu sayı
 * verdiğiniz metinde yok"tur ve her zaman doğru olmalıdır.
 */
export function numbersMissingFromSource(
  texts: readonly (string | null | undefined)[],
  sources: readonly string[],
  options: { locale?: NumberLocale; sourceLocale?: NumberLocale; limit?: number } = {}
): string[] {
  const known = new Set<number>();
  for (const source of sources) {
    for (const item of plainValues(source, options.sourceLocale ?? "tr")) known.add(item.value).add(item.scaled);
  }
  const missing = new Map<number, string>();
  for (const text of texts) {
    if (!text) continue;
    for (const item of plainValues(withoutEmergencyNumber(text), options.locale ?? "tr")) {
      if (!item.skip && !known.has(item.scaled) && !missing.has(item.scaled)) missing.set(item.scaled, item.shown);
    }
  }
  return [...missing.values()].slice(0, options.limit ?? 8);
}
