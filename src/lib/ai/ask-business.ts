import { getDb } from "@/lib/db/client";
import { loadBusinessPulse, type LoadedPulse } from "@/lib/db/repos/business-pulse";
import { SALE_LINES, SALE_SUMS, VALID_LINE, type SumRow } from "@/lib/db/repos/sales-facts";
import { addDays, businessDay, changePct, dayDiff, findingSentence, money, type Finding } from "@/lib/intelligence/business-pulse";
import type { Locale } from "@/lib/i18n";

/**
 * İşletme sahibinin günlük soruları ("en çok satan 5 ürün", "Kasım cirom", "ne
 * bitiyor") — doğrudan ERP satış/stok kayıtlarından, dil modeli olmadan yanıtlanır.
 * Sayılar SQL toplamıdır; model yalnızca bu yol soruyu tanımazsa devreye girer.
 */

export type BusinessTopic = "totals" | "top" | "bottom" | "losing" | "stock_low" | "dead_stock" | "product_stock";
export interface BusinessQuestion {
  topic: BusinessTopic;
  /** Soruda açıkça dönem geçmiyorsa null (son 30 gün kullanılır). */
  period: { from: string; to: string; compareFrom: string; compareTo: string } | null;
  by: "revenue" | "units" | "profit";
  limit: number;
  /** Dönem/konu dışı kalan sözcükler: ürün ya da kategori adı olabilir. */
  terms: string[];
}

const FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
export function fold(text: string): string {
  return text.toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/['’]\p{L}*/gu, "").replace(/[^a-z0-9%]+/g, " ").trim();
}

const MONTHS = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];
const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** Bu yol yanıtlamaz: gelecek, hedef, neden ve başka ekranların konuları mevcut akışa bırakılır. */
const NOT_HERE = /\b(tahmin|gelecek|onumuzdeki|olacak|hedef|kpi|neden|niye|nicin|risk|sinyal|prosedur|politika|belge|dokuman|sozlesme|karar|aksiyon|gorev|magaza|sube|musteri|cari|alacak|sektor|rakip|iade|forecast|target|why|policy|document|decision|customer|store|sector)/;
const PROFIT = /\b(kar|kari|karim|karimiz|karli|karlilik|kazandiran|kazandim|kazandik|kazanc|marj|marji|marjim|profit|margin)\b/;
const NOISE = new Set(
  ("en cok az satan satilan satis satislar satisi satislari satislarim satislarimiz satti sattik sattim satmis satiyor satiyoruz ciro cirom ciromuz cirosu hasilat hasilatim ne nedir kadar kac hangi hangisi hangileri neler urun urunler urunu urunum urunlerim urunlerin urunlerde ile ve mi mu var bu su o icin toplam gun gunluk gunde hafta haftalik ay ayi ayin ayda ayki aylik yil yili yilin yilda son gecen onceki dun bugun bizim benim olan oldu durum durumu goster listele soyle bana lutfen acaba peki adet tl lira stok stogu stoku stoklar stoklari stokta stogum stogumuz bitmek uzere biten bitiyor bitecek bitti tukenen tukeniyor tukenmek azalan kalan kaldi kalmis elde rafta nasil brut net gore karsilastir icinde arasinda itibariyle ilk tane para kaybediyorum kaybediyoruz kaybettiren kaybettigim zarar zararina ettiren ediyorum ediyoruz edenler maliyetin maliyetinin altinda satilmayan satmayan olu hareketsiz bekleyen siparis vermeliyim vermeliyiz etmeliyim yapmaliyim zam " +
    "what which is are was were my our the a an of in on for how much many did we i top best worst selling sold sell sales revenue turnover products product items item last this month week day days year yesterday today stock running low out losing money loss below cost dead unsold show me list by to and units left have do does").split(" ")
);

const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);

function parsePeriod(q: string, today: string): { period: BusinessQuestion["period"]; rest: string } {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const span = (from: string, to: string) => {
    const days = dayDiff(to, from) + 1;
    return { from, to, compareFrom: addDays(from, -days), compareTo: addDays(from, -1) };
  };
  /** Takvim ayı bir önceki ayla; yarım ay, önceki ayın aynı günleriyle kıyaslanır. */
  const month = (yy: number, mm: number) => {
    const to = monthEnd(yy, mm) > today ? today : monthEnd(yy, mm);
    const partial = to !== monthEnd(yy, mm);
    const prevEnd = monthEnd(yy, mm - 1);
    const sameDay = addDays(monthStart(yy, mm - 1), Number(to.slice(8)) - 1);
    return { from: monthStart(yy, mm), to, compareFrom: monthStart(yy, mm - 1), compareTo: partial && sameDay < prevEnd ? sameDay : prevEnd };
  };
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const rules: [RegExp, (x: RegExpExecArray) => BusinessQuestion["period"]][] = [
    [/\b(?:son|last) (\d{1,3}) (?:gun\w*|days?)\b/, (x) => span(addDays(today, -Math.min(366, Math.max(1, Number(x[1])))), addDays(today, -1))],
    [/\b(?:son|last) (\d{1,2}) (?:hafta\w*|weeks)\b/, (x) => span(addDays(today, -7 * Math.max(1, Number(x[1]))), addDays(today, -1))],
    [/\b(?:son|last) (\d{1,2}) (?:ay\w*|months)\b/, (x) => span(addDays(today, -30 * Math.min(12, Math.max(1, Number(x[1])))), addDays(today, -1))],
    [/\b(bugun\w*|today)\b/, () => span(today, today)],
    [/\b(dun|dunku|yesterday)\b/, () => span(addDays(today, -1), addDays(today, -1))],
    [/\b(gecen|onceki|last) (hafta\w*|week)\b/, () => span(addDays(monday, -7), addDays(monday, -1))],
    [/\b(bu|this) (hafta\w*|week)\b/, () => span(monday, today)],
    [/\b(gecen|onceki|last) (ay|ayki|ayin|month)\b/, () => month(y, m - 1)],
    [/\b(bu|this) (ay|ayki|ayin|month)\b/, () => month(y, m)],
    [/\b(gecen|onceki|last) (yil\w*|year)\b/, () => span(`${y - 1}-01-01`, `${y - 1}-12-31`)],
    [/\b(bu|this) (yil\w*|year)\b/, () => span(`${y}-01-01`, today)],
  ];
  for (const [re, make] of rules) {
    const hit = re.exec(q);
    if (hit) return { period: make(hit), rest: q.replace(hit[0], " ") };
  }
  const named = new RegExp(`\\b(${[...MONTHS, ...MONTHS_EN.filter((n) => n !== "may")].join("|")})(?:da|de|ta|te|in|un)?\\b(?: (20\\d{2}))?`).exec(q);
  if (named) {
    const index = Math.max(MONTHS.indexOf(named[1]), MONTHS_EN.indexOf(named[1]));
    const year = named[2] ? Number(named[2]) : index > m ? y - 1 : y;
    if (monthStart(year, index) <= today) return { period: month(year, index), rest: q.replace(named[0], " ") };
  }
  return { period: null, rest: q };
}

export function parseBusinessQuestion(question: string, today: string): BusinessQuestion | null {
  const q = fold(question);
  if (!q || NOT_HERE.test(q)) return null;
  const { period, rest } = parsePeriod(q, today);
  const profit = PROFIT.test(q);
  let topic: BusinessTopic | null = null;
  if (/\bzarar|para kayb|maliyetin\w* alt|losing|below cost|zam yap|fiyat\w* art\w*mal/.test(q)) topic = "losing";
  else if (/satilmayan|satmayan|olu stok|hareketsiz|rafta (bekle|kal)|elde kal|dead stock|unsold/.test(q)) topic = "dead_stock";
  else if (/(sto[gk]\w*|urun\w*).*\b(bit|tuken|azal)|\b(biten|bitiyor|tukenen|azalan)\b.*(sto[gk]|urun)|\b(ne|neler|hangi\w*) .*siparis|running (low|out)/.test(q)) topic = "stock_low";
  else if (/en az (sat|kazan|kar)|worst sell/.test(q)) topic = "bottom";
  else if (/en (cok|iyi|fazla) (sat|ciro|kazan|kar)|en karli|top (\d+ )?(sell|product)|best sell/.test(q)) topic = "top";
  else if (/\bsto[gk]\w*\b|\bin stock\b/.test(q)) topic = "product_stock";
  else if (/\bciro|hasilat|\bsatis|\bne kadar sat|\bkac\b.*\bsat|\brevenue|\bsales\b|\bturnover/.test(q) || profit) topic = "totals";
  if (!topic) return null;
  const count = /\b(\d{1,2})\b/.exec(rest);
  const by = profit ? "profit" : /\badet|\bunits/.test(q) ? "units" : topic === "top" && !/ciro|revenue/.test(q) ? "units" : "revenue";
  const terms = rest.split(" ").filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !NOISE.has(w) && !PROFIT.test(w));
  if (topic === "product_stock" && terms.length === 0) topic = "stock_low";
  return { topic, period, by, limit: Math.min(20, Math.max(1, count ? Number(count[1]) : 5)), terms };
}

/** Türkçe ekler: "çikolatanın" → "çikolata". Sözcüğün en az 4 harfi ada uymalıdır. */
function matchLength(haystack: string, term: string): number {
  const words = haystack.split(" ");
  for (let n = term.length; n >= Math.max(3, Math.min(4, term.length), term.length - 5); n--) {
    const stem = term.slice(0, n);
    if (words.some((w) => w.startsWith(stem))) return n;
  }
  return 0;
}

export interface BusinessAnswer {
  answer: string;
  statements: { label: "fact"; text: string; source: string; derived: true }[];
  sources: { kind: string; ref: string; title: string }[];
}

export async function answerBusinessQuestion(orgId: string, question: string, locale: Locale, now = new Date(), load: (org: string, now: Date) => Promise<LoadedPulse | null> = loadBusinessPulse): Promise<BusinessAnswer | null> {
  const parsed = parseBusinessQuestion(question, businessDay(now));
  if (!parsed) return null;
  const loaded = await load(orgId, now);
  const pulse = loaded?.pulse;
  if (!loaded || !pulse) return null;

  const en = locale === "en";
  const L = (tr: string, english: string) => (en ? english : tr);
  const n = (v: number, digits = 1) => v.toLocaleString(en ? "en-US" : "tr-TR", { maximumFractionDigits: digits });
  const m = (v: number) => money(v, locale);
  const d = (day: string) => (en ? day : day.split("-").reverse().join("."));
  const source = `${L("ERP kayıtları", "ERP records")} · ${loaded.source.salesName}`;
  const statements: BusinessAnswer["statements"] = [];
  const say = (text: string) => statements.push({ label: "fact", text, source, derived: true });
  const done = (answer: string): BusinessAnswer => ({ answer, statements, sources: [{ kind: "sales_records", ref: `sales:${loaded.source.salesConfigId}`, title: source }] });

  // Ürün/kategori süzgeci. Eşleşmeyen sözcük sessizce yok sayılmaz.
  let selected: Set<string> | null = null;
  let unmatched: string[] = [];
  if (parsed.terms.length > 0) {
    const hay = [...loaded.products.values()].map((p) => ({ id: p.productId, text: fold(`${p.name ?? ""} ${p.category ?? ""}`) }));
    const known = parsed.terms.filter((term) => hay.some((h) => matchLength(h.text, term) > 0));
    unmatched = parsed.terms.filter((term) => !known.includes(term));
    if (known.length > 0) {
      const hits = hay.filter((h) => known.every((term) => matchLength(h.text, term) > 0));
      if (hits.length > 0) selected = new Set(hits.map((h) => h.id));
      else unmatched = parsed.terms;
    }
  }
  const quoted = unmatched.map((u) => `“${u}”`).join(", ");
  if (parsed.topic === "product_stock" && !selected) return done(L(`${quoted} adına uyan bir ürün bulamadım.`, `I could not find a product matching ${quoted}.`));
  if (unmatched.length > 0) say(L(`${quoted} bir ürün ya da kategoriyle eşleşmedi; yanıta süzgeç olarak uygulanmadı.`, `${quoted} did not match a product or category, so it was not used as a filter.`));
  const within = (f: { productId: string }) => !selected || selected.has(f.productId);

  const listFindings = (items: Finding[], total: { count: number; impact: number }, some: (t: { count: number; impact: number }) => string, none: string) => {
    const shown = items.filter(within);
    if (shown.length === 0) return done(none);
    shown.slice(0, parsed.limit).forEach((f) => say(findingSentence(f, locale)));
    return done(some(selected ? { count: shown.length, impact: shown.reduce((s, f) => s + f.impact, 0) } : total));
  };

  if (parsed.topic === "product_stock" && selected) {
    const items = [...selected].map((id) => loaded.products.get(id)!).sort((a, b) => b.current.revenue - a.current.revenue);
    for (const p of items.slice(0, 10)) {
      const perDay = p.current.units / Math.min(30, pulse.historyDays);
      say(
        `${p.name ?? p.productId}: ${p.stock === null ? L("stok kaydı yok", "no stock record") : L(`${n(p.stock)} adet`, `${n(p.stock)} units`)}` +
          (p.stock !== null && p.stock > 0 && perDay > 0 ? L(`, yaklaşık ${n(p.stock / perDay, 0)} gün yeter`, `, about ${n(p.stock / perDay, 0)} days left`) : "")
      );
    }
    return done(L(`${items.length} ürün eşleşti.`, `${items.length} products matched.`) + (items.length > 10 ? L(" En çok ciro yapan 10 tanesi gösteriliyor.", " Showing the 10 with the most revenue.") : ""));
  }
  if (parsed.topic === "stock_low") {
    if (!loaded.source.inventoryConfigId) return done(L("Satışlarla eşleşen stok kaydı bulunamadı; stok yanıtı üretilmedi.", "No stock records match the sales source, so stock cannot be answered."));
    return listFindings(pulse.findings.stockout, pulse.totals.stockout,
      (t) => L(`${t.count} ürünün stoğu 7 günden az yeter; 14 günde ${m(t.impact)} kâr kaçabilir.`, `${t.count} products have under 7 days of stock; ${m(t.impact)} profit is at risk over 14 days.`),
      L("Satan ürünler arasında stoğu 7 günden az yeten yok.", "No selling product has under 7 days of stock."));
  }
  if (parsed.topic === "dead_stock") {
    if (pulse.historyDays < 90) return done(L(`Bunun için 90 günlük satış geçmişi gerekir; şu an ${pulse.historyDays} gün var.`, `This needs 90 days of sales history; there are ${pulse.historyDays}.`));
    return listFindings(pulse.findings.dead_stock, pulse.totals.dead_stock,
      (t) => L(`${t.count} ürün 90 gündür satılmadı; ${m(t.impact)} bağlı duruyor.`, `${t.count} products have not sold in 90 days; ${m(t.impact)} is tied up.`),
      L("Stokta olup 90 gündür satılmayan ürün yok.", "No stocked product has gone 90 days without a sale."));
  }
  if (parsed.topic === "losing") {
    const both = [...pulse.findings.below_cost, ...pulse.findings.margin_squeeze];
    const { below_cost: below, margin_squeeze: squeeze } = pulse.totals;
    return listFindings(both, { count: below.count + squeeze.count, impact: below.impact + squeeze.impact },
      (t) => selected
        ? L(`${t.count} üründe fiyat maliyetin gerisinde; aylık etkisi ${m(t.impact)}.`, `${t.count} products are priced behind cost; ${m(t.impact)} a month.`)
        : L(`${below.count} ürün maliyetinin altında satılıyor (30 günde ${m(below.impact)} kayıp); ${squeeze.count} üründe alış zammı fiyata yansımamış (ayda ${m(squeeze.impact)}).`,
            `${below.count} products sell below cost (${m(below.impact)} lost in 30 days); ${squeeze.count} have not passed on a cost increase (${m(squeeze.impact)} a month).`),
      L("Son 30 günde maliyetinin altında satılan ya da alış zammı fiyata yansımayan ürün yok.", "No product sold below cost or lagged a cost increase in the last 30 days."));
  }

  const range = parsed.period ?? { from: addDays(pulse.asOf, -29), to: pulse.asOf, compareFrom: addDays(pulse.asOf, -59), compareTo: addDays(pulse.asOf, -30) };
  const historyStart = addDays(pulse.asOf, -(pulse.historyDays - 1));
  const query = async (from: string, to: string) =>
    (await getDb().query<SumRow & { pid: string }>(
      `SELECT pid, ${SALE_SUMS} FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day BETWEEN $3 AND $4 GROUP BY pid`,
      [orgId, loaded.source.salesConfigId, from, to]
    )).rows.filter((r) => !selected || selected.has(r.pid));
  const rows = await query(range.from, range.to);
  const label = range.from === range.to ? d(range.from) : `${d(range.from)} – ${d(range.to)}`;
  if (rows.length === 0) return done(L(`${label} için satış kaydı yok. Kayıtlı satışlar ${d(historyStart)} – ${d(pulse.asOf)} arasında.`, `No sales on record for ${label}. Records cover ${d(historyStart)} – ${d(pulse.asOf)}.`));
  if (range.from < historyStart) say(L(`Kayıtlar ${d(historyStart)} tarihinde başlıyor; dönemin öncesi eksik.`, `Records start on ${d(historyStart)}; the earlier part of the period is missing.`));
  const sum = (list: SumRow[]) => list.reduce((s, r) => ({ revenue: s.revenue + r.revenue, units: s.units + r.units, costed: s.costed + r.costed_revenue, profit: s.profit + r.costed_revenue - r.cost }), { revenue: 0, units: 0, costed: 0, profit: 0 });
  const nameOf = (id: string) => loaded.products.get(id)?.name ?? id;

  if (parsed.topic === "top" || parsed.topic === "bottom") {
    const value = (r: SumRow) => (parsed.by === "profit" ? r.costed_revenue - r.cost : parsed.by === "units" ? r.units : r.revenue);
    const direction = parsed.topic === "top" ? -1 : 1;
    const ranked = rows.filter((r) => (parsed.by === "profit" ? r.costed_units > 0 : r.units > 0)).sort((a, b) => direction * (value(a) - value(b)) || a.pid.localeCompare(b.pid)).slice(0, parsed.limit);
    ranked.forEach((r, i) => say(`${i + 1}. ${nameOf(r.pid)}: ${n(r.units)} ${L("adet", "units")}, ${m(r.revenue)}${r.costed_units > 0 ? L(`, kâr ${m(r.costed_revenue - r.cost)}`, `, profit ${m(r.costed_revenue - r.cost)}`) : ""}`));
    const basis = parsed.by === "profit" ? L("brüt kâra", "gross profit") : parsed.by === "units" ? L("adede", "units") : L("ciroya", "revenue");
    return done(
      parsed.topic === "top"
        ? L(`${label} döneminde en çok satan ${ranked.length} ürün (${basis} göre, KDV hariç): birinci ${nameOf(ranked[0]?.pid ?? "")}.`, `Top ${ranked.length} products for ${label} by ${basis}, excluding VAT: first is ${nameOf(ranked[0]?.pid ?? "")}.`)
        : L(`${label} döneminde satılanlar içinde en az satan ${ranked.length} ürün (${basis} göre). Hiç satılmayanlar için “satılmayan ürünler” diye sorun.`, `The ${ranked.length} lowest sellers for ${label} by ${basis}. For items with no sales, ask for “unsold products”.`)
    );
  }

  const s = sum(rows);
  const margin = s.costed > 0 ? (s.profit / s.costed) * 100 : null;
  const what = selected ? (selected.size === 1 ? nameOf([...selected][0]) : L(`eşleşen ${selected.size} ürün`, `${selected.size} matching products`)) : null;
  say(L(`Ciro (KDV hariç): ${m(s.revenue)}`, `Revenue (excl. VAT): ${m(s.revenue)}`));
  say(L(`Satılan adet: ${n(s.units)}`, `Units sold: ${n(s.units)}`));
  if (margin !== null) say(L(`Brüt kâr: ${m(s.profit)}, marj %${n(margin)}`, `Gross profit: ${m(s.profit)}, margin ${n(margin)}%`));
  if (margin !== null && s.revenue > 0 && s.costed / s.revenue < 0.95) say(L(`Kâr, cironun maliyeti bilinen %${n((s.costed / s.revenue) * 100, 0)} kısmından hesaplandı.`, `Profit covers the ${n((s.costed / s.revenue) * 100, 0)}% of revenue with a known cost.`));
  if (range.compareFrom >= historyStart) {
    const before = sum(await query(range.compareFrom, range.compareTo));
    const change = parsed.by === "profit" ? changePct(s.profit, before.profit) : changePct(s.revenue, before.revenue);
    if (change !== null) say(L(`Önceki döneme göre (${d(range.compareFrom)} – ${d(range.compareTo)}): %${n(Math.abs(change))} ${change >= 0 ? "artış" : "düşüş"}`, `Versus ${d(range.compareFrom)} – ${d(range.compareTo)}: ${change >= 0 ? "+" : ""}${n(change)}%`));
  }
  if (range.to > pulse.asOf && pulse.dataAgeDays > 1) say(L(`Son satış kaydı ${d(pulse.asOf)}; sonrası henüz gelmedi.`, `The latest sales record is ${d(pulse.asOf)}; nothing newer has arrived.`));
  const head = what ? `${what}, ${label}` : label;
  return done(
    parsed.by === "profit" && margin !== null
      ? L(`${head}: brüt kâr ${m(s.profit)}, marj %${n(margin)}.`, `${head}: gross profit ${m(s.profit)}, margin ${n(margin)}%.`)
      : L(`${head}: ciro ${m(s.revenue)} (KDV hariç).`, `${head}: revenue ${m(s.revenue)} (excl. VAT).`)
  );
}
