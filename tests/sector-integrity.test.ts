import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SECTOR_CALCULATORS } from "../src/lib/calculators";
import { getTemplates } from "../src/lib/scenario-engine";
import { SECTORS } from "../src/lib/sectors";

const SRC = path.resolve(__dirname, "../src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("P0.6 — TAIS çekirdekte değil, sektör bağlamı sızmaz", () => {
  it("uygulama katmanı (app/ ve components/) TAIS demo koduna bağlı değildir", () => {
    const offenders = [...files(path.join(SRC, "app")), ...files(path.join(SRC, "components"))].filter((file) =>
      /demo\/tais|tais-ikf-demo|TaisExecutiveScreen|\/api\/tais\//i.test(readFileSync(file, "utf8"))
    );
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
  });

  it("Ask rotası tais_* tablolarını sorgulamaz", () => {
    const ask = readFileSync(path.join(SRC, "app/api/ask/route.ts"), "utf8");
    expect(ask).not.toMatch(/tais_/i);
  });

  it("perakende mağaza ağı kartı yalnızca retail sektöründe gösterilir", () => {
    const page = readFileSync(path.join(SRC, "app/dashboard/page.tsx"), "utf8");
    const uses = page.match(/<StoreNetworkOverview\b/g) ?? [];
    expect(uses).toHaveLength(1);
    expect(page).toMatch(/session\.sectorId === "retail" && <StoreNetworkOverview hideWhenSingle \/>/);
  });

  it("yönetici ana ekranında kurumun öncelikleri (Komuta Merkezi) dış gelişmelerden önce gelir", () => {
    const page = readFileSync(path.join(SRC, "app/dashboard/page.tsx"), "utf8");
    expect(page.indexOf("<CommandCenter")).toBeGreaterThan(-1);
    expect(page.indexOf("<CommandCenter")).toBeLessThan(page.indexOf("<ExternalHighlightsCard"));
  });

  it("havacılık senaryo şablonları yalnızca aviation sektöründe sunulur", () => {
    for (const sector of SECTORS) {
      const ids = getTemplates(sector.id).map((t) => t.id);
      if (sector.id === "aviation") expect(ids).toContain("turnaround-delay");
      else expect(ids, sector.id).not.toContain("turnaround-delay");
    }
  });

  it("'other' sektöründe sektöre özgü hesaplayıcı/şablon yoktur", () => {
    expect(getTemplates("other").every((t) => !/turnaround|mağaza|store/i.test(t.id + t.label))).toBe(true);
    const calcText = JSON.stringify(SECTOR_CALCULATORS.other ?? []);
    expect(calcText).not.toMatch(/rötar|turnaround|uçak|aircraft|mağaza/i);
  });
});

describe("P0.7 — kurumsal hafıza yalnızca sunucu kayıtlarından", () => {
  const page = readFileSync(path.join(SRC, "app/dashboard/memory/page.tsx"), "utf8");
  it("tarayıcı yerel deposunu kaynak olarak kullanmaz", () => {
    expect(page).not.toMatch(/localStorage|listDecisions|listAudit|saveDecision|logAudit|abys\.entities/);
  });
  it("kararları ve denetim izini sunucu API'lerinden okur, 403'ü ayrı ele alır", () => {
    expect(page).toContain('"/api/decision-cases"');
    expect(page).toContain('"/api/audit?limit=100"');
    expect(page).toMatch(/res\.status === 403/);
  });
});
