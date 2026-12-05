import { INDUSTRY_PACKS } from "@/lib/industry/packs";

/**
 * Ask ABYS için Türkçe–İngilizce KPI etiketi eşleştirme (deterministik, saf).
 *
 * Kurumun kayıtlı KPI etiketleri (çoğunlukla Türkçe: "Brüt Marj") ile
 * sorudaki ifadeler (TR veya EN: "gross margin") üç katmanda eşleşir:
 * 1. Etiket soruda birebir geçer (aksan/büyük-küçük harf katlanmış).
 * 2. Sektör paketindeki resmî TR↔EN KPI adı çifti (name / nameEn).
 * 3. Kavram sözlüğü: etiketin anlamlı kavramlarının TAMAMI soruda geçmelidir
 *    ("Brüt Marj" = BRÜT + MARJ; "gross margin" = GROSS + MARGIN). "Oran/rate"
 *    gibi genel kelimeler zorunlu değildir. Tek kavram ("margin") iki kavramlı
 *    etiketi ("Brüt Marj") eşlemez; "net margin" "Brüt Marj" ile eşleşmez.
 * Eşleşme yoksa hiçbir şey döndürülmez: tahmini/uydurma eşleşme yapılmaz.
 */

export type KpiMatchVia = "label" | "pack_alias" | "lexicon";

export interface KpiLabelMatch {
  label: string;
  via: KpiMatchVia;
  /** pack_alias / lexicon eşleşmesinde soruda eşleşen ifade (kullanıcıya şeffaflık için). */
  matchedPhrase?: string;
}

/** Türkçe karakterleri katlar, küçük harfe çevirir, noktalama yerine boşluk koyar. */
export function foldText(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[âà]/g, "a")
    .replace(/[îì]/g, "i")
    .replace(/[ûù]/g, "u")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  return foldText(text).split(" ").filter(Boolean);
}

/**
 * Kavram sözlüğü: her kavram için TR ve EN yazımlar (katlanmış). Çok kelimeli
 * yazımlar ("raw material") önce denenir. 4+ harfli tek kelime yazımlar ek alır
 * (TR çekim eki / EN çoğul: "marjimiz", "margins"); daha kısa olanlar birebir.
 */
const LEXICON: Record<string, string[]> = {
  GROSS: ["brut", "gross"],
  NET: ["net"],
  MARGIN: ["marj", "margin"],
  PROFIT: ["kar", "karlilik", "profit", "profitability"],
  REVENUE: ["gelir", "ciro", "hasilat", "revenue", "turnover"],
  SALES: ["satis", "sales"],
  COST: ["maliyet", "gider", "cost", "costs", "expense"],
  UNIT: ["birim", "unit", "per unit"],
  RAW_MATERIAL: ["hammadde", "ham madde", "raw material", "raw materials"],
  WASTE: ["fire", "waste", "scrap", "hurda", "spoilage"],
  DEFECT: ["hata", "kusur", "hatali", "defect", "defective"],
  QUALITY: ["kalite", "quality"],
  YIELD: ["verim", "yield", "efficiency"],
  PRODUCTION: ["uretim", "production", "manufacturing"],
  OUTPUT: ["cikti", "output"],
  ENERGY: ["enerji", "energy"],
  INTENSITY: ["yogunluk", "intensity"],
  ORDER: ["siparis", "order", "orders"],
  FILL: ["karsilama", "fill"],
  DELIVERY: ["teslimat", "teslim", "delivery", "deliveries"],
  ON_TIME: ["zamaninda", "on time", "ontime", "punctual"],
  IN_FULL: ["eksiksiz", "in full"],
  LOAN: ["kredi", "loan", "loans", "credit"],
  NON_PERFORMING: ["takipteki", "takibe", "non performing", "nonperforming", "npl"],
  EMPTY: ["bos", "empty", "deadhead"],
  KM: ["km", "kilometre", "kilometer", "mileage"],
  CUSTOMER: ["musteri", "customer", "client"],
  CHURN: ["kayip", "kaybi", "churn", "attrition"],
  SATISFACTION: ["memnuniyet", "satisfaction", "nps"],
  INVENTORY: ["stok", "envanter", "inventory", "stock"],
  TURNOVER_RATE: ["devir", "devir hizi"],
  RECEIVABLE: ["alacak", "receivable", "receivables"],
  PAYABLE: ["borc", "payable", "payables"],
  CASH: ["nakit", "cash"],
  COLLECTION: ["tahsilat", "collection", "collections"],
  EMPLOYEE: ["calisan", "personel", "employee", "staff", "headcount"],
  ABSENCE: ["devamsizlik", "absence", "absenteeism"],
  OCCUPANCY: ["doluluk", "occupancy", "load factor"],
  CAPACITY: ["kapasite", "capacity"],
  UTILIZATION: ["kullanim", "utilization", "utilisation"],
  DELAY: ["gecikme", "rotar", "delay", "delays", "late"],
  DURATION: ["sure", "suresi", "time", "duration"],
  AVERAGE: ["ortalama", "average", "avg", "mean"],
  RETURN: ["iade", "return", "returns"],
  CONVERSION: ["donusum", "conversion"],
  BASKET: ["sepet", "basket"],
  STORE: ["magaza", "store"],
  DOWNTIME: ["durus", "downtime", "stoppage"],
  MACHINE: ["makine", "machine", "equipment"],
  PATIENT: ["hasta", "patient"],
  BED: ["yatak", "bed"],
  WAIT: ["bekleme", "wait", "waiting"],
  CLAIM: ["hasar", "claim", "claims"],
  COMPLAINT: ["sikayet", "complaint", "complaints"],
  UNSOLD: ["satilmayan", "unsold"],
  PRICE: ["fiyat", "price"],
  BATCH: ["parti", "batch"],
  FUEL: ["yakit", "fuel"],
  ROUTE: ["rota", "route"],
  SHIPMENT: ["sevkiyat", "sevk", "shipment", "shipped"],
  OPPORTUNITY: ["firsat", "opportunity", "pipeline"],
  WEEKLY: ["haftalik", "weekly"],
  MONTHLY: ["aylik", "monthly"],
};

/** Zorunlu sayılmayan genel kelimeler (etiket ve soru tarafında yok sayılır). */
const GENERIC = new Set([
  "oran", "orani", "oranimiz", "rate", "ratio", "yuzde", "yuzdesi", "percentage", "percent", "%",
  "sayi", "sayisi", "count", "number", "adet", "toplam", "total", "kpi", "the", "of", "and", "ve",
  "bazinda", "based", "gida", "food", "lojistik", "logistics",
]);

type Entry = { concept: string; words: string[] };
const ENTRIES: Entry[] = Object.entries(LEXICON)
  .flatMap(([concept, spellings]) => spellings.map((s) => ({ concept, words: s.split(" ") })))
  // Çok kelimeli yazımlar önce: "raw material" tek tek "raw"/"material"dan önce.
  .sort((a, b) => b.words.length - a.words.length);

/** Ek alırsa başka kelimeye dönüşen yazımlar yalnızca birebir eşleşir ("latest" ≠ "late"). */
const EXACT_ONLY = new Set(["late", "time", "mean", "sure", "fill"]);

function wordMatches(spelling: string, token: string): boolean {
  if (token === spelling) return true;
  if (EXACT_ONLY.has(spelling)) return false;
  return spelling.length >= 4 && token.startsWith(spelling);
}

/** Token dizisini kavramlara çevirir; sözlükte olmayan anlamlı kelimeler `unknown` listesine girer. */
function concepts(toks: string[]): { set: Set<string>; unknown: string[] } {
  const set = new Set<string>();
  const unknown: string[] = [];
  let i = 0;
  outer: while (i < toks.length) {
    for (const entry of ENTRIES) {
      const n = entry.words.length;
      if (i + n > toks.length) continue;
      if (entry.words.every((w, k) => wordMatches(w, toks[i + k]))) {
        set.add(entry.concept);
        // "npl" tek başına takipteki + kredi demektir.
        if (entry.words.length === 1 && entry.words[0] === "npl") set.add("LOAN");
        i += n;
        continue outer;
      }
    }
    if (!GENERIC.has(toks[i]) && !/^\d+$/.test(toks[i])) unknown.push(toks[i]);
    i += 1;
  }
  return { set, unknown };
}

interface PackAlias {
  tr: string;
  en: string[];
}

let packAliasCache: Map<string, PackAlias> | null = null;
function packAliases(): Map<string, PackAlias> {
  if (packAliasCache) return packAliasCache;
  const map = new Map<string, PackAlias>();
  for (const pack of INDUSTRY_PACKS) {
    for (const kpi of pack.kpis) {
      if (!kpi.nameEn) continue;
      const stripParen = (s: string) => s.replace(/\s*\([^)]*\)\s*/g, " ").trim();
      const en = [...new Set([kpi.nameEn, stripParen(kpi.nameEn)].map(foldText).filter((s) => s.length >= 3))];
      for (const key of new Set([foldText(kpi.name), foldText(stripParen(kpi.name))])) {
        if (!key) continue;
        const prev = map.get(key);
        map.set(key, { tr: kpi.name, en: [...new Set([...(prev?.en ?? []), ...en])] });
      }
    }
  }
  packAliasCache = map;
  return map;
}

function containsPhrase(haystack: string, phrase: string): boolean {
  return ` ${haystack} `.includes(` ${phrase} `) || (phrase.includes(" ") && haystack.includes(phrase));
}

/**
 * Soruda geçen kurum KPI etiketlerini döndürür (en fazla `limit`). Etiketler
 * yalnızca verilen listeden gelir; liste dışı etiket üretilmez.
 */
export function matchKpiLabels(question: string, labels: readonly string[], limit = 3): KpiLabelMatch[] {
  const q = foldText(question);
  if (!q) return [];
  const qTokens = q.split(" ");
  const qConcepts = concepts(qTokens).set;
  const hasToken = (t: string) => qTokens.some((token) => wordMatches(t, token));

  const scored: { match: KpiLabelMatch; weight: number }[] = [];
  for (const label of labels) {
    const folded = foldText(label);
    if (folded.length < 3) continue;

    // Tam kelime eşleşmesi; 5+ harfli etiket TR eki alabilir ("brüt marjımız").
    // Kısa etiket ("Kar") başka kelimenin öneki olarak eşleşmez ("karşılama").
    if (containsPhrase(q, folded) || (folded.length >= 5 && ` ${q}`.includes(` ${folded}`))) {
      scored.push({ match: { label, via: "label" }, weight: 1000 + folded.length });
      continue;
    }

    const alias = packAliases().get(folded) ?? packAliases().get(foldText(label.replace(/\s*\([^)]*\)\s*/g, " ")));
    const aliasHit = alias?.en.find((en) => containsPhrase(q, en));
    if (aliasHit) {
      scored.push({ match: { label, via: "pack_alias", matchedPhrase: aliasHit }, weight: 500 + aliasHit.length });
      continue;
    }

    const { set: labelConcepts, unknown } = concepts(tokens(label));
    if (labelConcepts.size === 0) continue;
    const allConcepts = [...labelConcepts].every((c) => qConcepts.has(c));
    const allUnknown = unknown.every((word) => word.length >= 3 && hasToken(word));
    if (allConcepts && allUnknown) {
      scored.push({
        match: { label, via: "lexicon" },
        weight: 100 + labelConcepts.size * 10 + unknown.length,
      });
    }
  }

  return scored
    .sort((a, b) => b.weight - a.weight || a.match.label.localeCompare(b.match.label, "tr"))
    .slice(0, limit)
    .map((s) => s.match);
}
