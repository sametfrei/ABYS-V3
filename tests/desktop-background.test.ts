import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const bg = require("../desktop/background.cjs") as {
  staysInBackground: (s: unknown, o: { erpConfigured: boolean; lowMemory: boolean; qa: boolean }) => boolean;
  notificationDue: (s: unknown, now: Date) => boolean;
  notificationFor: (s: unknown, now: Date) => { title: string; body: string } | null;
  redact: (t: string) => string;
};
const root = path.resolve(import.meta.dirname, "..");
const on = { erpConfigured: true, lowMemory: false, qa: false };
const NOW = new Date(2026, 11, 22, 9, 0);

describe("masaüstü arka planda çalışma", () => {
  it("ERP bağlıysa sürer; ERP yoksa, QA'da ve az bellekte (istenmedikçe) kapanır", () => {
    expect(bg.staysInBackground({}, on)).toBe(true);
    expect(bg.staysInBackground({ runInBackground: false }, on)).toBe(false);
    expect(bg.staysInBackground({}, { ...on, erpConfigured: false })).toBe(false);
    expect(bg.staysInBackground({ runInBackground: true }, { ...on, qa: true })).toBe(false);
    expect(bg.staysInBackground({}, { ...on, lowMemory: true })).toBe(false);
    expect(bg.staysInBackground({ runInBackground: true }, { ...on, lowMemory: true })).toBe(true);
  });

  it("günde bir kez, gündüz ve kapatılmadıysa bildirir", () => {
    expect(bg.notificationDue({}, NOW)).toBe(true);
    expect(bg.notificationDue({ lastNotificationDay: "2026-12-22" }, NOW)).toBe(false);
    expect(bg.notificationDue({ lastNotificationDay: "2026-12-21" }, NOW)).toBe(true);
    expect(bg.notificationDue({ dailyNotification: false }, NOW)).toBe(false);
    expect(bg.notificationDue({}, new Date(2026, 11, 22, 3, 0))).toBe(false);
  });

  it("bildirim tutar içermez; veri kesildiyse önce onu söyler", () => {
    const summary = { ready: true, asOf: "2026-12-21", counts: { below_cost: 3, stockout: 0, margin_squeeze: 2 }, sync: { lastSuccessAt: NOW.toISOString() } };
    const text = bg.notificationFor(summary, NOW)!;
    expect(text.body).toBe("3 ürün zararına satılıyor, 2 üründe zam yansımamış. Görmek için tıklayın.");
    expect(JSON.stringify(text)).not.toMatch(/TL|₺/);
    expect(bg.notificationFor({ ...summary, sync: { lastSuccessAt: new Date(NOW.getTime() - 30 * 3_600_000).toISOString() } }, NOW)!.title).toContain("veri gelmiyor");
    expect(bg.notificationFor({ ready: false }, NOW)).toBeNull();
    expect(bg.notificationFor({ ready: true, asOf: null, counts: null }, NOW)).toBeNull();
  });

  it("tanı dosyasında parola, anahtar, e-posta ve kullanıcı adı kalmaz", () => {
    const out = bg.redact(`Server=x;User Id=abys_okuma;Password={Gizli;1};\n"token":"${"a".repeat(64)}"\nBearer abc.def patron@dukkan.com C:\\Users\\Ahmet\\AppData`);
    for (const secret of ["abys_okuma", "Gizli", "aaaa", "abc.def", "patron@", "Ahmet"]) expect(out, secret).not.toContain(secret);
    expect(out).toContain("Server=x");
  });

  it("paketlenir; dialoglar kapalı pencereye bağlanmaz; açılışta kendiliğinden başlatma sorulmadan açılmaz", () => {
    const main = readFileSync(path.join(root, "desktop/main.cjs"), "utf8");
    expect(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).build.files).toContain("desktop/background.cjs");
    expect(main).not.toMatch(/dialog\.show\w+\(mainWindow/);
    expect(main.match(/setStartWithWindows\(/g)).toHaveLength(3);
  });
});
