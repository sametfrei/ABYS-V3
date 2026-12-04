import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Kalite olgunlaştırma: (1) Ask TR–EN KPI eşleştirme, (2) TR/EN dil bütünlüğü,
 * (3) güven skorunun tek anlamı, (4) tahmin varsayılan seçimi ve karar sonrası
 * geri bildirim. Sentetik veri; izole PGlite.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-quality-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { matchKpiLabels } = await import("../src/lib/ai/kpi-label-match");
const { buildAskKpiEvidence } = await import("../src/lib/ai/ask-kpi-evidence");
const { buildDecisionBrief } = await import("../src/lib/decision-brief");
const { pickDefaultForecastLabel } = await import("../src/lib/forecast-default");
const { localizeServerText } = await import("../src/lib/server-text-i18n");
const { CONNECTOR_DEFINITIONS } = await import("../src/lib/connectors/registry");
const { t } = await import("../src/lib/i18n");

const read = (p: string) => readFileSync(path.join(__dirname, "..", p), "utf8");

const LABELS = ["Brüt Marj", "Net Marj", "Hammadde Fire Oranı", "Zamanında teslimat (gıda)", "Ciro", "Kar"];
const labelsOf = (q: string) => matchKpiLabels(q, LABELS).map((m) => m.label);

describe("1. Ask ABYS TR–EN KPI eşleştirme", () => {
  it("'gross margin' kayıtlı 'Brüt Marj' ile eşleşir (TR ve EN, ek/çoğul dahil)", () => {
    expect(matchKpiLabels("What is our gross margin?", LABELS)).toEqual([{ label: "Brüt Marj", via: "lexicon" }]);
    expect(labelsOf("gross margins latest")).toEqual(["Brüt Marj"]);
    expect(labelsOf("Brüt marjımız kaç?")).toEqual(["Brüt Marj"]);
    expect(labelsOf("BRÜT MARJ")).toEqual(["Brüt Marj"]);
  });

  it("paketteki resmî TR↔EN KPI adı eşleşir", () => {
    expect(matchKpiLabels("raw material waste rate trend", LABELS)[0]).toMatchObject({
      label: "Hammadde Fire Oranı",
      via: "pack_alias",
    });
    expect(labelsOf("What is the latest on-time delivery?")).toEqual(["Zamanında teslimat (gıda)"]);
    expect(labelsOf("What is revenue?")).toEqual(["Ciro"]);
  });

  it("eksik ya da farklı kavram uydurma eşleşme üretmez", () => {
    expect(labelsOf("margin?")).toEqual([]);
    expect(labelsOf("net margin")).toEqual(["Net Marj"]);
    expect(labelsOf("customer churn rate")).toEqual([]);
    expect(labelsOf("Müşteri kayıp oranı kaç?")).toEqual([]);
    // Kısa etiket kelime ortasında eşleşmez; "latest" "late" (gecikme) değildir.
    expect(labelsOf("Sipariş karşılama oranı")).toEqual([]);
    expect(matchKpiLabels("latest delay", ["Gecikme"]).map((m) => m.label)).toEqual(["Gecikme"]);
    expect(matchKpiLabels("latest numbers", ["Gecikme"])).toEqual([]);
  });

  describe("Ask KPI kanıtı (PGlite)", () => {
    const ORG = "org-quality-ask";
    beforeAll(async () => {
      await migrate();
      const db = getDb();
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, 'Sentetik', 'other')", [ORG]);
      await db.query(
        `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
         VALUES ('ds-q', $1, 'other', 'Dosya', '{}', 'test')`,
        [ORG]
      );
      for (let i = 0; i < 6; i++) {
        await db.query(
          "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, 'ds-q', 'Brüt Marj', $3, $4)",
          [`kv-q-${i}`, ORG, String(30 + i * 0.5), `2026-10-0${i + 1}T00:00:00Z`]
        );
      }
    });

    it("EN soru kayıtlı TR KPI'ya bağlanır ve eşleşme yöntemi açıkça belirtilir", async () => {
      const ev = await buildAskKpiEvidence(ORG, "What is our gross margin?");
      expect(ev).not.toBeNull();
      expect(ev!.answer).toBe("Brüt Marj son değeri 32.5.");
      expect(ev!.statements[0]).toMatchObject({ label: "inference", source: "kpi-eşleme:Brüt Marj" });
      expect(localizeServerText(ev!.answer, "en")).toBe("Latest value of Brüt Marj: 32.5.");
      expect(localizeServerText(ev!.answer, "tr")).toBe("Brüt Marj son değeri 32,5.");
      expect(localizeServerText(ev!.statements[0].text, "en")).toBe(
        'Question matched to the registered KPI "Brüt Marj" (TR–EN KPI glossary).'
      );
    });

    it("eşleşmeyen KPI için kanıt dönmez (sayı uydurulmaz)", async () => {
      expect(await buildAskKpiEvidence(ORG, "What is the customer churn rate?")).toBeNull();
      expect(await buildAskKpiEvidence(ORG, "margin?")).toBeNull();
    });
  });
});

describe("2. TR/EN dil bütünlüğü", () => {
  it("TR metne sızmış İngilizce enum ve noktalı ondalık Türkçeleşir; tarih/kimliklere dokunulmaz", () => {
    expect(localizeServerText("Teslim (critical); Fire (warning)", "tr")).toBe("Teslim (kritik); Fire (uyarı)");
    expect(localizeServerText("[critical] Stok", "tr")).toBe("[kritik] Stok");
    expect(localizeServerText("Vaka (kritiklik: critical, güven: %80)", "tr")).toBe("Vaka (kritiklik: kritik, güven: %80)");
    expect(localizeServerText("Tahmin kanıt düzeyi: medium.", "tr")).toBe("Tahmin kanıt düzeyi: orta.");
    expect(localizeServerText("Fire son değer 9.5 (2026-10-01)", "tr")).toBe("Fire son değer 9,5 (2026-10-01)");
    expect(localizeServerText("aralık 1.25–3.5", "tr")).toBe("aralık 1,25–3,5");
    expect(localizeServerText("tahmini 29.8 (aralık 29,47–30,17); tazelik 0.99; P10–P90: 30.5–30.9.", "tr")).toBe(
      "tahmini 29,8 (aralık 29,47–30,17); tazelik 0,99; P10–P90: 30,5–30,9."
    );
    // Binlik ayracı, tarih, sürüm, model adı ve kimlik değişmez.
    expect(localizeServerText("12.500 TL · 03.12.2026 · v1.2 · qwen3.8 · forecast.interval · 1.2.3", "tr")).toBe(
      "12.500 TL · 03.12.2026 · v1.2 · qwen3.8 · forecast.interval · 1.2.3"
    );
  });

  it("Ask'in KPI dışı şablonları EN arayüzde İngilizce", () => {
    expect(localizeServerText("3 açık aksiyon var.", "en")).toBe("3 open actions.");
    expect(localizeServerText('"Fire azalt" — sorumlu: Ali, durum: açık', "en")).toBe('"Fire azalt" — owner: Ali, status: open');
    expect(localizeServerText("Onayınızı bekleyen 1 karar vakası var.", "en")).toBe("1 decision case awaits your approval.");
    expect(localizeServerText("Vaka (kritiklik: critical, güven: %80)", "en")).toBe("Vaka (severity: critical, confidence: 80%)");
    expect(localizeServerText("Kayıtlı 4 sonuçtan 3 tanesinde iyileşme sağlandı.", "en")).toBe("3 of 4 recorded outcomes improved.");
    expect(localizeServerText("Bu soruyu yanıtlayacak kayıt ya da belge bulunamadı.", "en")).toBe(
      "No record or document was found that answers this question."
    );
    expect(localizeServerText("Brüt Marj son değeri 31. Net Marj son değeri 9.5.", "en")).toBe(
      "Latest value of Brüt Marj: 31. Latest value of Net Marj: 9.5."
    );
  });

  it("Dijital ikiz uyarıları ve keşif kanıtları EN arayüzde İngilizce", () => {
    expect(localizeServerText("Kanonik varlık kaydı yok; durum yalnızca KPI gözlemlerinden", "en")).toBe(
      "No canonical entity records; state comes from KPI observations only"
    );
    expect(localizeServerText("Brüt Marj kritik eşikte", "en")).toBe("Brüt Marj at critical threshold");
    expect(localizeServerText("Son değer 31; hedef tanımsız.", "en")).toBe("Latest value 31; target undefined.");
    expect(localizeServerText("2 konnektör art arda hata veriyor.", "en")).toBe("2 connectors are failing repeatedly.");
    expect(localizeServerText("Varlık: order (12 kayıt)", "en")).toBe("Entity: order (12 records)");
    expect(localizeServerText("Eksik kanonik alan: unit_cost", "en")).toBe("Missing canonical field: unit_cost");
    expect(localizeServerText("Mevcut KPI serisi yok.", "en")).toBe("No KPI series available.");
    expect(localizeServerText("Para birimleri asla birleştirilmez; para birimi olmayan tutarlar yalnızca sayılır.", "en")).toBe(
      "Currencies are never combined; amounts without a currency are only counted."
    );
    expect(localizeServerText("En az 6 sayısal gözlem gerekir; eksikse tahmin üretilmez.", "en")).toBe(
      "At least 6 numeric observations are required; otherwise no forecast is produced."
    );
    expect(localizeServerText("Karşılaştırılabilir bağımsız sinyal yok; uyum nötr (0,5) varsayıldı.", "en")).toBe(
      "No comparable independent signal; neutral agreement (0.5) assumed."
    );
  });

  it("her konnektör tanımının EN açıklaması var; Türkçe adlar EN karşılığa sahip", () => {
    for (const d of CONNECTOR_DEFINITIONS) {
      expect(d.noteEn, d.id).toBeTruthy();
      if (/[çğıöşüÇĞİÖŞÜ]|Genel|Dosya|salt-okunur/.test(d.label)) expect(d.labelEn, d.id).toBeTruthy();
    }
  });

  it("çoğul hatası yok; CSV biçim kodu kullanıcı dilinde; Discovery paket/KPI adları EN'e bağlı", () => {
    expect(t("en", "decisions.caseCounts")).not.toContain("open cases ·");
    expect(read("src/app/dashboard/kpi/page.tsx")).toContain("kpiUpload.formatLong");
    const discovery = read("src/app/dashboard/discovery/page.tsx");
    expect(discovery).toContain("packName(data.catalog, data.primary.packId");
    expect(discovery).toContain("k.kpi.nameEn");
    expect(discovery).toContain("localizeServerText(risk.title, locale)");
  });
});

describe("3. Güven skorunun tek anlamı", () => {
  const base = {
    case: {
      id: "c1",
      title: "Nakit açığı",
      severity: "critical",
      confidence: 73,
      confidenceRationale: "",
      evidence: [],
      payload: {},
    },
    caseSignals: [],
    contextSignals: [],
    forecast: null,
    anomalies: [],
    causal: [],
    outcomes: [],
    externalContext: [],
  } as unknown as Parameters<typeof buildDecisionBrief>[0];

  it("Karar Zekâsı güveni vaka güvenine eşittir; kapsam ayrı gösterge olarak döner", () => {
    const brief = buildDecisionBrief(base);
    expect(brief.confidence).toBe(73);
    expect(brief.evidenceCoverage).toEqual({ present: 0, total: 6 });
    const rich = buildDecisionBrief({
      ...base,
      caseSignals: [{ severity: "critical", title: "S" }],
      forecast: { label: "Nakit", model: "ses", evidence: "medium", p10: 1, p50: 2, p90: 3, horizon: 1, unit: "TL" },
    } as typeof base);
    expect(rich.confidence).toBe(73);
    expect(rich.evidenceCoverage.present).toBe(2);
    expect(rich.confidenceRationale).toContain("Tahmin kanıt düzeyi: orta.");
    // Sınırlar metni yeni tanımla tutarlı: güven kapsamdan hesaplanmaz.
    expect(rich.caveats.join(" ")).not.toContain("kanıt kapsamına göre hesaplanır");
    expect(rich.caveats.join(" ")).toContain("kanıt kapsamı ayrı gösterilir");
    expect(localizeServerText("Tahmin kanıt düzeyi: orta.", "en")).toBe("Forecast evidence level: medium.");
  });

  it("panel kapsamı güvenden ayrı etiketler; sektör sınıflandırma güveni adıyla ayrılır", () => {
    expect(read("src/components/DecisionIntelligencePanel.tsx")).toContain('data-testid="brief-coverage"');
    expect(t("tr", "discovery.confidence")).toContain("Sınıflandırma güveni");
    expect(t("en", "discovery.confidence")).toContain("Classification confidence");
  });
});

describe("4. Tahmin varsayılanı ve karar sonrası geri bildirim", () => {
  it("varsayılan seri: açık kritik sinyali olan tahmin edilebilir KPI; belirsiz/yetersiz seri seçilmez", () => {
    const labels = [
      { label: "A Ciro", numericPoints: 30, forecastable: true, lastAt: "2026-10-05", openSignals: { critical: 0, warning: 2 } },
      { label: "B Fire", numericPoints: 12, forecastable: true, lastAt: "2026-10-01", openSignals: { critical: 1, warning: 0 } },
      { label: "C Belirsiz", numericPoints: 40, forecastable: true, ambiguous: true, openSignals: { critical: 5, warning: 0 } },
      { label: "D Kısa", numericPoints: 3, forecastable: false, openSignals: { critical: 9, warning: 0 } },
    ];
    expect(pickDefaultForecastLabel(labels)?.label).toBe("B Fire");
    const noSignals = labels.map((l) => ({ ...l, openSignals: { critical: 0, warning: 0 } }));
    expect(pickDefaultForecastLabel(noSignals)?.label).toBe("A Ciro");
    expect(pickDefaultForecastLabel([labels[2], labels[3]])).toBeNull();
  });

  it("tahmin ekranı ve önizleme aynı kuralı kullanır; sabit tercih edilen etiket kalmadı", () => {
    const page = read("src/app/dashboard/forecast/page.tsx");
    // Sayılar arayüz diline göre biçimlenir (EN arayüzde "0,74" yazmaz).
    expect(page).toContain('locale === "en" ? "en-US" : "tr-TR"');
    expect(page).toContain("score: fmt(last.score, locale)");
    const preview = read("src/components/ForecastPreview.tsx");
    expect(page).toContain("pickDefaultForecastLabel(body.labels)");
    expect(preview).toContain("pickDefaultForecastLabel(");
    expect(preview).not.toContain("PREFERRED");
    expect(read("src/app/api/forecast/route.ts")).toContain("openSignals");
  });

  it("karar kaydı başarı bildirimi gösterir, gerçek actionId'ye bağlıdır; hata sessiz yutulmaz", () => {
    const page = read("src/app/dashboard/decisions/page.tsx");
    expect(page).toContain('data-testid="decision-saved-notice"');
    expect(page).toContain("actionCreated = Boolean(saved?.actionId)");
    expect(page).toContain('data-testid="decision-save-error"');
    expect(t("tr", "decisions.savedNotice")).toContain("Karar kaydedildi");
    expect(t("en", "decisions.savedNotice")).toContain("Decision saved");
  });
});

afterAll(async () => {
  // PGlite izole dizinde; süreç sonunda temizlenir.
});
