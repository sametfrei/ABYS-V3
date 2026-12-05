import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { t } from "../src/lib/i18n";

/**
 * Ask ABYS ekranı: sentez sağlayıcı etiketi ve cevap dayanakları başlığı TR/EN sözlükten gelir.
 * Sağlayıcı adı, kaynak adları, kayıt başlıkları ve yapay zekâ yanıt metni çevrilmez.
 */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/ask/page.tsx"), "utf8");
const fill = (text: string, provider: string) => text.replace("{provider}", provider);

describe("Ask ekranı i18n", () => {
  it("sayfa etiketleri anahtarlarla çağırır; sağlayıcı adı değer olarak geçer", () => {
    expect(page).toContain('formatMessage(locale, "ask.synthesisBy", { provider: res.synthesisProvider || "LLM" })');
    expect(page).toContain('{t(locale, "ask.answerEvidence")}{" "}');
    expect(page).toContain('{res.answerSources.join(" · ")}');
  });

  it("satır içi dil seçimiyle yazılmış metin kalmaz", () => {
    expect(page).not.toMatch(/locale === "(tr|en)" \?/);
    for (const old of ["ile kanıta dayalı sentez", "Evidence-grounded synthesis", "Cevap dayanakları", "Answer evidence"]) {
      expect(page, old).not.toContain(old);
    }
  });

  it("iki dilde beklenen metinleri üretir; sağlayıcı adı çevrilmeden korunur", () => {
    expect(fill(t("tr", "ask.synthesisBy"), "EVREN")).toBe("EVREN ile kanıta dayalı sentez");
    expect(fill(t("en", "ask.synthesisBy"), "EVREN")).toBe("Evidence-grounded synthesis · EVREN");
    expect(t("tr", "ask.answerEvidence")).toBe("Cevap dayanakları:");
    expect(t("en", "ask.answerEvidence")).toBe("Answer evidence:");
  });
});
