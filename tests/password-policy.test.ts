import { describe, expect, it } from "vitest";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  passwordSchema,
} from "@/lib/password-policy";

describe("parola politikası", () => {
  it("minimum uzunluk 8, maksimum 200'dür", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(MAX_PASSWORD_LENGTH).toBe(200);
  });

  it("boş parolayı reddeder", () => {
    expect(passwordSchema.safeParse("").success).toBe(false);
  });

  it("8 karakterden kısa parolayı reddeder", () => {
    expect(passwordSchema.safeParse("a".repeat(MIN_PASSWORD_LENGTH - 1)).success).toBe(false);
  });

  it("tam 8 karakterli parolayı kabul eder", () => {
    expect(passwordSchema.safeParse("a".repeat(MIN_PASSWORD_LENGTH)).success).toBe(true);
  });

  it("12 karakter sınırını artık zorunlu tutmaz", () => {
    // 8-11 arası parolalar yeni politikaya göre geçerli olmalı.
    for (let len = MIN_PASSWORD_LENGTH; len < 12; len++) {
      expect(passwordSchema.safeParse("a".repeat(len)).success).toBe(true);
    }
  });

  it("tam 200 karakterli parolayı kabul eder", () => {
    expect(passwordSchema.safeParse("a".repeat(MAX_PASSWORD_LENGTH)).success).toBe(true);
  });

  it("200 karakterden uzun parolayı reddeder", () => {
    expect(passwordSchema.safeParse("a".repeat(MAX_PASSWORD_LENGTH + 1)).success).toBe(false);
  });

  it("baştaki/sondaki boşlukları korur (trim yapmaz)", () => {
    const result = passwordSchema.safeParse(" abc12345 ");
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toBe(" abc12345 ");
  });

  it("hata mesajı güncel minimumu içerir", () => {
    const result = passwordSchema.safeParse("kısa");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain(String(MIN_PASSWORD_LENGTH));
    }
  });
});
