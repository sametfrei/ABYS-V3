import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { forecastPreviewDigits } from "../src/components/ForecastPreview";
import { clipSentences, composeExecutiveBriefingDraft, type ExecutiveBriefingParams } from "../src/lib/ai/executive-briefing";
import { resolveActiveNavHref } from "../src/lib/navigation";
import { localizeServerText } from "../src/lib/server-text-i18n";
import { t } from "../src/lib/i18n";

/**
 * Gerçek Chrome kabul testinde (izole önizleme, sentetik fırın kurumu)
 * görülen kullanıcı deneyimi hatalarının regresyon testleri. Her test,
 * tarayıcıda gözlenen somut metni/düzeni korur.
 */

const SRC = path.resolve(__dirname, "../src");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");

// Tarayıcıda görülen gerçek vaka metni (kpi-signal-cases şablonu).
const IMPACT =
  "Hammadde Fire Oranı son değeri 9.5: Son 6 gözlemde yükselen eğilim (%92,2). Tanımlı eşikler: uyarı 5, kritik 7, hedef 3. Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil. Destekleyen sinyaller: Son değer kritik eşik aşıldı (9,5 >= 7) (critical).";
const FORECAST_IMPACT =
  "Brüt Marj son değeri 31; linear-trend tahmini 3 gün içinde 29.8 (aralık 29.47–30.17) ile uyarı eşiğini (30) aşabilir. Tanımlı eşikler: uyarı 30, kritik 25, hedef 35. Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil.";

describe("Komuta Merkezi tahmin önizlemesi belirsizliği yuvarlamayla yok etmez", () => {
  it("dar aralık (30,5–30,9) '31 · aralık 31–31' olmaz; bir ondalık gösterilir", () => {
    expect(forecastPreviewDigits(30.5, 30.69, 30.9)).toBe(1);
    expect(forecastPreviewDigits(6.18, 6.82, 7.39)).toBe(1);
  });
  it("büyük değerlerde tam sayı, ayırt edilebilir aralıkta 0 hane yeterlidir", () => {
    expect(forecastPreviewDigits(1200, 1350, 1500)).toBe(0);
    expect(forecastPreviewDigits(10, 20, 30)).toBe(0);
    expect(forecastPreviewDigits(5, 5, 5)).toBe(0);
  });
  it("başlık ufku 'gelecek hafta' varsaymaz (günlük seride 1 adım = 1 gün)", () => {
    expect(t("tr", "commandCenter.forecastEyebrow")).not.toMatch(/HAFTA/);
    expect(t("en", "commandCenter.forecastEyebrow")).not.toMatch(/WEEK/);
  });
});

describe("Brifing 'olası etki' metni yarım kelimeyle kesilmez", () => {
  it("cümle sınırında kısaltır; 'para…' veya '25,…' gibi kesik ifade bırakmaz", () => {
    const out = clipSentences(IMPACT, 160);
    expect(out).toBe(
      "Hammadde Fire Oranı son değeri 9.5: Son 6 gözlemde yükselen eğilim (%92,2). Tanımlı eşikler: uyarı 5, kritik 7, hedef 3."
    );
    expect(clipSentences(FORECAST_IMPACT, 160)).not.toMatch(/…/);
    expect(clipSentences(FORECAST_IMPACT, 160)).toMatch(/aşabilir\.$/);
  });
  it("ilk cümle sığmıyorsa kelime sınırında, sonda virgül bırakmadan keser", () => {
    const out = clipSentences("a ".repeat(20) + "kritik 25, hedef 35 ve devamı uzun bir cümle", 50);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/[,;:]…$/);
  });

  function params(locale: "tr" | "en"): ExecutiveBriefingParams {
    return {
      locale,
      companyName: "Sentetik Fırın A.Ş.",
      roleLabel: "CEO",
      roleFocus: "Strateji",
      evidence: [
        { ref: "E1", kind: "organization", source: "Karar vakası (kayıt)", text: "Açık karar vakası" },
        { ref: "E2", kind: "organization", source: "Risk motoru", text: "KPI: Hammadde Fire Oranı" },
        { ref: "E3", kind: "organization", source: "Veri durumu", text: "KPI gözlem sayısı: 24" },
      ],
      facts: {
        organization: {
          hasOperationalData: true,
          topCase: {
            ref: "E1",
            title: "Tahmin riski: Brüt Marj ~3 gün içinde uyarı eşiğini (30) aşabilir",
            severity: "warning",
            confidence: 90,
            businessImpact: FORECAST_IMPACT,
            projectedImpact: null,
            recommendedAction: "Kök nedeni incele ve doğrula",
          },
          signals: null,
          topRisk: { ref: "E2", kpiLabel: "Hammadde Fire Oranı", score: 95, severity: "critical" },
          overdueActions: null,
          freshness: { ref: "E3" },
        },
        sector: { profile: null, focus: null, fallbackSector: null } as unknown as ExecutiveBriefingParams["facts"]["sector"],
        sectorRefs: { profile: null, pack: null, focus: null, priorities: null },
      },
    } as ExecutiveBriefingParams;
  }

  it("EN brifing kayıtlı Türkçe vaka metnini çevirir; TR brifing aynı kalır", () => {
    const en = composeExecutiveBriefingDraft(params("en")).statements;
    const enImpact = en.find((s) => s.slot === "impact")!.text;
    const enStatus = en.find((s) => s.slot === "status")!.text;
    expect(enStatus).toContain("Forecast risk: Brüt Marj may breach the warning threshold (30)");
    expect(enImpact).toContain("Latest value of Brüt Marj: 31;");
    expect(enImpact).not.toMatch(/son değeri|tahmini|eşiğini/);
    expect(enImpact).not.toMatch(/…/);

    const tr = composeExecutiveBriefingDraft(params("tr")).statements;
    const trImpact = tr.find((s) => s.slot === "impact")!.text;
    expect(trImpact).toContain("Brüt Marj son değeri 31;");
    expect(trImpact).not.toMatch(/…/);
  });
});

describe("Ask ABYS kayıt tabanlı KPI cevapları EN arayüzde çevrilir", () => {
  it("eşleşmeyen KPI cevabı, katalog ifadesi ve LLM notu", () => {
    expect(
      localizeServerText(
        "Sorunuzla eşleşen kayıtlı KPI verisi bulunamadı; bu konuda sayısal sonuç üretilmedi. Kayıtlı KPI'lar: Brüt Marj, Hammadde Fire Oranı.",
        "en"
      )
    ).toBe("No recorded KPI data matched your question; no numeric result was produced. Registered KPIs: Brüt Marj, Hammadde Fire Oranı.");
    expect(localizeServerText("Kayıtlı KPI etiketleri: Brüt Marj, Hammadde Fire Oranı", "en")).toBe(
      "Registered KPI labels: Brüt Marj, Hammadde Fire Oranı"
    );
    expect(localizeServerText("Kayıtlı KPI etiketleri", "en")).toBe("Registered KPI labels");
    expect(localizeServerText("LLM sentezi kullanılamadı; kayıt tabanlı cevap gösteriliyor.", "en")).toBe(
      "LLM synthesis unavailable; showing a records-based answer."
    );
  });
  it("son değer cevabı ve kaynak ifadesi; sayı ve KPI adı korunur", () => {
    expect(localizeServerText("Brüt Marj son değeri 31.", "en")).toBe("Latest value of Brüt Marj: 31.");
    expect(localizeServerText("Brüt Marj son değeri 31; Hammadde Fire Oranı son değeri 9.5.", "en")).toBe(
      "Latest value of Brüt Marj: 31; Latest value of Hammadde Fire Oranı: 9.5."
    );
    expect(localizeServerText("Brüt Marj: son değer 31 (2026-12-03); kaynak: Kurum (elle giriş / dosya).", "en")).toBe(
      "Brüt Marj: latest value 31 (2026-12-03); source: Organization (manual entry / file)."
    );
    expect(localizeServerText("5 açık sinyal izleniyor.", "en")).toBe("5 open signals are being tracked.");
  });
  it("TR arayüzde metin değişmez; Ask sayfası çeviriyi kayıt tabanlı metne uygular", () => {
    expect(localizeServerText("Brüt Marj son değeri 31.", "tr")).toBe("Brüt Marj son değeri 31.");
    const page = read("app/dashboard/ask/page.tsx");
    expect(page).toMatch(/localizeServerText\(res\.answer, locale\)/);
    expect(page).toMatch(/localizeServerText\(s\.text, locale\)/);
    expect(page).toMatch(/localizeServerText\(res\.note, locale\)/);
  });
});

describe("Gezinme: Konnektörler sayfasında doğru öğe etkin", () => {
  const visible = ["/dashboard", "/dashboard/decisions", "/dashboard/decision-ledger", "/dashboard/integrations"];
  it("connectors görünmüyorsa (rol) /dashboard/connectors için 'Veri Kaynakları' etkindir, Yönetim Merkezi değil", () => {
    expect(resolveActiveNavHref("/dashboard/connectors", visible)).toBe("/dashboard/integrations");
    expect(resolveActiveNavHref("/dashboard/connectors", [...visible, "/dashboard/connectors"])).toBe("/dashboard/connectors");
  });
  it("önek çakışması yok; bilinmeyen yol Yönetim Merkezi'ne düşer", () => {
    expect(resolveActiveNavHref("/dashboard/decision-ledger", visible)).toBe("/dashboard/decision-ledger");
    expect(resolveActiveNavHref("/dashboard/decisions", visible)).toBe("/dashboard/decisions");
    expect(resolveActiveNavHref("/dashboard", visible)).toBe("/dashboard");
    expect(resolveActiveNavHref("/dashboard/unknown", visible)).toBe("/dashboard");
  });
  it("mobil seçici ve masaüstü kenar çubuğu aynı çözümleyiciyi kullanır", () => {
    const shell = read("app/dashboard/dashboard-shell.tsx");
    expect(shell).toMatch(/resolveActiveNavHref\(pathname/);
    expect(shell).toMatch(/const active = item\.href === activeHref/);
  });
});

describe("Duyarlı düzen ve görsel tutarlılık (390px / uzun sayfa)", () => {
  it("risk ve karar kartlarında metin mobilde kendi satırına iner (sıkışık sütun yok)", () => {
    for (const rel of ["app/dashboard/risk/page.tsx", "app/dashboard/decisions/page.tsx"]) {
      const src = read(rel);
      expect(src, rel).toMatch(/flex flex-wrap sm:flex-nowrap items-start gap-3/);
      expect(src, rel).toMatch(/order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0/);
    }
  });
  it("sayfa arka plan degradesi tekrar etmez (uzun sayfada yatay dikiş yok)", () => {
    const css = readFileSync(path.join(SRC, "app/globals.css"), "utf8");
    const body = css.slice(css.indexOf("body {"), css.indexOf("}", css.indexOf("body {")));
    expect(body).toMatch(/background-repeat: no-repeat/);
    expect(body).toMatch(/background-attachment: fixed/);
  });
  it("kanıt güvenilirlik rozeti çok satırlı satırda dikey uzamaz", () => {
    expect(read("components/DecisionIntelligencePanel.tsx")).toMatch(/self-start text-\[10px\] rounded-full bg-abys-cream/);
  });
});

describe("Dijital ikiz sayıları diğer yüzeylerle çelişmez", () => {
  it("ikiz durum uyarıları 'açık risk sinyali' olarak etiketlenmez (risk motoru sayısı ayrı)", () => {
    expect(t("tr", "discovery.twinRisks")).not.toMatch(/sinyal/i);
    expect(t("en", "discovery.twinRisks")).not.toMatch(/signal/i);
  });
  it("KPI sayısı 'KPI gözlemi' sayısı gibi sunulmaz", () => {
    const repo = read("lib/db/repos/enterprise-state.ts");
    expect(repo).toContain("KPI için gözlem var");
    expect(repo).not.toMatch(/\$\{kpis\.length\} KPI gözlemi var/);
  });
});

describe("Altın kayıt güven sırası geri bildirimi bölümün içinde ve yerelleştirilmiş", () => {
  // Tarayıcıda: eşit öncelikle "Onayla"ya basınca hata yalnızca sayfa başında çıkıyor,
  // aşağıdaki bölümde hiçbir şey görünmüyordu; başarı metni EN'de Türkçe kalıyordu.
  const page = read("app/dashboard/discovery/page.tsx");
  it("kaydetme sonucu genel mesaj alanına değil bölüm içi geri bildirime yazılır", () => {
    const save = page.slice(page.indexOf("async function saveSurvivorshipPolicy"), page.indexOf("async function confirmProfile"));
    expect(save).toContain("setPolicyFeedback");
    expect(save).not.toMatch(/setError\(|setMessage\(/);
    expect(page).toMatch(/role=\{policyFeedback\.kind === "error" \? "alert" : "status"\}/);
  });
  it("başarı/hata metinleri sözlükten gelir (EN'de Türkçe kalmaz)", () => {
    expect(page).not.toContain("için kaynak güven sırası kaydedildi");
    expect(page).not.toContain("Politika kaydedilemedi");
    expect(t("tr", "discovery.policySaved", { entity: "customer" })).toBe("customer için kaynak güven sırası kaydedildi.");
    expect(t("en", "discovery.policySaved", { entity: "customer" })).toBe("Source trust order saved for customer.");
    expect(t("en", "discovery.policySaveFailed", { status: 422 })).toContain("HTTP 422");
  });
});
