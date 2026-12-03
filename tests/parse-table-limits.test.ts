import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { clampSheetRange, parseTable, PARSE_MAX_COLS, PARSE_MAX_ROWS } from "@/lib/data/parse-table";

describe("parseTable tavanları (M2: şişirilmiş boyut / DoS)", () => {
  it("şişirilmiş !ref aralığı satır/sütun tavanına kırpılır", () => {
    const ws = XLSX.utils.aoa_to_sheet([["tarih", "deger"], ["2026-01-01", "1"]]);
    ws["!ref"] = "A1:XFD1048576"; // 16384 sütun × 1M satır bildiriliyor
    clampSheetRange(ws);
    const r = XLSX.utils.decode_range(ws["!ref"]!);
    expect(r.e.c - r.s.c + 1).toBe(PARSE_MAX_COLS);
    expect(r.e.r - r.s.r).toBe(PARSE_MAX_ROWS);
    const started = Date.now();
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: "" });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(rows[1]?.[1]).toBe("1");
  });
  it("normal xlsx değişmeden okunur", () => {
    const ws = XLSX.utils.aoa_to_sheet([["tarih", "deger"], ["2026-01-01", "1"]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "S");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const t = parseTable(buf, "", "x.xlsx");
    expect(t.headers).toEqual(["tarih", "deger"]);
    expect(t.rows).toEqual([["2026-01-01", "1"]]);
  });
  it("CSV satır tavanı uygulanır", () => {
    const csv = "a,b\n" + "1,2\n".repeat(PARSE_MAX_ROWS + 50);
    const t = parseTable(Buffer.from(csv), "text/csv", "x.csv");
    expect(t.rows.length).toBe(PARSE_MAX_ROWS);
  });
});
