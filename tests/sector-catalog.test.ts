import { describe, expect, it } from "vitest";
import { NACE_NODES } from "../src/lib/sector-intel/nace";
import { SECTION_DOSSIERS } from "../src/lib/sector-intel/dossiers-sections";
import { SUBSECTOR_DOSSIERS } from "../src/lib/sector-intel/dossiers-subsectors";
import { SOURCES, SOURCE_BY_ID, sourceFreshness } from "../src/lib/sector-intel/sources";
import { TOOL_BY_ID } from "../src/lib/sector-intel/tools";
import { getSectorView, listCatalog, resolveDossier } from "../src/lib/sector-intel/catalog";
import { normalizeSectorSearchText, searchSectorCatalog } from "../src/lib/sector-intel/search";
import type { Finding, SectorDossier } from "../src/lib/sector-intel/types";

const ALL = [...SECTION_DOSSIERS, ...SUBSECTOR_DOSSIERS];
const findings = (d: SectorDossier): Finding[] => [...d.problems, ...d.questions, ...d.unmetNeeds, ...d.opportunities, ...d.risks, ...d.outlook];

describe("NACE Rev. 2 envanteri", () => {
  it("21 bölüm ve 88 bölüm (division) eksiksiz", () => {
    const sections = NACE_NODES.filter((n) => n.level === "section");
    const divisions = NACE_NODES.filter((n) => n.level === "division");
    expect(sections.map((s) => s.code).join("")).toBe("ABCDEFGHIJKLMNOPQRSTU");
    expect(divisions).toHaveLength(88);
    expect(new Set(NACE_NODES.map((n) => n.code)).size).toBe(NACE_NODES.length);
    for (const d of divisions) expect(sections.some((s) => s.code === d.section), d.code).toBe(true);
  });

  it("ticari sektör adları ve Türkçe yazım varyantları katalog aramasında bulunur", () => {
    const catalog = listCatalog();
    for (const term of ["unlu mamuller", "unlu mamüller", "UNLU MAMÜLLER", "fırın", "firin", "pastane", "börek", "ekmek", "poğaça", "bakery"]) {
      expect(searchSectorCatalog(term, catalog).some((item) => item.code === "firin-unlu-mamuller"), term).toBe(true);
    }
    expect(normalizeSectorSearchText("  UNLU MAMÜLLER  ")).toBe("unlu mamuller");
    expect(searchSectorCatalog("unlu mamüller", catalog)[0]?.nameTr).toBe("Fırın ve unlu mamuller");
    const commonTerms: Array<[string, string]> = [
      ["restoran", "56"],
      ["kafe", "56"],
      ["market", "47"],
      ["süpermarket", "47"],
      ["otel", "55"],
      ["oto servis", "45"],
      ["yazılım", "62"],
      ["SaaS", "62"],
      ["hastane", "86"],
      ["depo", "52"],
      ["mobilya", "31"],
      ["tekstil", "13"],
    ];
    for (const [term, code] of commonTerms) {
      expect(searchSectorCatalog(term, catalog).some((item) => item.code === code), term + " -> " + code).toBe(true);
    }
  });

  it("unlu mamuller odak alanı ilgili gıda imalatı dosyasına şeffaf biçimde bağlanır", () => {
    const node = NACE_NODES.find((item) => item.code === "firin-unlu-mamuller");
    expect(node?.naceRefs).toContain("10.71.04");
    expect(node?.naceRefs).toContain("46.36.02");
    expect(node?.naceRefs).toContain("47.24.01");
    expect(resolveDossier("firin-unlu-mamuller")?.dossier.code).toBe("firin-unlu-mamuller");
    expect(resolveDossier("firin-unlu-mamuller")?.scope).toBe("specific");
    const view = getSectorView("firin-unlu-mamuller")!;
    expect(view.sources.map((source) => source.id)).toContain("ito-bakery-nace");
    for (const tool of view.tools) {
      const implementation = TOOL_BY_ID.get(tool.id)!;
      expect(implementation.run(implementation.sampleRows(), { asOf: "2026-12-02" }).ok, tool.id).toBe(true);
    }
  });

  it("istenen odak alanlar (e-ticaret, savunma-havacılık, afet, İK, medya…) ilgili NACE sınıflarına bağlı", () => {
    for (const code of ["eticaret", "savunma-havacilik", "afet-acil", "ik-ise-alim", "medya-reklam", "biyoteknoloji", "yerel-yonetim", "tesis-yonetimi", "turizm"]) {
      const node = NACE_NODES.find((n) => n.code === code);
      expect(node?.naceRefs?.length, code).toBeGreaterThan(0);
    }
  });

  it("her düğüm bir sektör dosyasına çözülür ve kapsamı (özgü/paylaşılan/bölüm) açıkça bildirilir", () => {
    for (const node of NACE_NODES) {
      const r = resolveDossier(node.code);
      expect(r, node.code).not.toBeNull();
    }
    expect(resolveDossier("47")?.scope).toBe("specific");
    expect(resolveDossier("14")?.scope).toBe("shared");
    // 98 (hanehalkının kendi kullanımı için üretimi) ticari karar zekâsı kapsamı dışında:
    // boş T bölümü dosyasına düşer ve sorun içermez (uydurma içerik yok).
    expect(resolveDossier("98")?.scope).toBe("section");
    expect(resolveDossier("98")?.dossier.problems).toHaveLength(0);
    // Yanlış dosyaya düşen odak alanlar artık kendi/uygun dosyasında
    expect(resolveDossier("biyoteknoloji")?.dossier.code).toBe("21");
    expect(resolveDossier("medya-reklam")?.scope).toBe("specific");
    expect(resolveDossier("73")?.dossier.code).toBe("medya-reklam");
    expect(resolveDossier("61")?.scope).toBe("specific");
  });
});

describe("kanıt bütünlüğü", () => {
  it("'doğrulanmış' bulgu kaynaksız olamaz; atıf yapılan her kaynak kayıtlı", () => {
    for (const d of ALL) {
      for (const f of findings(d)) {
        if (f.evidence === "verified") expect(f.sourceIds?.length, `${d.code}/${f.id}`).toBeGreaterThan(0);
        for (const id of f.sourceIds ?? []) expect(SOURCE_BY_ID.has(id), `${d.code}/${f.id} → ${id}`).toBe(true);
        if (f.evidence !== "verified") expect(f.sourceIds ?? [], `${d.code}/${f.id}`).toEqual([]);
      }
    }
  });

  it("kaynak kayıtları zorunlu alanları taşır ve öncelik sırası 1–6", () => {
    for (const s of SOURCES) {
      expect(s.url, s.id).toMatch(/^https:\/\//);
      expect(s.publishedAt, s.id).toMatch(/^\d{4}(-\d{2}){0,2}$/);
      expect(s.proves.length, s.id).toBeGreaterThan(30);
      expect(s.tier >= 1 && s.tier <= 6, s.id).toBe(true);
      expect(s.geography, s.id).toBeTruthy();
      expect(["ok", "blocked"], s.id).toContain(s.linkCheck.status);
      expect(s.linkCheck.checkedAt, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(SOURCES.some((s) => s.tier === 1)).toBe(true);
    expect(SOURCES.some((s) => s.tier === 2)).toBe(true);
  });

  it("güncellik bugüne göre hesaplanır", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(sourceFreshness("2026-06", now)).toBe("current");
    expect(sourceFreshness("2024-10-16", now)).toBe("aging");
    expect(sourceFreshness("2018-09", now)).toBe("stale");
  });

  it("bulgu kimlikleri tekil; sorunlar mevcut çözüm araçlarına bağlı; sorular sektörler arasında kopyalanmamış", () => {
    const ids = ALL.flatMap((d) => findings(d).map((f) => f.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of ALL) {
      for (const p of d.problems) {
        for (const t of p.toolIds) expect(TOOL_BY_ID.has(t), `${p.id} → ${t}`).toBe(true);
        expect(p.impact && p.cause && p.action && p.successKpi, p.id).toBeTruthy();
      }
      for (const q of d.questions) for (const t of q.toolIds ?? []) expect(TOOL_BY_ID.has(t), `${q.id} → ${t}`).toBe(true);
    }
    const questionTexts = ALL.flatMap((d) => d.questions.map((q) => q.text));
    expect(new Set(questionTexts).size).toBe(questionTexts.length);
  });

  it("kaynaksız bulgu sayısal iddia içermez (uydurma benchmark yok)", () => {
    for (const d of ALL) {
      for (const f of findings(d)) {
        // Teknoloji adları (ör. "5G") sayısal iddia değildir.
        const claim = f.text.replace(/\b\d+G\b/g, "");
        if (f.evidence !== "verified") expect(/\d/.test(claim), `${d.code}/${f.id}: ${f.text}`).toBe(false);
      }
      for (const p of d.problems) if (p.evidence !== "verified") expect(/\d/.test(p.impact), `${p.id} impact`).toBe(false);
    }
  });

  it("ticari bölümlerin (A–S) her birinde kanıtlı en az bir bulgu ve en az iki sorun var", () => {
    for (const d of SECTION_DOSSIERS.filter((x) => !["T", "U"].includes(x.code))) {
      expect(findings(d).some((f) => f.evidence === "verified"), d.code).toBe(true);
      expect(d.problems.length, d.code).toBeGreaterThanOrEqual(2);
      expect(d.kpis.length, d.code).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("sektör görünümü", () => {
  it("kaynakları, kanıt sayısını ve çözüm araçlarını döndürür", () => {
    const view = getSectorView("47", new Date("2026-12-01T00:00:00Z"))!;
    expect(view.dossier.problems.length).toBeGreaterThanOrEqual(3);
    expect(view.sources.map((s) => s.id)).toContain("ihl-distortion-2023");
    expect(view.tools.map((t) => t.id)).toContain("inventory_health");
    expect(view.evidence.verified).toBeGreaterThan(0);
    expect(listCatalog().length).toBe(NACE_NODES.length);
    expect(getSectorView("yok")).toBeNull();
  });
});

describe("derinleştirme dalgaları", () => {
  const WAVE1 = ["41", "43", "62", "64", "45", "52", "25", "22", "28", "86", "01", "31"];
  const WAVE2 = ["42", "23", "27", "26", "79", "71", "69", "33", "53", "77", "81", "80", "tesis-yonetimi"];
  const WAVE3 = ["02", "05", "06", "07", "08", "09", "12", "16", "17", "18", "19", "30", "32", "36", "37", "38", "39", "50", "63", "66", "70", "72", "74", "75", "82", "88", "90", "91", "92", "93", "94", "95", "96", "97", "yerel-yonetim"];
  it.each(WAVE3)("%s (dalga 3): 6/12/24 ay görünümü, süreçler ve en az dört sorun", (code) => {
    const d = resolveDossier(code)!.dossier;
    expect(d.problems.length).toBeGreaterThanOrEqual(4);
    expect(new Set(d.outlook.map((o) => o.horizon))).toEqual(new Set([6, 12, 24]));
    expect(d.processes?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(d.kpis.length).toBeGreaterThanOrEqual(3);
    expect(d.risks.length + d.opportunities.length).toBeGreaterThanOrEqual(3);
  });
  it("yalnızca kapsam dışı 98 bölüm düzeyinde kalır; tüm diğer alt bölümler kendi/benzer dosyasına sahip", () => {
    const sectionOnly = NACE_NODES.filter((n) => n.level !== "section" && resolveDossier(n.code)?.scope === "section").map((n) => n.code);
    expect(sectionOnly).toEqual(["98"]);
  });
  it.each([...WAVE1, ...WAVE2, ...WAVE3])("%s kendi dosyasına çözülür, kaynaklı bulgu taşır ve araçları örnek veride çalışır", (code) => {
    const r = resolveDossier(code)!;
    expect(r.scope).toBe("specific");
    expect(r.dossier.code).toBe(code);
    expect(r.dossier.problems.length).toBeGreaterThanOrEqual(3);
    const verified = findings(r.dossier).filter((f) => f.evidence === "verified");
    expect(verified.length).toBeGreaterThan(0);
    const view = getSectorView(code, new Date("2026-12-01T00:00:00Z"))!;
    expect(view.sources.length).toBeGreaterThan(0);
    expect(view.tools.length).toBeGreaterThanOrEqual(2);
    for (const t of view.tools) {
      const tool = TOOL_BY_ID.get(t.id)!;
      const out = tool.run(tool.sampleRows(), { asOf: "2026-12-01" });
      expect(out.ok, `${code}/${t.id}`).toBe(true);
      expect(out.rowsUsed, `${code}/${t.id}`).toBeGreaterThan(0);
    }
  });
});
