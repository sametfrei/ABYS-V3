import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { removeStaleTestDatabases } from "./global-setup";

const UUID = "0f0e0d0c-0b0a-4909-8807-060504030201";

describe("test veritabanı temizliği", () => {
  it("yalnızca deseni uyan ve sahibi ölmüş dizinleri siler; canlı süreç ve önizleme korunur", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "cleanup-root-"));
    const dead = path.join(root, `abys-kpi-test-999999-${UUID}`);
    const alive = path.join(root, `abys-kpi-test-${process.pid}-${UUID}`);
    const preview = path.join(root, "abys-evren-preview");
    const other = path.join(root, "baska-uygulama");
    for (const dir of [dead, alive, preview, other]) mkdirSync(dir);

    const removed = removeStaleTestDatabases(root, Date.now() - 60_000);
    expect(removed).toBe(1);
    expect(existsSync(dead)).toBe(false);
    expect(existsSync(alive)).toBe(true);
    expect(existsSync(preview)).toBe(true);
    expect(existsSync(other)).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it("bu çalıştırmadan önce oluşmuş ve 6 saatten yeni dizine dokunmaz", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "cleanup-root-"));
    const recent = path.join(root, `abys-users-test-999998-${UUID}`);
    mkdirSync(recent);
    // Çalıştırma "sonra" başlamış gibi: dizin bu çalıştırmaya ait değil ve yeni.
    expect(removeStaleTestDatabases(root, Date.now() + 60_000)).toBe(0);
    expect(existsSync(recent)).toBe(true);
    // 6 saat sonrası gibi değerlendirildiğinde bayat sayılır ve silinir.
    expect(removeStaleTestDatabases(root, Date.now() + 60_000, Date.now() + 7 * 60 * 60 * 1000)).toBe(1);
    rmSync(root, { recursive: true, force: true });
  });
});
