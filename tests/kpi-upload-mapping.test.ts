import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyKpiMapping,
  parseFlexibleDate,
  parseLocaleNumber,
  suggestKpiMapping,
  validateMapping,
} from "../src/lib/data/kpi-column-mapping";
import { parseTable } from "../src/lib/data/parse-table";

function load(name: string) {
  const buf = readFileSync(path.join(__dirname, "fixtures", "kpi", name));
  const t = parseTable(buf, "text/csv", name);
  const rows = t.rows.map((cells) => Object.fromEntries(t.headers.map((h, i) => [h, cells[i] === "" ? null : cells[i]])));
  return { headers: t.headers, rows };
}

describe("parseLocaleNumber", () => {
  it.each([
    ["1.234,56", "auto", 1234.56],
    ["1,234.56", "auto", 1234.56],
    ["90,5", "auto", 90.5],
    ["1.234.567,89", "auto", 1234567.89],
    ["1.234", "tr", 1234],
    ["1,234", "en", 1234],
    ["%12,5", "auto", 12.5],
    ["₺1.200", "tr", 1200],
    ["(500)", "auto", -500],
    ["-3,5", "auto", -3.5],
  ] as const)("%s (%s) -> %s", (raw, fmt, expected) => {
    expect(parseLocaleNumber(raw, fmt)).toBeCloseTo(expected, 6);
  });
  it.each(["abc", "=1+1", "1.2.3,4,5", "12,34,56", "", "1e5", "--5", "1..2"])("rejects %j", (raw) => {
    expect(parseLocaleNumber(raw)).toBeNull();
  });
});

describe("parseFlexibleDate", () => {
  it("accepts ISO, TR day-first and year-month", () => {
    expect(parseFlexibleDate("2026-03-05")).toBe("2026-03-05T00:00:00.000Z");
    expect(parseFlexibleDate("05.03.2026")).toBe("2026-03-05T00:00:00.000Z");
    expect(parseFlexibleDate("05/03/2026")).toBe("2026-03-05T00:00:00.000Z");
    expect(parseFlexibleDate("2026-03")).toBe("2026-03-01T00:00:00.000Z");
    expect(parseFlexibleDate("2026-03-05 14:30")).toBe("2026-03-05T14:30:00.000Z");
  });
  it("rejects impossible or ambiguous dates", () => {
    for (const bad of ["31.02.2026", "2026-13-01", "05.03.26", "yarın", "", "2026-02-30"]) {
      expect(parseFlexibleDate(bad)).toBeNull();
    }
  });
});

describe("applyKpiMapping", () => {
  it("long TR fixture", () => {
    const { headers, rows } = load("verim-long-tr.csv");
    const mapping = suggestKpiMapping(headers, rows)!;
    expect(mapping).toMatchObject({ format: "long", dateColumn: "Tarih", labelColumn: "KPI", valueColumn: "Değer" });
    expect(validateMapping(mapping, headers)).toBeNull();
    const r = applyKpiMapping(rows, mapping);
    expect(r.errors).toEqual([]);
    expect(r.entries).toHaveLength(12);
    expect(r.entries[0]).toMatchObject({ label: "İlk geçiş verimi", value: 90.5, row: 2 });
    expect(r.entries[11].value).toBeCloseTo(1234567.89, 2);
  });
  it("wide EN fixture skips empty cells", () => {
    const { headers, rows } = load("wide-en.csv");
    const mapping = suggestKpiMapping(headers, rows)!;
    expect(mapping.format).toBe("wide");
    const r = applyKpiMapping(rows, { ...mapping, numberFormat: "en" });
    expect(r.errors).toEqual([]);
    expect(r.entries).toHaveLength(5);
    expect(r.skippedEmpty).toBe(1);
    expect(r.entries[0].value).toBe(1200.5);
  });
  it("reports row numbers for bad date, number and formula label", () => {
    const { headers, rows } = load("bad-rows.csv");
    const r = applyKpiMapping(rows, suggestKpiMapping(headers, rows)!);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5]);
    expect(r.errors[2].message).toMatch(/formül/);
  });
  it("rejects formula-like wide headers", () => {
    const r = applyKpiMapping([{ d: "2026-01-01", "=cmd": "1" }], { format: "wide", dateColumn: "d", valueColumns: ["=cmd"] });
    expect(r.errors).toHaveLength(1);
    expect(r.entries).toHaveLength(0);
  });
});
