import { describe, expect, it } from "vitest";
import { localizeServerText, signalTitleText, signalTitleTr, fmtNum } from "../src/lib/server-text-i18n";
import { t, shellKeys } from "../src/lib/i18n";

describe("sunucu metni yerelleştirme", () => {
  it("TR metni aynen döner", () => {
    const s = "KPI riski: Teslim Süresi — Son değer kritik eşik aşıldı (52 >= 45)";
    expect(localizeServerText(s, "tr")).toBe(s);
  });

  it("eski (anahtarsız) risk sinyali başlıklarını kalıpla çevirir", () => {
    expect(localizeServerText("KPI riski: Teslim Süresi — Son değer kritik eşik aşıldı (52 >= 45)", "en")).toBe(
      "KPI risk: Teslim Süresi — Latest value breached the critical threshold (52 >= 45)"
    );
    expect(localizeServerText("KPI riski: Teslim Süresi — Son 6 gözlemde yükselen eğilim (%63,6)", "en")).toBe(
      "KPI risk: Teslim Süresi — Rising trend over the last 6 observations (63.6%)"
    );
    expect(localizeServerText("KPI riski: Teslim Süresi — Son değer olağan aralığın dışında (z=8,6)", "en")).toBe(
      "KPI risk: Teslim Süresi — Latest value outside the usual range (z=8.6)"
    );
    expect(localizeServerText("Tahmin riski: Fire oranı ~12 gün içinde uyarı eşiğini (8) aşabilir", "en")).toBe(
      "Forecast risk: Fire oranı may breach the warning threshold (8) within ~12 days"
    );
    expect(localizeServerText("KPI riski: Teslim Süresi (üst yönde, skor 8.6)", "en")).toBe(
      "KPI risk: Teslim Süresi (above baseline, score 8.6)"
    );
  });

  it("vaka etkisi, sonuç notu, yöntem ve kalibrasyon notunu çevirir", () => {
    const impact =
      "Teslim Süresi son değeri 52: Son değer kritik eşik aşıldı (52 >= 45). Tanımlı eşikler: uyarı 35, kritik 45, hedef 24. " +
      "Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil.";
    expect(localizeServerText(impact, "en")).toBe(
      "Latest value of Teslim Süresi: 52 — Latest value breached the critical threshold (52 >= 45). " +
        "Defined thresholds: warning 35, critical 45, target 24. " +
        "Economic impact not calculated: no currency or impact coefficient is defined."
    );
    expect(localizeServerText("KPI ile ölçüldü: Teslim Süresi iyileşti (52 → 22).", "en")).toBe(
      "Measured by KPI: Teslim Süresi improved (52 → 22)."
    );
    expect(
      localizeServerText("Kalibrasyon uygulanmadı: %70-79 güven aralığında 1 ölçülmüş sonuç var; en az 5 gerekir.", "en")
    ).toBe("Calibration not applied: the 70-79% confidence bucket has 1 measured outcome; at least 5 are required.");
    expect(localizeServerText("Kalibrasyon uygulanmadı: kurumun kalibrasyon profili yok.", "en")).toBe(
      "Calibration not applied: the organisation has no calibration profile."
    );
  });

  it("kalıba uymayan metni uydurmadan bırakır", () => {
    expect(localizeServerText("Serbest kullanıcı notu", "en")).toBe("Serbest kullanıcı notu");
  });

  it("anahtar + parametreli başlık iki dilde ve dile göre sayıyla üretilir", () => {
    const sig = {
      title: "eski",
      payload: { titleKey: "signal.kpiAnomaly", titleParams: { label: "Teslim", classification: "risk", direction: "above", score: 8.64 } },
    };
    expect(signalTitleText(sig, "tr")).toBe("KPI riski: Teslim (üst yönde, skor 8,6)");
    expect(signalTitleText(sig, "en")).toBe("KPI risk: Teslim (above baseline, score 8.6)");
    expect(signalTitleTr("signal.forecast", { label: "Fire", days: 1, level: "critical", limit: 12 })).toBe(
      "Tahmin riski: Fire ~1 gün içinde kritik eşiğini (12) aşabilir"
    );
    expect(signalTitleText({ title: "x", payload: { titleKey: "signal.forecast", titleParams: { label: "Fire", days: 1, level: "critical", limit: 12 } } }, "en")).toBe(
      "Forecast risk: Fire may breach the critical threshold (12) within ~1 day"
    );
    expect(fmtNum(41.99, "tr")).toBe("41,99");
    expect(fmtNum(41.99, "en")).toBe("41.99");
  });

  it("yeni çeviri anahtarları iki dilde dolu", () => {
    for (const k of shellKeys().filter((k) => k.startsWith("trace.interim") || k.startsWith("trace.f.phase") || k === "risk.explanationSingle")) {
      expect(t("tr", k).length).toBeGreaterThan(0);
      expect(t("en", k)).not.toBe(t("tr", k));
    }
  });

  it("karar özeti ve güven gerekçesi kalıplarını çevirir; birim yoksa fazladan boşluk yok", () => {
    expect(localizeServerText("Teslim Süresi için beklenen değer 41.99; kötü senaryo (P90) 44.5.", "en")).toBe(
      "Expected value for Teslim Süresi: 41.99; worst case (P90) 44.5."
    );
    expect(localizeServerText("Önümüzdeki 1 dönem için linear-trend modelinin aralığı 39.28–44.5.", "en")).toBe(
      "Range of the linear-trend model for the next 1 period: 39.28–44.5."
    );
    expect(localizeServerText("Kritik: KPI riski: Teslim Süresi — Son değer kritik eşik aşıldı (52 >= 45)", "en")).toBe(
      "Critical: KPI risk: Teslim Süresi — Latest value breached the critical threshold (52 >= 45)"
    );
    expect(
      localizeServerText("12 kanıt (12 şirket verisi, 0 sektör referansı); kanıt gücü 1. Veri yaşı 2 gün; tazelik 0.98.", "en")
    ).toBe("12 evidence items (12 company data, 0 sector reference); evidence strength 1. Data age 2 days; freshness 0.98.");
    expect(localizeServerText("Kök nedeni incele ve doğrula", "en")).toBe("Investigate and confirm the root cause");
  });

  it("vaka kanıt satırlarını çevirir", () => {
    expect(localizeServerText("Teslim Süresi = 52; veri seti ds1; 1 kanıt gözlemi (son: o1); tanım hash h1.", "en")).toBe(
      "Teslim Süresi = 52; dataset ds1; 1 evidence observation (latest: o1); definition hash h1."
    );
    expect(localizeServerText("Formül: a / b (sürüm/köken: manual).", "en")).toBe("Formula: a / b (version/origin: manual).");
    expect(localizeServerText("Sinyal abc · kpi_risk_trend · critical.", "en")).toBe("Signal abc · kpi_risk_trend · critical.");
  });

  it("sektör çözüm vakası ve motor formülü kalıplarını çevirir (eski kayıtlar)", () => {
    expect(localizeServerText("Stok sağlığı — magaza-stok.csv (5 satır)", "en")).toBe("Stok sağlığı — magaza-stok.csv (5 rows)");
    expect(
      localizeServerText("Deterministik hesap; 4 satır kullanıldı, 0 satır reddedildi. Güven, veri kapsamına göre belirlenir; nedensellik iddia edilmez.", "en")
    ).toBe("Deterministic calculation; rows used: 4, rows rejected: 0. Confidence is set by data coverage; no causal claim is made.");
    expect(localizeServerText("Sorumlu: Satın alma; hedef süre 7 gün.", "en")).toBe("Owner: Satın alma; target duration 7 days.");
    expect(localizeServerText("Şimdilik izle, bir sonraki dönemde yeniden ölç", "en")).toBe("Monitor for now and re-measure next period");
    expect(
      localizeServerText("Motor risk-signals-v1; kural threshold.latest_vs_limit; formül: son_değer >= kritik eşik (45); yön=lower_is_better; gözlenen: {\"gap\":7}.", "en")
    ).toBe("Engine risk-signals-v1; rule threshold.latest_vs_limit; formula: latest_value >= critical threshold (45); direction=lower_is_better; observed: {\"gap\":7}.");
    expect(localizeServerText("Veri seti: KPI dosya yüklemesi", "en")).toBe("Dataset: KPI file upload");
    // TR görünümü hiç değişmez.
    expect(localizeServerText("Sorumlu: Satın alma; hedef süre 7 gün.", "tr")).toBe("Sorumlu: Satın alma; hedef süre 7 gün.");
  });
});
