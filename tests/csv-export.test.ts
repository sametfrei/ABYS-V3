import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../src/lib/csv-export";

describe("CSV dışa aktarma", () => {
  it("eksi ve ondalıklı sayılar Türkçe Excel'de sayı kalır", () => {
    expect(csvCell(-12.5, "tr")).toBe("-12,5");
    expect(csvCell(758.1750000000001, "tr")).toBe("758,175");
    expect(csvCell(-12.5, "en")).toBe("-12.5");
    expect(csvCell(0, "tr")).toBe("0");
  });

  it("formül olabilecek metni etkisizleştirir, sayı metnine ve koda dokunmaz", () => {
    expect(csvCell("=1+1", "tr")).toBe("'=1+1");
    expect(csvCell("-cmd|' /C calc'!A0", "tr")).toBe("'-cmd|' /C calc'!A0");
    expect(csvCell("@SUM(A1)", "tr")).toBe("'@SUM(A1)");
    expect(csvCell("-5", "tr")).toBe("-5");
    expect(csvCell("00123", "tr")).toBe("00123");
  });

  it("ayırıcı, tırnak ve satır sonu içeren metni tırnaklar; tarihi okunur yazar", () => {
    expect(csvCell('a;"b"', "tr")).toBe('"a;""b"""');
    expect(csvCell("a\r\nb", "tr")).toBe('"a\r\nb"');
    expect(csvCell("2026-12-14T00:00:00.000Z", "tr")).toBe("2026-12-14");
    expect(csvCell(null, "tr")).toBe("");
  });

  it("dile göre ayırıcı kullanır", () => {
    expect(toCsv([["Ad", "Tutar"], ["x", -1.5]], "tr")).toBe("\uFEFFAd;Tutar\r\nx;-1,5");
    expect(toCsv([["Ad", "Tutar"], ["x", -1.5]], "en")).toBe("\uFEFFAd,Tutar\r\nx,-1.5");
  });
});
