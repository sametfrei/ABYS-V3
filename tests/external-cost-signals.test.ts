import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildExternalCostSignals, type PriceObservation } from "../src/lib/intelligence/external-cost-signals";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ext-cost-${process.pid}-${randomUUID()}`);

const NOW = Date.UTC(2026, 11, 20);

function obs(seriesId: string, commodity: string, period: string, value: number, extra: Partial<PriceObservation> = {}, category = "commodity_price"): PriceObservation {
  return {
    provider: "pink_sheet",
    sourceName: "World Bank Pink Sheet",
    sourceUri: "https://www.worldbank.org/en/research/commodity-markets",
    attributionText: "The World Bank",
    observedAt: `${period}-28T00:00:00.000Z`,
    payload: {
      kind: "signal",
      seriesId,
      signal: { category, commodities: [commodity], impactNote: `${seriesId} etiketi: açıklama`, metric: { value, unit: "$/bbl", period, changePct: 5 } },
    },
    ...extra,
  };
}

describe("dış maliyet uyarıları (saf)", () => {
  it("aylık ve 3 aylık değişimi saklı dönemlerden hesaplar, kritik girdiyi öne alır", () => {
    const list = [
      obs("oil", "crude_oil", "2026-08", 80), obs("oil", "crude_oil", "2026-10", 90), obs("oil", "crude_oil", "2026-11", 100),
      obs("tea", "tea", "2026-10", 3), obs("tea", "tea", "2026-11", 3.03),
    ];
    const { signals, inputsConfigured } = buildExternalCostSignals(list, { inputs: ["TEA"], now: NOW });
    expect(inputsConfigured).toBe(true);
    expect(signals.map((s) => s.seriesKey)).toEqual(["pink_sheet:tea", "pink_sheet:oil"]);
    const oil = signals[1];
    expect(oil.latest).toEqual({ period: "2026-11", value: 100 });
    expect(oil.monthlyChangePct).toBe(11.1);
    expect(oil.threeMonthChangePct).toBe(25);
    expect(oil.direction).toBe("up");
    expect(oil.label).toBe("oil etiketi");
    expect(signals[0].matchedInputs).toEqual(["tea"]);
    expect(signals[0].direction).toBe("flat");
  });

  it("önceki ay saklı değilse sağlayıcının aylık değişimini kullanır; 3 ay hesaplanmaz", () => {
    const { signals } = buildExternalCostSignals([obs("oil", "crude_oil", "2026-11", 100)], { now: NOW });
    expect(signals[0].monthlyChangePct).toBe(5);
    expect(signals[0].threeMonthChangePct).toBeNull();
  });

  it("aynı dönemin revizyonunda en son gözlemi alır; fiyat dışı ve bozuk gözlemleri atlar", () => {
    const revised = obs("oil", "crude_oil", "2026-11", 104, { observedAt: "2026-12-05T00:00:00.000Z" });
    const news = obs("x", "x", "2026-11", 1, {}, "conflict");
    const broken = obs("y", "y", "2026-11", Number.NaN);
    const { signals } = buildExternalCostSignals([obs("oil", "crude_oil", "2026-11", 100), revised, news, broken], { now: NOW });
    expect(signals).toHaveLength(1);
    expect(signals[0].latest.value).toBe(104);
  });

  it("100 günden eski son dönemi 'eski' işaretler ve sona alır", () => {
    const { signals } = buildExternalCostSignals([obs("old", "maize", "2026-05", 10), obs("oil", "crude_oil", "2026-11", 100)], { now: NOW });
    expect(signals.map((s) => [s.seriesKey, s.stale])).toEqual([["pink_sheet:oil", false], ["pink_sheet:old", true]]);
  });
});

describe("dış maliyet uyarıları (veritabanı)", () => {
  const ORG = "org-ext-cost";
  const OTHER = "org-ext-cost-other";
  beforeAll(async () => {
    const { migrate, getDb } = await import("../src/lib/db/client");
    await migrate();
    const db = getDb();
    for (const id of [ORG, OTHER]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [id]);
      await db.query(
        `INSERT INTO external_context_sources (id, org_id, provider, category, name, source_uri, license_id, attribution_text, access_mode, created_by_id, created_by_name)
         VALUES ($1, $2, 'pink_sheet', 'industry', 'World Bank Pink Sheet', 'https://www.worldbank.org/x', 'CC-BY-4.0', 'The World Bank', 'api', 'sys', 'sys')`,
        [`src-${id}`, id]
      );
    }
    const insert = (id: string, org: string, period: string, value: number) =>
      db.query(
        `INSERT INTO external_context_observations (id, org_id, source_id, external_id, topic, geography, summary, published_at, observed_at, relevance_score, confidence, source_uri, attribution_text, license_id, payload, content_hash)
         VALUES ($1, $2, $3, $1, 'Ham petrol', 'Küresel', 'özet', now(), $4, 0.5, 0.9, 'https://www.worldbank.org/x', 'The World Bank', 'CC-BY-4.0', $5::jsonb, $1)`,
        [id, org, `src-${org}`, new Date(Date.now() - 86_400_000).toISOString(), JSON.stringify(obs("oil", "crude_oil", period, value).payload)]
      );
    await insert("o1", ORG, "2026-10", 90);
    await insert("o2", ORG, "2026-11", 99);
    await insert("x1", OTHER, "2026-11", 500);
  });

  it("yalnızca kendi kurumunun fiyat gözlemlerini okur", async () => {
    const { loadExternalCostSignals } = await import("../src/lib/db/repos/external-cost-signals");
    const { signals } = await loadExternalCostSignals(ORG, NOW);
    expect(signals).toHaveLength(1);
    expect(signals[0].latest.value).toBe(99);
    expect(signals[0].monthlyChangePct).toBe(10);
  });
});
