/**
 * Kör geriye dönük test: halka açık şirketlerin çeyreklik finansal tablolarıyla
 * ABYS tahmin motorunu (src/lib/forecasting.ts) basit yöntemlerle karşılaştırır.
 *
 * İki aşama, bilerek ayrı komutlardır:
 *   1) freeze — SEC XBRL verisinden YALNIZCA kesim tarihinden önce biten
 *      dönemleri alır; tahminleri ve kıyas yöntemlerini üretir, parmak iziyle
 *      kaydeder. Sonraki dönemler bellekten atılır, diske hiç yazılmaz.
 *   2) score  — dondurulmuş dosyanın parmak izini doğrular, ancak bundan sonra
 *      kesimden sonraki dönemleri çeker ve puanlar.
 *
 * Geriye dönük düzeltme sızıntısını önlemek için her dönemin İLK raporlanan
 * değeri kullanılır (sonraki yıllarda yeniden düzenlenmiş değer değil).
 *
 * Kullanım:
 *   npx tsx scripts/backtest-financials.ts freeze --out .data/backtest [--cutoff 2025-01-01] [--tickers TSCO,KO]
 *   npx tsx scripts/backtest-financials.ts score  --out .data/backtest
 *
 * Kaynak: data.sec.gov (kamuya açık, anahtarsız). Kullanıcı verisi gönderilmez;
 * SEC'in istediği User-Agent genel bir araç adıdır.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { forecastSeries, inferSeasonLength } from "../src/lib/forecasting";
import { forecastWithFactors, type FactorSeries } from "../src/lib/forecasting-factors";

const UA = "ABYS-backtest/1.0 research-test noreply@example.com";
const HORIZON = 4;
const MIN_HISTORY = 12;

/** Takvim yılına yakın mali yıl kullanan, farklı sektörlerden şirketler (bankalar hariç: gelir yapısı farklı). */
const DEFAULT_TICKERS: Record<string, string[]> = {
  "Perakende / tüketici": ["TSCO", "POOL", "MCD", "YUM", "CMG", "AMZN"],
  "Gıda / içecek": ["KO", "PEP", "HSY", "MDLZ"],
  "Ev / kişisel bakım": ["CL", "KMB"],
  "Sanayi": ["CAT", "HON", "MMM", "LMT", "GD"],
  "Lojistik": ["UNP", "UPS"],
  "Teknoloji": ["GOOGL", "META", "IBM", "TXN"],
  "Sağlık": ["JNJ", "PFE", "MRK", "ABT"],
  "Enerji": ["XOM", "CVX"],
  "Telekom": ["VZ", "T"],
  "Kimya / malzeme": ["SHW", "LIN"],
};

/**
 * Dış etkenler (FRED, anahtarsız, aylık/günlük). Sektöre göre ÖNCEDEN sabitlenir;
 * şirket bazında seçilmez (sonucu güzelleştirmemek için). Motor hangisinin işe
 * yaradığına geriye dönük testle kendisi karar verir.
 */
const FACTOR_LABELS: Record<string, string> = {
  PCOCOUSDM: "Kakao fiyatı", PSUGAISAUSDM: "Şeker fiyatı", PWHEAMTUSDM: "Buğday fiyatı", PCOFFOTMUSDM: "Kahve fiyatı",
  POILWTIUSDM: "Ham petrol (WTI)", PNGASUSUSDM: "Doğalgaz (ABD)", PCOPPUSDM: "Bakır fiyatı", PALUMUSDM: "Alüminyum fiyatı",
  PBEEFUSDM: "Sığır eti fiyatı", RSAFS: "ABD perakende satışları", CPIAUCSL: "ABD tüketici fiyatları",
  INDPRO: "ABD sanayi üretimi", PPIACO: "ABD üretici fiyatları", DTWEXBGS: "Dolar endeksi",
};
const SECTOR_FACTORS: Record<string, string[]> = {
  "Perakende / tüketici": ["RSAFS", "CPIAUCSL", "PBEEFUSDM", "DTWEXBGS"],
  "Gıda / içecek": ["PCOCOUSDM", "PSUGAISAUSDM", "PWHEAMTUSDM", "PCOFFOTMUSDM"],
  "Ev / kişisel bakım": ["POILWTIUSDM", "PPIACO", "CPIAUCSL", "DTWEXBGS"],
  "Sanayi": ["INDPRO", "PCOPPUSDM", "PALUMUSDM", "PPIACO"],
  "Lojistik": ["POILWTIUSDM", "INDPRO", "RSAFS"],
  "Teknoloji": ["DTWEXBGS", "INDPRO", "RSAFS"],
  "Sağlık": ["CPIAUCSL", "DTWEXBGS", "PPIACO"],
  "Enerji": ["POILWTIUSDM", "PNGASUSUSDM"],
  "Telekom": ["CPIAUCSL", "INDPRO"],
  "Kimya / malzeme": ["POILWTIUSDM", "PNGASUSUSDM", "PCOPPUSDM", "INDPRO"],
  Seçilen: ["RSAFS", "CPIAUCSL", "INDPRO", "POILWTIUSDM"],
};

/** FRED serisi; yalnızca kesimden ÖNCEKİ gözlemler istenir ve tutulur. */
async function fredSeries(id: string, cutoff: string): Promise<FactorSeries> {
  const end = new Date(Date.parse(cutoff) - 86_400_000).toISOString().slice(0, 10);
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=2015-01-01&coed=${end}`, {
      headers: { "User-Agent": UA },
    }).catch(() => null);
    if (res?.ok) {
      const lines = (await res.text()).trim().split(/\r?\n/).slice(1);
      const points = lines
        .map((line) => line.split(","))
        .filter(([d, v]) => d && d < cutoff && v && v !== "." && Number.isFinite(Number(v)))
        // Aylık gözlem ay başına tarihlenir; değer ay sonunda bilinir.
        .map(([d, v]) => ({ at: `${d}T00:00:00Z`, value: Number(v) }));
      return { id, label: FACTOR_LABELS[id] ?? id, points };
    }
    await sleep(2000 * (attempt + 1));
  }
  throw new Error(`fred_failed ${id}`);
}

const METRICS = ["revenue", "net_income", "operating_margin", "gross_margin"] as const;
type Metric = (typeof METRICS)[number];
const METRIC_LABEL: Record<Metric, string> = {
  revenue: "Net satış",
  net_income: "Net kâr",
  operating_margin: "Faaliyet marjı (%)",
  gross_margin: "Brüt marj (%)",
};
const TAGS: Record<"revenue" | "net_income" | "operating_income" | "gross_profit", string[]> = {
  revenue: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"],
  net_income: ["NetIncomeLoss"],
  operating_income: ["OperatingIncomeLoss"],
  gross_profit: ["GrossProfit"],
};

type Fact = { start?: string; end: string; val: number; form?: string; filed: string };
type Row = { end: string } & Partial<Record<Metric, number>>;

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<unknown> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    await sleep(1000 * (attempt + 1));
  }
  throw new Error(`fetch_failed ${url}`);
}

function days(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 86_400_000;
}

/** Çeyreklik değerler; 4. çeyrek = yıllık − ilk üç çeyrek. `keep` dışındaki dönemler hiç okunmaz. */
function quarterly(gaap: Record<string, { units: Record<string, Fact[]> }>, tags: string[], keep: (end: string) => boolean) {
  const q = new Map<string, Fact>();
  const fy = new Map<string, Fact>();
  for (const tag of tags) {
    const facts = gaap[tag]?.units?.USD ?? [];
    for (const f of [...facts].sort((a, b) => a.filed.localeCompare(b.filed))) {
      if (!f.start || (f.form !== "10-Q" && f.form !== "10-K") || !keep(f.end)) continue;
      const n = days(f.start, f.end);
      // İlk raporlanan değer kalır: sonraki yeniden düzenlemeler geleceği sızdırmasın.
      if (n >= 80 && n <= 100 && !q.has(f.end)) q.set(f.end, f);
      else if (n >= 350 && n <= 380 && !fy.has(f.end)) fy.set(f.end, f);
    }
  }
  const out = new Map<string, number>();
  for (const [end, f] of q) out.set(end, f.val);
  for (const [end, year] of fy) {
    if (out.has(end)) continue;
    const parts = [...q.values()].filter((p) => p.start! >= year.start! && p.end < end);
    if (parts.length === 3) out.set(end, year.val - parts.reduce((s, p) => s + p.val, 0));
  }
  return out;
}

function buildRows(facts: unknown, keep: (end: string) => boolean): { entity: string; rows: Row[] } {
  const f = facts as { entityName: string; facts: { "us-gaap"?: Record<string, { units: Record<string, Fact[]> }> } };
  const gaap = f.facts["us-gaap"] ?? {};
  const rev = quarterly(gaap, TAGS.revenue, keep);
  const ni = quarterly(gaap, TAGS.net_income, keep);
  const op = quarterly(gaap, TAGS.operating_income, keep);
  const gp = quarterly(gaap, TAGS.gross_profit, keep);
  const rows: Row[] = [];
  for (const end of [...rev.keys()].sort()) {
    if (end < "2019-01-01") continue;
    const r = rev.get(end)!;
    if (!(r > 0)) continue;
    const row: Row = { end, revenue: r / 1e6 };
    if (ni.has(end)) row.net_income = ni.get(end)! / 1e6;
    if (op.has(end)) row.operating_margin = (op.get(end)! / r) * 100;
    if (gp.has(end)) row.gross_margin = (gp.get(end)! / r) * 100;
    rows.push(row);
  }
  return { entity: f.entityName, rows };
}

async function tickerMap(): Promise<Map<string, string>> {
  const raw = (await getJson("https://www.sec.gov/files/company_tickers.json")) as Record<string, { cik_str: number; ticker: string }>;
  return new Map(Object.values(raw).map((r) => [r.ticker.toUpperCase(), String(r.cik_str).padStart(10, "0")]));
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function freeze(outDir: string, cutoff: string, tickers: Record<string, string[]>) {
  mkdirSync(outDir, { recursive: true });
  const ciks = await tickerMap();
  const factorCache = new Map<string, FactorSeries>();
  for (const id of new Set(Object.keys(tickers).flatMap((sector) => SECTOR_FACTORS[sector] ?? []))) {
    factorCache.set(id, await fredSeries(id, cutoff));
    const pts = factorCache.get(id)!.points;
    console.log(`etken ${id.padEnd(13)} ${pts.length} gözlem, son ${pts.at(-1)?.at.slice(0, 10)}`);
  }
  const companies: unknown[] = [];
  for (const [sector, list] of Object.entries(tickers)) {
    for (const ticker of list) {
      const cik = ciks.get(ticker);
      if (!cik) { console.log(`atlandı ${ticker}: CIK bulunamadı`); continue; }
      const facts = await getJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`);
      await sleep(250);
      if (!facts) { console.log(`atlandı ${ticker}: veri yok`); continue; }
      const { entity, rows } = buildRows(facts, (end) => end < cutoff);
      const metrics: Record<string, unknown> = {};
      for (const m of METRICS) {
        const pts = rows.filter((r) => typeof r[m] === "number");
        if (pts.length < MIN_HISTORY) continue;
        // Son 8 çeyrek ardışık olmalı (eksik çeyrek kıyas yöntemlerini kaydırır).
        const recent = pts.slice(-8);
        if (recent.some((r, i) => i > 0 && (days(recent[i - 1].end, r.end) < 80 || days(recent[i - 1].end, r.end) > 100))) continue;
        const values = pts.map((r) => r[m]!);
        const stamps = pts.map((r) => `${r.end}T12:00:00Z`);
        const f = forecastSeries(values, HORIZON, { seasonLength: inferSeasonLength(stamps) });
        if (!f) continue;
        const sectorFactors = (SECTOR_FACTORS[sector] ?? []).map((id) => factorCache.get(id)!).filter(Boolean);
        const ff = forecastWithFactors(values, stamps, HORIZON, sectorFactors);
        const last4 = values.slice(-4);
        const prev4 = values.slice(-8, -4);
        const isMargin = m.endsWith("margin");
        const growth = isMargin || [...last4, ...prev4].some((v) => v <= 0) ? 1 : last4.reduce((a, b) => a + b, 0) / prev4.reduce((a, b) => a + b, 0);
        metrics[m] = {
          history: pts.length,
          lastEnd: pts[pts.length - 1].end,
          abys: { model: f.model, points: f.points },
          abys_factors: ff
            ? { model: ff.factor ? `${ff.factor.id}@L${ff.factor.lag}` : ff.model, points: ff.points, note: ff.factorNote }
            : { model: f.model, points: f.points, note: "temel" },
          baselines: {
            seasonal_naive: last4,
            seasonal_growth: last4.map((v) => v * growth),
            naive: Array(HORIZON).fill(values[values.length - 1]),
          },
        };
      }
      if (Object.keys(metrics).length === 0) { console.log(`atlandı ${ticker}: yeterli çeyreklik veri yok`); continue; }
      companies.push({ ticker, cik, sector, entity, metrics });
      console.log(`donduruldu ${ticker.padEnd(6)} ${entity} (${Object.keys(metrics).join(", ")})`);
    }
  }
  const body = JSON.stringify({ cutoff, horizon: HORIZON, frozenAt: new Date().toISOString(), companies }, null, 1);
  writeFileSync(path.join(outDir, "frozen.json"), body);
  writeFileSync(path.join(outDir, "frozen.sha256"), sha(body));
  console.log(`\n${companies.length} şirket donduruldu. sha256 ${sha(body).slice(0, 16)}`);
}

type Frozen = {
  cutoff: string;
  horizon: number;
  frozenAt: string;
  companies: {
    ticker: string; cik: string; sector: string; entity: string;
    metrics: Record<string, {
      lastEnd: string;
      abys: { model: string; points: { value: number; p10: number; p90: number }[] };
      abys_factors?: { model: string; points: { value: number; p10: number; p90: number }[]; note: string };
      baselines: Record<string, number[]>;
    }>;
  }[];
};

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

async function score(outDir: string) {
  const body = readFileSync(path.join(outDir, "frozen.json"), "utf8");
  const expected = readFileSync(path.join(outDir, "frozen.sha256"), "utf8").trim();
  if (sha(body) !== expected) throw new Error("frozen_tampered: dondurulmuş tahmin dosyası değişmiş");
  const frozen = JSON.parse(body) as Frozen;
  const methods = ["abys_factors", "abys", "seasonal_naive", "seasonal_growth", "naive"] as const;
  type Res = { ticker: string; sector: string; metric: Metric; ape: Record<string, number>; coverage: number; coverageFactors: number; model: string; factorModel: string };
  const results: Res[] = [];
  for (const c of frozen.companies) {
    const facts = await getJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${c.cik}.json`);
    await sleep(250);
    if (!facts) continue;
    for (const [m, fm] of Object.entries(c.metrics) as [Metric, Frozen["companies"][number]["metrics"][string]][]) {
      const { rows } = buildRows(facts, (end) => end > fm.lastEnd && days(fm.lastEnd, end) <= 380);
      const actual = rows.filter((r) => typeof r[m] === "number").slice(0, frozen.horizon);
      if (actual.length < frozen.horizon) continue;
      const a = actual.map((r) => r[m]!);
      const ape = (pred: number[]) => (pred.reduce((s, p, i) => s + Math.abs(p - a[i]) / Math.abs(a[i]), 0) / a.length) * 100;
      const fac = fm.abys_factors ?? { ...fm.abys, note: "" };
      const preds: Record<string, number[]> = { abys: fm.abys.points.map((p) => p.value), abys_factors: fac.points.map((p) => p.value), ...fm.baselines };
      results.push({
        ticker: c.ticker, sector: c.sector, metric: m, model: fm.abys.model, factorModel: fac.model,
        coverageFactors: fac.points.filter((p, i) => p.p10 <= a[i] && a[i] <= p.p90).length,
        ape: Object.fromEntries(methods.map((k) => [k, ape(preds[k])])),
        coverage: fm.abys.points.filter((p, i) => p.p10 <= a[i] && a[i] <= p.p90).length,
      });
    }
  }

  const fmt = (x: number) => `%${x.toFixed(1)}`;
  const lines: string[] = [];
  lines.push(`# ABYS tahmin motoru — kör geriye dönük test`, "");
  lines.push(`- Kesim: ${frozen.cutoff} öncesi veriyle tahmin, sonraki ${frozen.horizon} çeyrekle karşılaştırma`);
  lines.push(`- Tahminler dondurulma anı: ${frozen.frozenAt} (sha256 ${expected.slice(0, 16)})`);
  lines.push(`- ${new Set(results.map((r) => r.ticker)).size} şirket, ${results.length} gösterge. Kaynak: SEC XBRL (ilk raporlanan değerler)`, "");
  lines.push(`## Genel sonuç`, "", `| Yöntem | Medyan hata | Ortalama hata | ABYS+etkenin eşit/daha iyi olduğu oran |`, `|---|---|---|---|`);
  for (const k of methods) {
    const xs = results.map((r) => r.ape[k]);
    const win = k === "abys_factors" ? "—" : `${Math.round((results.filter((r) => r.ape.abys_factors <= r.ape[k] + 1e-9).length / results.length) * 100)}%`;
    lines.push(`| ${{ abys_factors: "**ABYS + dış etkenler**", abys: "ABYS (yalnız kendi geçmişi)", seasonal_naive: "Geçen yılın aynı çeyreği", seasonal_growth: "Aynı çeyrek × yıllık büyüme", naive: "Son değer" }[k]} | ${fmt(median(xs))} | ${fmt(xs.reduce((s, x) => s + x, 0) / xs.length)} | ${win} |`);
  }
  const cov = results.reduce((s, r) => s + r.coverage, 0) / (results.length * frozen.horizon);
  const covF = results.reduce((s, r) => s + r.coverageFactors, 0) / (results.length * frozen.horizon);
  lines.push("", `P10–P90 aralığının gerçeği kapsama oranı: ABYS ${Math.round(cov * 100)}%, ABYS + etkenler ${Math.round(covF * 100)}% (hedef ~%80).`, "");
  const withFactor = results.filter((r) => r.factorModel.includes("@L"));
  if (withFactor.length) {
    const better = withFactor.filter((r) => r.ape.abys_factors < r.ape.abys - 1e-9).length;
    lines.push(`Dış etken ${withFactor.length} göstergede devreye girdi; bunların ${better} tanesinde hata azaldı ` +
      `(medyan hata etkenle ${fmt(median(withFactor.map((r) => r.ape.abys_factors)))}, etkensiz ${fmt(median(withFactor.map((r) => r.ape.abys)))}).`, "");
    lines.push(`| Şirket | Gösterge | Etken@gecikme | Etkenle | Etkensiz | Geçen yıl aynı ç. |`, `|---|---|---|---|---|---|`);
    for (const r of withFactor) lines.push(`| ${r.ticker} | ${METRIC_LABEL[r.metric]} | ${r.factorModel} | ${fmt(r.ape.abys_factors)} | ${fmt(r.ape.abys)} | ${fmt(r.ape.seasonal_naive)} |`);
    lines.push("");
  }
  lines.push(`## Göstergeye göre (medyan hata)`, "", `| Gösterge | N | ABYS+etken | ABYS | Geçen yıl aynı ç. | × büyüme |`, `|---|---|---|---|---|---|`);
  for (const m of METRICS) {
    const rs = results.filter((r) => r.metric === m);
    if (rs.length) lines.push(`| ${METRIC_LABEL[m]} | ${rs.length} | ${fmt(median(rs.map((r) => r.ape.abys_factors)))} | ${fmt(median(rs.map((r) => r.ape.abys)))} | ${fmt(median(rs.map((r) => r.ape.seasonal_naive)))} | ${fmt(median(rs.map((r) => r.ape.seasonal_growth)))} |`);
  }
  lines.push("", `## Sektöre göre (medyan hata)`, "", `| Sektör | N | ABYS+etken | ABYS | Geçen yıl aynı ç. | × büyüme |`, `|---|---|---|---|---|---|`);
  for (const s of [...new Set(results.map((r) => r.sector))]) {
    const rs = results.filter((r) => r.sector === s);
    lines.push(`| ${s} | ${rs.length} | ${fmt(median(rs.map((r) => r.ape.abys_factors)))} | ${fmt(median(rs.map((r) => r.ape.abys)))} | ${fmt(median(rs.map((r) => r.ape.seasonal_naive)))} | ${fmt(median(rs.map((r) => r.ape.seasonal_growth)))} |`);
  }
  const worst = [...results].sort((a, b) => b.ape.abys - a.ape.abys).slice(0, 8);
  lines.push("", `## En büyük ABYS hataları`, "", `| Şirket | Gösterge | ABYS | Geçen yıl aynı ç. | Model |`, `|---|---|---|---|---|`);
  for (const r of worst) lines.push(`| ${r.ticker} | ${METRIC_LABEL[r.metric]} | ${fmt(r.ape.abys)} | ${fmt(r.ape.seasonal_naive)} | ${r.model} |`);
  const models = new Map<string, number>();
  for (const r of results) models.set(r.model, (models.get(r.model) ?? 0) + 1);
  lines.push("", `Seçilen modeller: ${[...models].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  lines.push("", `Not: Yüzde hata, gerçek değeri sıfıra yakın olan göstergelerde (ör. zarar/kâr geçişi) çok büyür; bu yüzden medyan ana ölçüttür.`);

  writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 1));
  writeFileSync(path.join(outDir, "report.md"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
}

async function main() {
  const cmd = process.argv[2];
  const outDir = arg("out", ".data/backtest")!;
  if (cmd === "freeze") {
    const cutoff = arg("cutoff", "2025-01-01")!;
    const only = arg("tickers");
    const tickers = only ? { Seçilen: only.split(",").map((t) => t.trim().toUpperCase()) } : DEFAULT_TICKERS;
    if (existsSync(path.join(outDir, "frozen.json")) && !process.argv.includes("--force")) {
      console.error("frozen.json zaten var; üzerine yazmak için --force (dondurulmuş tahmin sessizce değişmesin).");
      process.exit(1);
    }
    await freeze(outDir, cutoff, tickers);
  } else if (cmd === "score") {
    await score(outDir);
  } else {
    console.error("Kullanım: backtest-financials.ts freeze|score --out <dizin>");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
