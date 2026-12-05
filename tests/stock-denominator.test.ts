import { describe, expect, it } from "vitest";
import { aggregateKpi } from "../src/lib/aggregation/engine";
import { getKpiAggregation, KPI_AGGREGATION_ENTRIES } from "../src/lib/aggregation/kpi-contracts";
import {
  parseStockDenominatorConfig,
  resolveStockDenominatorContract,
  type StockDenominatorConfig,
} from "../src/lib/aggregation/stock-denominator";
import { isAggregationContract, type AggregationRecord, type UnsupportedAggregation } from "../src/lib/aggregation/types";
import { getPack } from "../src/lib/industry/packs";
import type { KpiDefinitionSnapshot } from "../src/lib/kpi-definition-provenance";

/**
 * Kesit paydalı KPI'lar için kurum tanımlı payda yapılandırması — saf testler.
 * Tek genel şema; yapılandırma yoksa/geçersizse sözleşme üretilmez. Tüm
 * değerler sentetiktir; hiçbiri sektör varsayılanı veya benchmark değildir.
 */

const ORG = "org-a";
const AS_OF = "2026-12-03T00:00:00.000Z";
const TZ = "Europe/Istanbul";

function entry(key: string): UnsupportedAggregation {
  const [packId, kpiId] = key.split(":");
  const found = getKpiAggregation(packId, kpiId)!;
  if (isAggregationContract(found)) throw new Error(`${key} sözleşmeli`);
  return found;
}

function definition(key: string, hash = "hash-1"): KpiDefinitionSnapshot {
  const [packId, kpiId] = key.split(":");
  const spec = getPack(packId)!.kpis.find((k) => k.id === kpiId)!;
  return {
    id: `def-${kpiId}`,
    name: spec.name,
    governanceState: "calculable",
    unit: spec.unit,
    formulaText: spec.formula,
    source: "industry_pack",
    sourceRef: `${packId}@1`,
    formulaHash: hash,
    versionKnown: true,
    warn: null,
    critical: null,
    target: null,
    updateFrequency: null,
    capturedAt: AS_OF,
  };
}

function config(key: string, overrides: Partial<StockDenominatorConfig> = {}): StockDenominatorConfig {
  const [, kpiId] = key.split(":");
  return {
    schemaVersion: 1,
    contractKey: key,
    definitionId: `def-${kpiId}`,
    definitionHash: "hash-1",
    denominatorMode: "period_end_snapshot",
    averaging: "none",
    weightField: null,
    snapshotMaxAgeDays: 3,
    scopeField: null,
    stockUnit: "adet",
    granularity: "month",
    rationale: "Sentetik test yapılandırması",
    ...overrides,
  };
}

function resolve(key: string, cfg: StockDenominatorConfig | null, extra: { storedOrgId?: string | null; definition?: KpiDefinitionSnapshot | undefined; granularity?: "day" | "month" } = {}) {
  return resolveStockDenominatorContract({
    entry: entry(key),
    orgId: ORG,
    storedOrgId: extra.storedOrgId === undefined ? ORG : extra.storedOrgId,
    config: cfg,
    definition: "definition" in extra ? extra.definition : definition(key),
    granularity: extra.granularity ?? "month",
  });
}

function contractFor(key: string, cfg: StockDenominatorConfig) {
  const r = resolve(key, cfg);
  if (!r.ok) throw new Error(r.issue);
  return r.contract;
}

function spec(key: string) {
  const [packId, kpiId] = key.split(":");
  return getPack(packId)!.kpis.find((k) => k.id === kpiId)!;
}

function rec(id: string, observedAt: string, fields: AggregationRecord["fields"]): AggregationRecord {
  return { recordKey: `cfg|measurement|${id}`, entity: "measurement", externalId: id, sourceUpdatedAt: observedAt, observedAt, fields };
}

const BACKLOG = "customer_operations:cx_backlog_ratio";
const MILK = "agriculture:agri_milk_yield_per_animal";
const OUTAGE = "energy:power_interruption_minutes_per_customer";
const MFG_TURN = "manufacturing:inventory_turnover";
const RETAIL_TURN = "retail:inventory_turnover";
const SALES_STORE = "retail:sales_per_store";
const NIM = "banking:net_interest_margin";
const ROE = "banking:return_on_equity";

describe("kayıt defteri: yapılandırılabilir KPI'lar", () => {
  it("yalnızca kesit/ortalama paydalı 7 KPI yapılandırılabilir; alan rolleri formülden, değer/varsayılan yok", () => {
    const configurable = KPI_AGGREGATION_ENTRIES.filter((e) => !isAggregationContract(e) && e.configurable).map((e) => e.key);
    expect([...configurable].sort()).toEqual([MILK, BACKLOG, OUTAGE, MFG_TURN, RETAIL_TURN, SALES_STORE, NIM].sort());
    for (const key of configurable) {
      const descriptor = entry(key).configurable!;
      const fields = spec(key).requiredFields;
      expect([...descriptor.flowFields, descriptor.stockField].sort()).toEqual([...fields].sort());
      expect(Object.keys(descriptor).sort()).toEqual(["allowedDenominatorModes", "currency", "flowFields", "meaning", "meaningEn", "stockField", "stockUnit"]);
    }
  });

  it("diğer requires_configuration KPI'lar bu şemayla etkinleşmez (açıkça işaretli değil)", () => {
    const others = KPI_AGGREGATION_ENTRIES.filter((e) => !isAggregationContract(e) && !e.configurable);
    const unsupportedCount = KPI_AGGREGATION_ENTRIES.filter((e) => !isAggregationContract(e)).length;
    const configurableCount = KPI_AGGREGATION_ENTRIES.filter((e) => !isAggregationContract(e) && e.configurable).length;
    expect(others.length).toBe(unsupportedCount - configurableCount);
    expect(others.length).toBe(4);
    expect(entry(ROE).configurable).toBeUndefined();
    expect(resolve(ROE, null)).toEqual({ ok: false, issue: "not_configurable" });
    for (const other of others) {
      if (isAggregationContract(other)) continue;
      expect(resolveStockDenominatorContract({ entry: other, orgId: ORG, storedOrgId: ORG, config: null, definition: undefined, granularity: "month" })).toEqual({
        ok: false,
        issue: "not_configurable",
      });
    }
  });
});

describe("şema ayrıştırma: sessiz düzeltme yok", () => {
  it("geçerli yapılandırma aynen döner", () => {
    expect(parseStockDenominatorConfig(config(BACKLOG))).toEqual(config(BACKLOG));
  });

  for (const [name, patch] of [
    ["sürüm", { schemaVersion: 2 }],
    ["mod", { denominatorMode: "sum" }],
    ["ortalama", { averaging: "median" }],
    ["dönem", { granularity: "week" }],
    ["boş gerekçe", { rationale: "  " }],
    ["boş birim", { stockUnit: "" }],
    ["alan adı", { scopeField: "Kuyruk Adı" }],
    ["ağırlık tipi", { weightField: 5 }],
    ["hash yok", { definitionHash: undefined }],
    ["tolerans 0", { snapshotMaxAgeDays: 0 }],
    ["tolerans negatif", { snapshotMaxAgeDays: -2 }],
    ["tolerans kesirli", { snapshotMaxAgeDays: 1.5 }],
    ["tolerans 31'den büyük", { snapshotMaxAgeDays: 32 }],
    ["tolerans metin", { snapshotMaxAgeDays: "3" }],
  ] as const) {
    it(`${name} geçersizse null`, () => {
      expect(parseStockDenominatorConfig({ ...config(BACKLOG), ...patch })).toBeNull();
    });
  }
  it("tolerans alanı hiç yoksa (eksik) null; varsayılan atanmaz", () => {
    const { snapshotMaxAgeDays: _omit, ...rest } = config(BACKLOG);
    void _omit;
    expect(parseStockDenominatorConfig(rest)).toBeNull();
  });
  it("nesne olmayan girdi null", () => {
    expect(parseStockDenominatorConfig(null)).toBeNull();
    expect(parseStockDenominatorConfig([config(BACKLOG)])).toBeNull();
  });
});

describe("doğrulama: eksik/geçersiz/bayat yapılandırma sözleşme üretmez", () => {
  const cases: [string, ReturnType<typeof resolve>["ok"] extends boolean ? string : never, () => ReturnType<typeof resolve>][] = [
    ["missing", "yapılandırma yok", () => resolve(BACKLOG, null)],
    ["org_mismatch", "başka kurumun kaydı", () => resolve(BACKLOG, config(BACKLOG), { storedOrgId: "org-b" })],
    ["org_mismatch", "kurumu bilinmeyen kayıt", () => resolve(BACKLOG, config(BACKLOG), { storedOrgId: null })],
    ["definition_missing", "KPI tanımı yok", () => resolve(BACKLOG, config(BACKLOG), { definition: undefined })],
    ["definition_stale", "tanım hash'i değişti", () => resolve(BACKLOG, config(BACKLOG), { definition: definition(BACKLOG, "hash-2") })],
    ["definition_stale", "başka tanım kimliği", () => resolve(BACKLOG, config(BACKLOG, { definitionId: "def-x" }))],
    ["invalid_schema", "başka KPI anahtarı", () => resolve(BACKLOG, config(BACKLOG, { contractKey: MILK }))],
    ["unit_mismatch", "birim uyuşmuyor", () => resolve(BACKLOG, config(BACKLOG, { stockUnit: "kişi" }))],
    ["period_mismatch", "dönem uyuşmuyor", () => resolve(BACKLOG, config(BACKLOG, { granularity: "day" }))],
    ["averaging_mismatch", "kesitte ortalama", () => resolve(BACKLOG, config(BACKLOG, { averaging: "arithmetic" }))],
    ["averaging_mismatch", "ortalamada tür yok", () => resolve(MILK, config(MILK, { denominatorMode: "period_average", snapshotMaxAgeDays: null }))],
    ["weight_field_required", "ağırlık alanı yok", () => resolve(OUTAGE, config(OUTAGE, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "weighted" }))],
    ["weight_field_forbidden", "aritmetikte ağırlık", () => resolve(MILK, config(MILK, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "arithmetic", weightField: "days" }))],
    ["snapshot_max_age_required", "kesitte tolerans null", () => resolve(BACKLOG, config(BACKLOG, { snapshotMaxAgeDays: null }))],
    ["snapshot_max_age_forbidden", "ortalamada tolerans", () => resolve(MILK, config(MILK, { denominatorMode: "period_average", averaging: "arithmetic", snapshotMaxAgeDays: 3 }))],
    ["period_mismatch", "günlük dönemde 1 günden uzun tolerans", () => resolve(BACKLOG, config(BACKLOG, { granularity: "day", snapshotMaxAgeDays: 2 }), { granularity: "day" })],
    ["field_conflict", "kapsam = KPI alanı", () => resolve(BACKLOG, config(BACKLOG, { scopeField: "tickets_received" }))],
    ["field_conflict", "ağırlık = kapsam", () => resolve(OUTAGE, config(OUTAGE, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "weighted", weightField: "zone", scopeField: "zone" }))],
  ];
  for (const [issue, name, run] of cases) {
    it(`${name} → ${issue}`, () => {
      expect(run()).toEqual({ ok: false, issue });
    });
  }

  it("birim yazımı büyük/küçük harf duyarsız; geçerli yapılandırma sözleşme ve köken parametreleri üretir", () => {
    const r = resolve(BACKLOG, config(BACKLOG, { stockUnit: "Adet", scopeField: "queue_id" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contract.key).toBe(BACKLOG);
    expect(r.contract.stock).toMatchObject({ field: "tickets_open_end", flowFields: ["tickets_received"], mode: "period_end_snapshot", scopeField: "queue_id" });
    expect(r.contract.definitionParams).toMatchObject({ denominatorMode: "period_end_snapshot", definitionHash: "hash-1", snapshotMaxAgeDays: "3" });
    expect(r.contract.stock?.snapshotMaxAgeDays).toBe(3);
    expect(r.contract.qualityConditions.join(" ")).toContain("Sentetik test yapılandırması");
    expect(r.contract.qualityConditions.join(" ")).toContain("en fazla 3 gün");
  });
});

describe("motor: kesit payda", () => {
  const backlog = () => contractFor(BACKLOG, config(BACKLOG, { scopeField: "queue_id" }));
  const run = (contract: ReturnType<typeof backlog>, key: string, records: AggregationRecord[]) =>
    aggregateKpi(contract, spec(key), records, { asOf: AS_OF, timezone: TZ });

  it("dönem sonu kesiti: kuyruk başına dönemdeki son gözlem, kuyruklar toplanır; akış toplanır", () => {
    const result = run(backlog(), BACKLOG, [
      rec("q1-05", "2026-10-05T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 10, tickets_received: 50 }),
      rec("q1-30", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("q2-30", "2026-10-30T10:00:00.000Z", { queue_id: "q2", tickets_open_end: 4, tickets_received: 30 }),
    ]);
    expect(result.observations).toHaveLength(1);
    const o = result.observations[0];
    expect(o.status).toBe("complete");
    expect(o.measures).toEqual({ tickets_received: 120, tickets_open_end: 12 });
    expect(o.value).toBeCloseTo(10, 9); // 12 / 120; ara kesit (10) toplanmaz
  });

  it("aynı kuyruk + aynı zaman + aynı değerler: tek sayım (akış dahil)", () => {
    const result = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
    ]);
    const o = result.observations[0];
    expect(o.measures).toEqual({ tickets_received: 40, tickets_open_end: 8 });
    expect(o.recordsUsed).toBe(1);
    expect(o.recordsSuperseded).toBe(1);
    expect(o.value).toBeCloseTo(20, 9);
  });

  it("aynı kuyruk + aynı zaman + farklı değer: çelişen kesit → sayı yok", () => {
    const o = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 9, tickets_received: 40 }),
    ]).observations[0];
    expect(o).toMatchObject({ value: null, status: "not_calculable", reasons: ["conflicting_snapshot"] });
  });

  it("kapsam alanı boş kayıt dışlanır; gözlem kısmi olur", () => {
    const o = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-30T10:00:00.000Z", { queue_id: "", tickets_open_end: 3, tickets_received: 10 }),
    ]).observations[0];
    expect(o.status).toBe("partial");
    expect(o.exclusions).toEqual({ missing_field: 1 });
    expect(o.value).toBeCloseTo(20, 9);
  });

  it("dönem ortalaması (aritmetik): sağmal hayvan günlük sayımlarının ortalaması", () => {
    const contract = contractFor(MILK, config(MILK, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "arithmetic" }));
    const o = run(contract, MILK, [
      rec("d1", "2026-10-01T06:00:00.000Z", { milk_liters: 2000, lactating_animals: 100 }),
      rec("d2", "2026-10-02T06:00:00.000Z", { milk_liters: 2200, lactating_animals: 110 }),
    ]).observations[0];
    expect(o.measures).toEqual({ milk_liters: 4200, lactating_animals: 105 });
    expect(o.value).toBeCloseTo(40, 9); // 4200 / 105 (toplam 210 hayvan değil)
  });

  it("dönem ortalaması (ağırlıklı): abone sayısı gözlemin kapsadığı günle ağırlıklı", () => {
    const contract = contractFor(OUTAGE, config(OUTAGE, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "weighted", weightField: "covered_days", scopeField: "region" }));
    const o = run(contract, OUTAGE, [
      rec("r1-a", "2026-10-10T00:00:00.000Z", { region: "r1", customers_served: 1000, customer_interruption_minutes: 6000, covered_days: 10 }),
      rec("r1-b", "2026-10-30T00:00:00.000Z", { region: "r1", customers_served: 1300, customer_interruption_minutes: 6000, covered_days: 20 }),
    ]).observations[0];
    expect(o.measures).toMatchObject({ customer_interruption_minutes: 12000, customers_served: 1200 });
    expect(o.value).toBeCloseTo(10, 9); // 12000 / ((1000·10 + 1300·20) / 30)
  });

  it("ağırlık 0 veya eksikse kayıt dışlanır (sessiz eşit ağırlık yok)", () => {
    const contract = contractFor(OUTAGE, config(OUTAGE, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "weighted", weightField: "covered_days" }));
    const o = run(contract, OUTAGE, [
      rec("a", "2026-10-10T00:00:00.000Z", { customers_served: 1000, customer_interruption_minutes: 6000, covered_days: 0 }),
      rec("b", "2026-10-11T00:00:00.000Z", { customers_served: 1000, customer_interruption_minutes: 6000 }),
    ]).observations[0];
    expect(o).toMatchObject({ value: null, status: "not_calculable" });
    expect(o.exclusions).toEqual({ invalid_number: 1, missing_field: 1 });
  });

  it("tazelik: son kesit dönem sonuna tolerans içinde → değer; köken toleransı ve yaşı taşır", () => {
    // Ekim dönem sonu: 2026-11-01 00:00 Europe/Istanbul = 2026-10-31T21:00Z. 29 Ekim 21:00Z → 2 gün.
    const o = run(backlog(), BACKLOG, [rec("a", "2026-10-29T21:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 })]).observations[0];
    expect(o.status).toBe("complete");
    expect(o.value).toBeCloseTo(20, 9);
    expect(o.stock).toMatchObject({ mode: "period_end_snapshot", snapshotMaxAgeDays: 3, maxSnapshotAgeDays: 2, staleScopes: [], scopes: 1, coverageNote: null });
  });

  it("tazelik: ayın 15'indeki kesit ay sonu sayılmaz → stale_snapshot, sayı yok", () => {
    const o = run(backlog(), BACKLOG, [rec("a", "2026-10-15T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 })]).observations[0];
    expect(o).toMatchObject({ value: null, status: "not_calculable", reasons: ["stale_snapshot"] });
    expect(o.stock?.staleScopes).toEqual(["q1"]);
  });

  it("tazelik: bir kapsam taze, diğeri bayatsa dönem hesaplanmaz (eksik kesit toplamı gösterilmez)", () => {
    const o = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-10T10:00:00.000Z", { queue_id: "q2", tickets_open_end: 4, tickets_received: 30 }),
    ]).observations[0];
    expect(o).toMatchObject({ value: null, reasons: ["stale_snapshot"] });
    expect(o.stock?.staleScopes).toEqual(["q2"]);
  });

  it("tazelik sınırı saat dilimli dönem sonundan ölçülür (UTC ay sonundan değil)", () => {
    // 1 gün tolerans: 30 Ekim 21:00Z tam 1 gün → geçerli; 30 Ekim 20:59Z → bayat.
    const strict = contractFor(BACKLOG, config(BACKLOG, { snapshotMaxAgeDays: 1 }));
    const ok = run(strict, BACKLOG, [rec("a", "2026-10-30T21:00:00.000Z", { tickets_open_end: 8, tickets_received: 40 })]).observations[0];
    expect(ok.status).toBe("complete");
    const stale = run(strict, BACKLOG, [rec("a", "2026-10-30T20:59:00.000Z", { tickets_open_end: 8, tickets_received: 40 })]).observations[0];
    expect(stale.reasons).toEqual(["stale_snapshot"]);
  });

  it("aynı kapsam + zaman, kesit aynı ama akış farklı: akış ikisinden toplanır, kesit bir kez", () => {
    const o = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 20 }),
    ]).observations[0];
    expect(o.status).toBe("complete");
    expect(o.measures).toEqual({ tickets_received: 60, tickets_open_end: 8 });
    expect(o.recordsUsed).toBe(2);
    expect(o.recordsSuperseded).toBe(0);
    expect(o.stock?.stockObservations).toBe(1);
  });

  it("akış farklı + birebir kopya birlikte: kopya bir kez, farklı akış ayrı toplanır", () => {
    const o = run(backlog(), BACKLOG, [
      rec("a", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("a-copy", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("b", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 20 }),
    ]).observations[0];
    expect(o.measures).toEqual({ tickets_received: 60, tickets_open_end: 8 });
    expect(o.recordsSuperseded).toBe(1);
  });

  it("ağırlıklı ortalamada aynı kesit, farklı ağırlık → çelişki (ağırlık kesitin parçası)", () => {
    const contract = contractFor(OUTAGE, config(OUTAGE, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "weighted", weightField: "covered_days" }));
    const o = run(contract, OUTAGE, [
      rec("a", "2026-10-10T00:00:00.000Z", { customers_served: 1000, customer_interruption_minutes: 6000, covered_days: 10 }),
      rec("b", "2026-10-10T00:00:00.000Z", { customers_served: 1000, customer_interruption_minutes: 6000, covered_days: 12 }),
    ]).observations[0];
    expect(o.reasons).toEqual(["conflicting_snapshot"]);
  });

  it("dönem ortalaması kökeni 'yalnız mevcut gözlemler' notunu taşır; tazelik uygulanmaz", () => {
    const contract = contractFor(MILK, config(MILK, { denominatorMode: "period_average", snapshotMaxAgeDays: null, averaging: "arithmetic" }));
    const o = run(contract, MILK, [rec("d1", "2026-10-02T06:00:00.000Z", { milk_liters: 2000, lactating_animals: 100 })]).observations[0];
    expect(o.status).toBe("complete");
    expect(o.stock).toMatchObject({ coverageNote: "observed_points_only", snapshotMaxAgeDays: null, maxSnapshotAgeDays: null, stockObservations: 1 });
  });

  it("dönemler birleşmez; kesit her dönemde ayrı okunur", () => {
    const result = run(backlog(), BACKLOG, [
      rec("o", "2026-10-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 8, tickets_received: 40 }),
      rec("n", "2026-11-30T10:00:00.000Z", { queue_id: "q1", tickets_open_end: 2, tickets_received: 20 }),
    ]);
    expect(result.observations.map((o) => [o.period.key, o.value])).toEqual([
      ["2026-10", 20],
      ["2026-11", 10],
    ]);
  });
});

describe("okuma koruması: toplulaştırma tanım durumu", () => {
  it("fail-closed: yalnızca kimlik + parmak izi birebir eşleşirse güncel", async () => {
    const { aggregateDefinitionState } = await import("../src/lib/db/repos/kpi-aggregate-freshness");
    const current = { id: "d1", formulaHash: "h1" };
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "h1" }, current)).toBe("current");
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "h0" }, current)).toBe("stale");
    expect(aggregateDefinitionState({ id: "d0", formulaHash: "h1" }, current)).toBe("stale");
    expect(aggregateDefinitionState({ formulaHash: "h1" }, current)).toBe("stale");
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "h1" }, undefined)).toBe("stale");
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "h1" }, { id: "d1", formulaHash: null })).toBe("stale");
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "h1" }, { id: "d1", formulaHash: "" })).toBe("stale");
    expect(aggregateDefinitionState(null, current)).toBe("legacy_unverified");
    expect(aggregateDefinitionState(null, undefined)).toBe("legacy_unverified");
    expect(aggregateDefinitionState(undefined, { id: "d1", formulaHash: null })).toBe("legacy_unverified");
    expect(aggregateDefinitionState({ id: "d1", formulaHash: "" }, current)).toBe("legacy_unverified");
  });
});

describe("stok devri (SMM / ortalama stok değeri): yalnız dönem ortalaması, parasal", () => {
  const avg = (key: string, overrides: Partial<StockDenominatorConfig> = {}) =>
    config(key, { denominatorMode: "period_average", averaging: "arithmetic", snapshotMaxAgeDays: null, stockUnit: "currency", ...overrides });

  for (const key of [MFG_TURN, RETAIL_TURN]) {
    it(`${key}: descriptor yalnız dönem ortalamasına izin verir ve parasaldır`, () => {
      expect(entry(key).configurable).toMatchObject({ flowFields: ["cogs"], stockField: "inventory_value", allowedDenominatorModes: ["period_average"], currency: true });
    });
    it(`${key}: dönem sonu kesiti → mode_mismatch; ortalama → sözleşme`, () => {
      expect(resolve(key, config(key, { stockUnit: "currency" }))).toEqual({ ok: false, issue: "mode_mismatch" });
      const r = resolve(key, avg(key));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.contract.currencyField).toBe("currency");
      expect(resolve(key, avg(key, { stockUnit: "adet" }))).toEqual({ ok: false, issue: "unit_mismatch" });
      expect(resolve(key, avg(key, { scopeField: "currency" }))).toEqual({ ok: false, issue: "field_conflict" });
      expect(resolve(key, null)).toEqual({ ok: false, issue: "missing" });
    });
  }

  const run = (records: AggregationRecord[], overrides: Partial<StockDenominatorConfig> = {}) =>
    aggregateKpi(contractFor(RETAIL_TURN, avg(RETAIL_TURN, { scopeField: "warehouse", ...overrides })), spec(RETAIL_TURN), records, { asOf: AS_OF, timezone: TZ }).observations[0];

  it("SMM toplanır; depo başına stok gözlemlerinin ortalaması alınır, depolar toplanır", () => {
    const o = run([
      rec("w1-a", "2026-10-01T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 100, currency: "TRY" }),
      rec("w1-b", "2026-10-31T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 200, currency: "TRY" }),
      rec("w2-a", "2026-10-15T00:00:00.000Z", { warehouse: "w2", cogs: 150, inventory_value: 50, currency: "try" }),
    ]);
    expect(o.status).toBe("complete");
    expect(o.currency).toBe("TRY");
    expect(o.measures).toEqual({ cogs: 750, inventory_value: 200 }); // (100+200)/2 + 50
    expect(o.value).toBeCloseTo(3.75, 9);
    expect(o.stock?.coverageNote).toBe("observed_points_only");
  });

  it("hiçbir kayıtta para birimi yoksa sayı üretilmez (varsayılan para birimi yok)", () => {
    const o = run([
      rec("a", "2026-10-01T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 100 }),
      rec("b", "2026-10-02T00:00:00.000Z", { warehouse: "w2", cogs: 300, inventory_value: 100 }),
    ]);
    expect(o).toMatchObject({ value: null, status: "not_calculable", currency: null });
    expect(o.exclusions).toEqual({ missing_field: 2 });
  });

  it("para birimi alanı yoksa kayıt dışlanır (tahmin yok); farklı para birimleri → hesaplanamaz", () => {
    const missing = run([
      rec("a", "2026-10-01T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 100, currency: "TRY" }),
      rec("b", "2026-10-02T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 100 }),
    ]);
    expect(missing.status).toBe("partial");
    expect(missing.exclusions).toEqual({ missing_field: 1 });
    const mixed = run([
      rec("a", "2026-10-01T00:00:00.000Z", { warehouse: "w1", cogs: 300, inventory_value: 100, currency: "TRY" }),
      rec("b", "2026-10-02T00:00:00.000Z", { warehouse: "w2", cogs: 300, inventory_value: 100, currency: "EUR" }),
    ]);
    expect(mixed).toMatchObject({ value: null, status: "not_calculable", reasons: ["incompatible_currency"] });
  });
});

describe("mağaza başı satış (net satış / aktif mağaza): kesit veya ortalama, parasal pay", () => {
  const cfg = (overrides: Partial<StockDenominatorConfig> = {}) =>
    config(SALES_STORE, { denominatorMode: "period_average", averaging: "arithmetic", snapshotMaxAgeDays: null, scopeField: "store_id", ...overrides });
  const run = (records: AggregationRecord[], overrides: Partial<StockDenominatorConfig> = {}) =>
    aggregateKpi(contractFor(SALES_STORE, cfg(overrides)), spec(SALES_STORE), records, { asOf: AS_OF, timezone: TZ }).observations[0];
  const day = (store: string, d: number, sales: number, currency: string | null = "TRY") =>
    rec(`${store}-${d}`, `2026-10-${String(d).padStart(2, "0")}T12:00:00.000Z`, { store_id: store, net_sales: sales, active_stores: 1, ...(currency ? { currency } : {}) });

  it("descriptor: iki okuma biçimi, adet kesit, parasal pay", () => {
    expect(entry(SALES_STORE).configurable).toMatchObject({ flowFields: ["net_sales"], stockField: "active_stores", stockUnit: "adet", allowedDenominatorModes: ["period_end_snapshot", "period_average"], currency: true });
    expect(resolve(SALES_STORE, cfg()).ok).toBe(true);
    expect(resolve(SALES_STORE, cfg({ denominatorMode: "period_end_snapshot", averaging: "none", snapshotMaxAgeDays: 2 })).ok).toBe(true);
  });

  it("dönem ortalaması: 2 mağaza, günlük 1'er kayıt → 600 / 2 = 300; para birimi büyük/küçük harf duyarsız", () => {
    const o = run([day("s1", 1, 100), day("s1", 2, 200), day("s2", 1, 150, "try"), day("s2", 2, 150)]);
    expect(o.status).toBe("complete");
    expect(o.currency).toBe("TRY");
    expect(o.measures).toEqual({ net_sales: 600, active_stores: 2 });
    expect(o.value).toBeCloseTo(300, 9);
  });

  it("para birimi eksik kayıt dışlanır; karışık TRY/USD → sayı yok", () => {
    const missing = run([day("s1", 1, 100), day("s2", 1, 100, null)]);
    expect(missing.exclusions).toEqual({ missing_field: 1 });
    expect(missing.status).toBe("partial");
    const mixed = run([day("s1", 1, 100), day("s2", 1, 100, "USD")]);
    expect(mixed).toMatchObject({ value: null, reasons: ["incompatible_currency"] });
  });

  it("dönem sonu kesiti: 2 gün tolerans; mağazanın son kaydı eskiyse bayat", () => {
    const snap = { denominatorMode: "period_end_snapshot" as const, averaging: "none" as const, snapshotMaxAgeDays: 2 };
    const fresh = run([day("s1", 30, 100), day("s2", 30, 200)], snap);
    expect(fresh.value).toBeCloseTo(150, 9);
    const stale = run([day("s1", 30, 100), day("s2", 20, 200)], snap);
    expect(stale).toMatchObject({ value: null, reasons: ["stale_snapshot"] });
  });
});

describe("bankacılık NIM: dönem akışı / ortalama parasal bakiye (yıllıklaştırma yok)", () => {
  const cfg = (overrides: Partial<StockDenominatorConfig> = {}) =>
    config(NIM, { denominatorMode: "period_average", averaging: "arithmetic", snapshotMaxAgeDays: null, stockUnit: "currency", scopeField: "branch", ...overrides });
  const run = (records: AggregationRecord[]) =>
    aggregateKpi(contractFor(NIM, cfg()), spec(NIM), records, { asOf: AS_OF, timezone: TZ }).observations[0];

  it("descriptor alanları paket formülüyle birebir; yalnız ortalama; kesit reddedilir", () => {
    const d = entry(NIM).configurable!;
    expect([...d.flowFields, d.stockField].sort()).toEqual([...spec(NIM).requiredFields].sort());
    expect(d).toMatchObject({ allowedDenominatorModes: ["period_average"], currency: true, stockUnit: "currency" });
    expect(resolve(NIM, cfg({ denominatorMode: "period_end_snapshot", averaging: "none", snapshotMaxAgeDays: 3 }))).toEqual({ ok: false, issue: "mode_mismatch" });
    expect(entry(ROE).configurable).toBeUndefined();
  });

  it("NIM: (Σ faiz geliri − Σ faiz gideri) / şube başına ortalama varlık toplamı × 100", () => {
    const o = run([
      rec("b1-a", "2026-10-01T00:00:00.000Z", { branch: "b1", interest_income: 60, interest_expense: 20, earning_assets: 1000, currency: "TRY" }),
      rec("b1-b", "2026-10-31T00:00:00.000Z", { branch: "b1", interest_income: 60, interest_expense: 20, earning_assets: 3000, currency: "TRY" }),
      rec("b2-a", "2026-10-15T00:00:00.000Z", { branch: "b2", interest_income: 30, interest_expense: 10, earning_assets: 2000, currency: "TRY" }),
    ]);
    expect(o.measures).toEqual({ interest_income: 150, interest_expense: 50, earning_assets: 4000 });
    expect(o.value).toBeCloseTo(2.5, 9); // 100 / 4000 × 100; yıllıklaştırma yok
  });
});
