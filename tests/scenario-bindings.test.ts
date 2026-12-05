import { describe, expect, it } from "vitest";
import { bindScenarioVariables, matchScenarioBindings, type NumericKpiPoint } from "../src/lib/scenario-bindings";
import type { ScenarioVariable } from "../src/lib/scenario-engine";

function variable(id: string, aliases: string[]): ScenarioVariable {
  return { id, label: id, unit: "saat", value: 4, min: 0, max: 72, step: 1, kpiAliases: aliases };
}

const POINTS = [
  {
    label: "Duruş süresi (saat)",
    value: 5,
    observedAt: "2026-01-02T00:00:00.000Z",
    numericPoints: 3,
    sourceLabels: ["Konnektör: ERP"],
    period: "2026-01",
  },
  {
    label: "saatlik maliyet",
    value: 320,
    observedAt: "2026-01-02T00:00:00.000Z",
    numericPoints: 2,
    sourceLabels: ["Manuel KPI girişi"],
    period: "2026-01",
  },
];

describe("senaryo değişkeni ↔ gerçek KPI eşleşmesi", () => {
  it("birebir ve büyük/küçük harf duyarsız eşleşmeyi gerçek değerle döndürür", () => {
    const bindings = matchScenarioBindings(
      [variable("downtimeHours", ["Duruş süresi", "Duruş süresi (saat)"])],
      POINTS
    );
    expect(bindings.downtimeHours).toMatchObject({
      value: 5,
      kpiLabel: "Duruş süresi (saat)",
      numericPoints: 3,
      sourceLabels: ["Konnektör: ERP"],
    });
  });

  it("bulanık veya kısmi eşleşme yapmaz", () => {
    const bindings = matchScenarioBindings(
      [variable("downtimeHours", ["Duruş", "duruş_süresi_dakika"])],
      POINTS
    );
    expect(bindings.downtimeHours).toBeNull();
  });

  it("alias sırasına göre ilk eşleşmeyi kullanır, eşleşmeyeni null bırakır", () => {
    const bindings = matchScenarioBindings(
      [
        variable("downtimeHours", ["Yok", "Duruş süresi (saat)"]),
        variable("hourlyCost", ["Saatlik maliyet"]),
        variable("contractValue", ["Sözleşme bedeli"]),
      ],
      POINTS
    );
    expect(bindings.downtimeHours?.value).toBe(5);
    expect(bindings.hourlyCost?.value).toBe(320);
    expect(bindings.contractValue).toBeNull();
  });
});

describe("gözlem kimliği politikası (dönem, kapsam, seri belirsizliği)", () => {
  const vars = [variable("occupied", ["Dolu yatak-gün"]), variable("available", ["Kullanılabilir yatak-gün"])];
  const point = (label: string, value: number, scope: Partial<NumericKpiPoint> = {}): NumericKpiPoint => ({
    label,
    value,
    observedAt: "2026-03-31T00:00:00.000Z",
    numericPoints: 1,
    sourceLabels: [],
    ...scope,
  });
  const bind = (points: NumericKpiPoint[]) => bindScenarioVariables(vars, points);

  it("aynı açık dönem + aynı kapsam → bağlanır (veri kaynağı farklı olabilir), köken taşınır", () => {
    const r = bind([
      point("Dolu yatak-gün", 2400, { period: "2026-03", entity: "u1", externalId: "r1", datasetId: "ds-a" }),
      point("Kullanılabilir yatak-gün", 3000, { period: " 2026-03 ", entity: "u1", externalId: "r1", datasetId: "ds-b" }),
    ]);
    expect(r.periodMismatch).toBeNull();
    expect(r.scopeMismatch).toBeNull();
    expect(r.bindings.occupied).toMatchObject({ value: 2400, period: "2026-03", entity: "u1", externalId: "r1", datasetId: "ds-a" });
    expect(r.bindings.available).toMatchObject({ value: 3000, period: "2026-03", datasetId: "ds-b" });
  });

  it("farklı dönem → eşleşen tüm bağlamalar null; tanı different_periods", () => {
    const r = bind([point("Dolu yatak-gün", 2400, { period: "2026-01" }), point("Kullanılabilir yatak-gün", 3000, { period: "2026-02" })]);
    expect(r.bindings).toEqual({ occupied: null, available: null });
    expect(r.periodMismatch).toMatchObject({ reason: "different_periods", variableIds: ["occupied", "available"] });
    expect(r.periodMismatch?.scopes.occupied.period).toBe("2026-01");
  });

  for (const missing of [undefined, null, "", "   "]) {
    it(`çoklu bağlamada dönem ${JSON.stringify(missing)} → hepsi null; tanı missing_period`, () => {
      const r = bind([point("Dolu yatak-gün", 2400, { period: missing }), point("Kullanılabilir yatak-gün", 3000, { period: "2026-02" })]);
      expect(r.bindings).toEqual({ occupied: null, available: null });
      expect(r.periodMismatch?.reason).toBe("missing_period");
    });
  }

  it("tek ölçülmüş bağlama dönemsiz de kullanılabilir", () => {
    const r = bind([point("Dolu yatak-gün", 2400, { period: null })]);
    expect(r.bindings.occupied).toMatchObject({ value: 2400, period: null });
    expect(r.bindings.available).toBeNull();
    expect(r.periodMismatch).toBeNull();
  });

  for (const [name, a, b, reason] of [
    ["farklı entity", { entity: "u1" }, { entity: "u2" }, "different_entity"],
    ["entity null ile dolu", { entity: null }, { entity: "u1" }, "different_entity"],
    ["farklı external_id", { externalId: "r1" }, { externalId: "r2" }, "different_external_id"],
    ["external_id null ile dolu", { externalId: "r1" }, {}, "different_external_id"],
  ] as const) {
    it(`${name} → hepsi null; tanı ${reason}`, () => {
      const r = bind([
        point("Dolu yatak-gün", 2400, { period: "2026-03", ...a }),
        point("Kullanılabilir yatak-gün", 3000, { period: "2026-03", ...b }),
      ]);
      expect(r.bindings).toEqual({ occupied: null, available: null });
      expect(r.scopeMismatch?.reason).toBe(reason);
    });
  }

  it("aynı birebir alias iki veri kaynağında → belirsiz, son satır seçilmez", () => {
    const r = bind([
      point("Dolu yatak-gün", 2400, { period: "2026-03", datasetId: "ds-a" }),
      point("Dolu yatak-gün", 2500, { period: "2026-03", datasetId: "ds-b" }),
    ]);
    expect(r.bindings.occupied).toBeNull();
    expect(r.ambiguous).toEqual([
      expect.objectContaining({ variableId: "occupied", candidates: [expect.objectContaining({ datasetId: "ds-a" }), expect.objectContaining({ datasetId: "ds-b" })] }),
    ]);
  });

  it("alias sırası belirsizliği maskelemez: iki alias iki farklı seriye çıkarsa bağlanmaz", () => {
    const r = bindScenarioVariables(
      [variable("occupied", ["Dolu yatak-gün", "occupied_bed_days"])],
      [point("Dolu yatak-gün", 2400, { datasetId: "ds-a" }), point("occupied_bed_days", 2500, { datasetId: "ds-a" })]
    );
    expect(r.bindings.occupied).toBeNull();
    expect(r.ambiguous[0].candidates).toHaveLength(2);
  });

  it("aynı entity, farklı external_id ile iki seri → belirsiz", () => {
    const r = bind([
      point("Dolu yatak-gün", 2400, { entity: "u1", externalId: "r1" }),
      point("Dolu yatak-gün", 2500, { entity: "u1", externalId: "r2" }),
    ]);
    expect(r.bindings.occupied).toBeNull();
    expect(r.ambiguous).toHaveLength(1);
  });
});
