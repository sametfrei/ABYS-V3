import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";

/**
 * Kalan API hata istisnalarının kapatılması:
 * - Bilinen sunucu mesajları (alan/doğrulama, zod özel mesajları) katalogdan TR/EN.
 * - Bilinmeyen/altyapı hataları istemciye ham gitmez; sabit yerelleştirilmiş yedek.
 * - Zod yerleşik mesajları istek diline göre.
 * - Statik envanter: yeni ham `err.message` sızıntısı veya katalog dışı mesaj testi kırar.
 */

const state = vi.hoisted(() => ({
  cookies: {} as Record<string, string>,
  session: null as null | { role: string; orgId: string; userId: string; displayName: string },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name in state.cookies ? { value: state.cookies[name] } : undefined) }),
}));
vi.mock("@/lib/auth/core", () => ({ SESSION_COOKIE: "abys_session", getSession: async () => state.session }));

import { localizedServerText, publicErrorText } from "../src/lib/api-i18n";
import { localizeServerMessage, serverMessageTemplates } from "../src/lib/server-messages";
import { parseBody } from "../src/lib/validation";
import { AiGateError } from "../src/lib/ai/gate";
import { SsrfError } from "../src/lib/net/ssrf";
import { POST as optimizationPOST } from "../src/app/api/optimization/route";
import { POST as evaluatePOST } from "../src/app/api/decision-options/evaluate/route";
import { streamedJsonResponse } from "../src/lib/ai/stream-route";

const ROOT = path.resolve(__dirname, "..");
const TR_CHARS = /[çğışöüÇĞİŞÖÜ]/;
const CEO = { role: "ceo", orgId: "org-a", userId: "u1", displayName: "C" };

beforeEach(() => {
  state.cookies = {};
  state.session = null;
});

async function errorOf(res: Response) {
  return ((await res.json()) as { error: string }).error;
}

describe("publicErrorText", () => {
  it("bilinen alan mesajı: TR aynen, EN çeviri; parametre değeri korunur", async () => {
    const err = new Error("Aksiyon 'Açık' durumundan 'Tamamlandı' durumuna geçemez.");
    expect(await publicErrorText(err, "api.err.actionUpdateFailed")).toBe(err.message);
    state.cookies = { abys_lang: "en" };
    expect(await publicErrorText(err, "api.err.actionUpdateFailed")).toBe("The action cannot move from 'Açık' to 'Tamamlandı'.");
  });

  it("bilinmeyen/altyapı hatası istemciye gitmez: SQL, yığın, yol, sır yok", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const leaky = new Error('relation "users" does not exist at /srv/app/node_modules/pg/lib.js password=hunter2');
    const tr = await publicErrorText(leaky, "api.err.fileParseFailed");
    expect(tr).toBe("Dosya ayrıştırılamadı.");
    state.cookies = { abys_lang: "en" };
    const en = await publicErrorText(leaky, "api.err.fileParseFailed");
    expect(en).toBe("The file could not be parsed.");
    for (const text of [tr, en]) expect(text).not.toMatch(/relation|users|node_modules|hunter2|\/srv/);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("İngilizce kaynaklı repo mesajı: TR varsayılan çevrilir, EN aynen; alan adı çevrilmez", async () => {
    const err = new Error("sourceUrl is required and must be at most 500 characters.");
    expect(await publicErrorText(err, "api.err.externalContextIngestFailed")).toBe("sourceUrl gerekli ve en fazla 500 karakter olmalı.");
    state.cookies = { abys_lang: "en" };
    expect(await publicErrorText(err, "api.err.externalContextIngestFailed")).toBe(err.message);
    state.cookies = { abys_lang: "??" };
    expect(await publicErrorText(new Error("Report title must be between 1 and 200 characters."), "api.err.reportSaveFailed"))
      .toBe("Rapor başlığı 1 ile 200 karakter arasında olmalı.");
  });

  it("Error olmayan fırlatma ve geçersiz çerez → TR yedek", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.cookies = { abys_lang: "de" };
    expect(await publicErrorText("boom", "api.err.unknown")).toBe("Bilinmeyen hata.");
    spy.mockRestore();
  });

  it("AI kapısı ve SSRF metinleri bilinen mesajdır; sağlayıcı ham hatası yedeğe düşer", async () => {
    state.cookies = { abys_lang: "en" };
    expect(await publicErrorText(new AiGateError("budget_calls", "Kurumun 24 saatlik AI çağrı bütçesi doldu (200)."), "api.err.aiProviderFailed"))
      .toBe("The organization's 24-hour AI call budget is used up (200).");
    expect(await publicErrorText(new SsrfError(), "api.err.requestFailed")).toBe("Access to internal network targets was denied (SSRF protection).");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await publicErrorText(new Error("upstream 500: {\"error\":\"internal\",\"key\":\"sk-live\"}"), "api.err.aiProviderFailed"))
      .toBe("The AI provider could not produce a response; try again later.");
    spy.mockRestore();
  });

  it("iç içe değer: liste ve 'alan: mesaj' parçaları çevrilir, kullanıcı değeri kalır", async () => {
    state.cookies = { abys_lang: "en" };
    expect(await localizedServerText("Geçersiz allowedRoles: Tanımsız rol. Geçerli roller: ceo, auditor"))
      .toBe("Invalid allowedRoles: Undefined role. Valid roles: ceo, auditor");
    expect(await localizedServerText("katalogda olmayan kullanıcı metni")).toBe("katalogda olmayan kullanıcı metni");
    expect(localizeServerMessage("Skor sayısal olmalı.", "en")).toBe("Score must be numeric.");
  });
});

describe("NDJSON AI akışı hata kapsülü", () => {
  async function streamError(work: () => Promise<unknown>) {
    const text = await streamedJsonResponse(work).text();
    const last = text.trim().split("\n").map((l) => JSON.parse(l) as { type: string; error?: string }).pop()!;
    expect(last.type).toBe("error");
    return last.error!;
  }

  it("sağlayıcı ham hatası sızmaz (TR/EN); AI kapısı mesajı çevrilir", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const leak = () => Promise.reject(new Error("401 Unauthorized: invalid x-api-key sk-test-123 at /opt/app"));
    expect(await streamError(leak)).toBe("AI sağlayıcısı yanıt üretemedi; daha sonra tekrar deneyin.");
    state.cookies = { abys_lang: "en" };
    const en = await streamError(leak);
    expect(en).toBe("The AI provider could not produce a response; try again later.");
    expect(en).not.toMatch(/sk-test|x-api-key|\/opt/);
    expect(await streamError(() => Promise.reject(new AiGateError("concurrency", "AI kapasitesi dolu (eşzamanlı en fazla 2). Lütfen birazdan tekrar deneyin."))))
      .toBe("AI capacity is full (at most 2 concurrent). Please try again shortly.");
    spy.mockRestore();
  });
});

describe("parseBody zod mesajları", () => {
  const schema = z.object({
    n: z.number(),
    currency: z.string().regex(/^[A-Z]{3}$/, "Para birimi üç büyük harfli ISO kodu olmalı."),
  });
  const req = (cookie?: string) =>
    new NextRequest("http://x/", { method: "POST", body: '{"n":"x","currency":"try"}', headers: cookie ? { cookie } : {} });

  it("yerleşik + özel mesaj TR; alan yolları korunur; 400", async () => {
    const r = await parseBody(req(), schema);
    if (r.ok) throw new Error("beklenmedik");
    expect(r.response.status).toBe(400);
    const text = await errorOf(r.response);
    expect(text).toMatch(/^Geçersiz girdi: n: Geçersiz değer: beklenen number/);
    expect(text).toContain("currency: Para birimi üç büyük harfli ISO kodu olmalı.");
  });

  it("yerleşik + özel mesaj EN; geçersiz çerez TR", async () => {
    const r = await parseBody(req("abys_lang=en"), schema);
    if (r.ok) throw new Error("beklenmedik");
    const text = await errorOf(r.response);
    expect(text).toMatch(/^Invalid input: n: Invalid input: expected number/);
    expect(text).toContain("currency: Currency must be a three-letter uppercase ISO code.");
    expect(text).not.toMatch(TR_CHARS);
    const bad = await parseBody(req("abys_lang=zz"), schema);
    if (bad.ok) throw new Error("beklenmedik");
    expect(await errorOf(bad.response)).toMatch(/^Geçersiz girdi: /);
  });
});

describe("temsilci rotalar (tipli doğrulama hataları)", () => {
  it("optimizasyon doğrulayıcısı 400: TR/EN, gövde biçimi { error }", async () => {
    state.session = CEO;
    const body = JSON.stringify({ resources: [{ id: "r", label: "R", capacity: 10 }], options: [] });
    const call = () => optimizationPOST(new NextRequest("http://x/api/optimization", { method: "POST", body }));
    const tr = await call();
    expect(tr.status).toBe(400);
    const trJson = (await tr.json()) as Record<string, unknown>;
    expect(Object.keys(trJson)).toEqual(["error"]);
    expect(trJson.error).toMatch(/^(En az bir tahsis seçeneği gerekir\.|Geçersiz girdi: )/);
    state.cookies = { abys_lang: "en" };
    const en = await call();
    expect(en.status).toBe(400);
    expect(await errorOf(en)).not.toMatch(TR_CHARS);
  });

  it("karar seçenekleri girdi sorunları: yol korunur, mesaj TR/EN", async () => {
    state.session = CEO;
    const body = JSON.stringify({
      criteria: [{ id: "c", label: "C", weight: 1, direction: "max" }],
      options: [{ id: "a", label: "A", scores: { c: 1 } }],
    });
    const call = () => evaluatePOST(new NextRequest("http://x/api/decision-options/evaluate", { method: "POST", body }));
    const tr = await call();
    expect(tr.status).toBe(400);
    const trText = await errorOf(tr);
    state.cookies = { abys_lang: "en" };
    const en = await call();
    expect(en.status).toBe(400);
    const enText = await errorOf(en);
    if (trText.includes("En az iki seçenek gerekir.")) {
      expect(trText).toContain("options: En az iki seçenek gerekir.");
      expect(enText).toContain("options: At least two options are required.");
    }
    expect(enText).not.toMatch(TR_CHARS);
  });
});

// ── Statik envanter ───────────────────────────────────────────────────────────

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}

const LIT = /("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)/g;

/** Şablon değişkenlerini örnek değerle doldurur: `${x}` → "X". */
function sample(lit: string): string {
  const body = lit.slice(1, -1);
  return (lit.startsWith('"') ? body.replace(/\\"/g, '"') : body).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "X");
}

describe("katalog bütünlüğü", () => {
  /** İstemciye ulaşan mesaj üreten modüller: fırlatma ve zod mesajları katalogda olmalı. */
  const MODULES = [
    "src/lib/data/parse-table.ts", "src/lib/connectors/file-adapter.ts", "src/lib/documents/extract.ts",
    "src/lib/optimization.ts", "src/lib/digital-twin-comparison.ts", "src/lib/db/repos/decision-signals.ts",
    "src/lib/db/repos/actions.ts", "src/lib/db/repos/execution-intents.ts", "src/lib/db/repos/kpi-outcomes.ts",
    "src/lib/db/repos/sector-intel.ts", "src/lib/db/repos/business-context.ts", "src/lib/db/repos/canonical-records.ts",
    "src/lib/db/repos/data-quality.ts", "src/lib/db/repos/decision-lifecycle.ts", "src/lib/db/repos/connectors.ts",
    "src/lib/net/ssrf.ts", "src/lib/ai/gate.ts", "src/lib/decision-options.ts", "src/lib/data/kpi-column-mapping.ts",
    "src/lib/data/route-schemas.ts", "src/lib/validation.ts",
  ];

  function messagesOf(file: string): string[] {
    const src = readFileSync(path.join(ROOT, file), "utf8");
    const spans: string[] = [];
    for (const m of src.matchAll(/throw new \w+\((?:[^;]|;(?!\s*\n))*?\);/g)) spans.push(m[0]);
    for (const m of src.matchAll(/super\(("(?:[^"\\]|\\.)*")/g)) spans.push(m[0]);
    for (const m of src.matchAll(/constructor\([^)]*message = ("(?:[^"\\]|\\.)*")/g)) spans.push(m[1]);
    for (const m of src.matchAll(/\b(?:message|error):\s*("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)/g)) spans.push(m[1]);
    for (const m of src.matchAll(/reject\("\w+",\s*("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)/g)) spans.push(m[1]);
    // zod: .min(1, "…"), .max(n, `…`), .regex(re, "…"), .int("…"), .email("…"), z.enum(X, "…"), .refine(fn, "…")
    for (const m of src.matchAll(/\.(?:min|max|regex|int|email|refine)\((?:[^()]|\([^()]*\))*?,?\s*("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)\s*\)/g)) spans.push(m[1]);
    for (const m of src.matchAll(/z\.enum\([^,]+,\s*("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)\)/g)) spans.push(m[1]);
    const out = new Set<string>();
    for (const span of spans) {
      // Birleştirilmiş (`…` + "…") mesajlar tek metin olarak örneklenir.
      const joined = span.replace(/(["`])\s*\+\s*\n?\s*(["`])/g, "");
      for (const m of joined.matchAll(LIT)) {
        if (TR_CHARS.test(m[1])) out.add(sample(m[1]));
      }
    }
    return [...out];
  }

  it("her Türkçe sunucu mesajı katalogda; EN metni Türkçe karakter içermez", () => {
    const missing: string[] = [];
    let checked = 0;
    for (const file of MODULES) {
      for (const message of messagesOf(file)) {
        checked += 1;
        const en = localizeServerMessage(message, "en");
        if (en === null) missing.push(`${file}: ${message}`);
        else if (TR_CHARS.test(en.replace(/X/g, ""))) missing.push(`${file} (EN Türkçe): ${en}`);
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(120);
  });

  it("İngilizce kaynaklı repo mesajları katalogda (TR karşılığı var)", () => {
    const EN_MODULES = ["src/lib/db/repos/data.ts", "src/lib/db/repos/external-context.ts", "src/lib/db/repos/kpi-registry.ts", "src/lib/db/repos/reports.ts"];
    const missing: string[] = [];
    let checked = 0;
    for (const file of EN_MODULES) {
      const src = readFileSync(path.join(ROOT, file), "utf8");
      for (const m of src.matchAll(/throw new Error\(("(?:[^"\\]|\\.)*"|`(?:[^`$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*`)\)/g)) {
        checked += 1;
        const message = sample(m[1]);
        const tr = localizeServerMessage(message, "tr");
        if (tr === null || tr === message) missing.push(`${file}: ${message}`);
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(25);
  });

  it("katalogda yinelenen Türkçe şablon yok; her EN şablonu aynı yer tutucuları taşır", () => {
    const templates = serverMessageTemplates();
    expect(new Set(templates).size).toBe(templates.length);
    for (const tr of templates) {
      const en = localizeServerMessage(tr.replace(/\{(\d+)\}/g, "V$1"), "en");
      expect(en, tr).not.toBeNull();
      for (const ph of tr.match(/\{\d+\}/g) ?? []) expect(en, tr).toContain(`V${ph.slice(1, -1)}`);
    }
  });
});

describe("statik envanter: ham hata sızıntısı", () => {
  const files = walk(path.join(ROOT, "src/app/api"));
  const rel = (file: string) => path.relative(ROOT, file);

  /**
   * Gerekçeli istisnalar: her biri dosyada kanıtla doğrulanır (yalnızca yorum değil).
   * - `evidence`: dosyada bulunması zorunlu kalıp (imza doğrulaması, API anahtarı, maskeleme, izin kapısı).
   */
  const EXCEPTIONS: Array<{ file: string; value: RegExp; evidence: RegExp[]; why: string }> = [
    {
      file: "src/app/api/webhook/[orgId]/route.ts",
      value: /^verdict\.message$/,
      evidence: [/verifyWebhookSignature|verifyWebhook/, /reason: verdict\.reason/],
      why: "imzalı makineden makineye webhook; kararlı sözleşme `reason` kodu, metin sunucu sabiti",
    },
    {
      file: "src/app/api/integrations/bitrix24/events/route.ts",
      value: /^parsed\.message$/,
      evidence: [/verifyBitrix|application_token|BITRIX24_/],
      why: "Bitrix24 sunucusunun çağırdığı olay webhook'u; dil çerezi yok, doğrulama mesajı",
    },
    {
      file: "src/app/api/integration/events/route.ts",
      value: /^eventResult\.error\.issues\[0\]\?\.message \?\? "geçersiz olay"$/,
      evidence: [/authenticateApiKey\(req\)/],
      why: "API anahtarlı entegrasyon ağ geçidi: olay başına şema gerekçesi (makine sözleşmesi)",
    },
    {
      file: "src/app/api/connectors/[id]/sync/route.ts",
      value: /^message$/,
      evidence: [/hasPermission\(session\.role, "ingest_data"\)/, /sanitizeDiagnosticText\(err\.message\)/],
      why: "data_admin'e maskeli, tek satır, sınırlı çalıştırma teşhisi",
    },
    {
      file: "src/app/api/connectors/[id]/import/route.ts",
      value: /^message$/,
      evidence: [/hasPermission\(session\.role, "ingest_data"\)/, /sanitizeDiagnosticText\(err\.message\)/],
      why: "data_admin'e maskeli, tek satır, sınırlı çalıştırma teşhisi",
    },
    {
      file: "src/app/api/operations/ai-test/route.ts",
      value: /^message$/,
      evidence: [/hasPermission\(session\.role, "manage_users"\) && error instanceof Error/, /sanitizeDiagnosticText\(/],
      why: "yalnızca kurulum yöneticisine maskeli teşhis; diğer rollere sabit metin",
    },
    {
      file: "src/app/api/integrations/bitrix24/test/route.ts",
      value: /^result\.message$/,
      evidence: [/recordAuditEvent\(/, /publicBitrixMessage\(result\.message/],
      why: "denetim kaydı (yanıt değil): kaynakta safeBitrixErrorMessage ile katalog metni; yanıt yerelleştirilir",
    },
    {
      file: "src/app/api/integrations/bitrix24/sync/route.ts",
      value: /^err\.message$/,
      evidence: [/quarantineIssue\(/, /safeBitrixErrorMessage|knownDetail/],
      why: "karantina kalıcılığı (yanıt değil): kaynakta katalog metni veya 'bilinmeyen hata'",
    },
  ];

  /** Değer güvenli sarmalayıcıdan geçiyorsa (yerelleştirme/katalog/maskeleme) sızıntı sayılmaz. */
  const SAFE_WRAPPER = /^(await\s+)?\(?\s*(?:await\s+)?(publicErrorText|localizedServerText|publicBitrixMessage|sanitizeDiagnosticText|apiErrorText|rateLimitText|t)\(/;
  const PROP = /\b(error|lastError|lastErrorMessage|reason|detail|details|message|issue)\s*:\s*([^,\n}]+(?:\([^)\n]*\))?)/g;
  const RAW = /\.message\b|^\s*(message|msg)\s*$|instanceof Error/;

  it("yanıt özelliklerinde (error/lastError/reason/detail/message/issue) ham hata metni yok — istisnalar kanıtlı", () => {
    const offenders: string[] = [];
    const seen = new Set<string>();
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(PROP)) {
        const value = m[2].trim();
        if (!RAW.test(value) || SAFE_WRAPPER.test(value)) continue;
        if (/^["`]/.test(value)) continue; // sabit metin: diğer test kapsar
        const exception = EXCEPTIONS.find((e) => e.file === rel(file) && e.value.test(value));
        if (!exception) {
          offenders.push(`${rel(file)}: ${m[1]}: ${value.slice(0, 80)}`);
          continue;
        }
        seen.add(exception.file + exception.value.source);
        for (const evidence of exception.evidence) {
          if (!evidence.test(src)) offenders.push(`${rel(file)}: istisna kanıtı eksik ${evidence} (${exception.why})`);
        }
      }
    }
    expect(offenders).toEqual([]);
    // Ölü istisna kalmaz: listedeki her istisna gerçekten kullanılıyor.
    expect(EXCEPTIONS.filter((e) => !seen.has(e.file + e.value.source)).map((e) => e.file)).toEqual([]);
  });

  it("rotalarda `X instanceof Error ? X.message` yalnızca maskeleme/karşılaştırma/günlük bağlamında", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/(\w+) instanceof Error\s*\?\s*(?:sanitizeDiagnosticText\()?\1\.message/g)) {
        const line = src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index));
        if (/sanitizeDiagnosticText\(/.test(line)) continue;
        // integration/events: ham metin yalnızca duplicate sınıflandırmasında (yanıta gitmez)
        if (rel(file) === "src/app/api/integration/events/route.ts" && /const msg =/.test(line) && /msg\.includes\("duplicate key"\)/.test(src)) continue;
        offenders.push(`${rel(file)}: ${line.trim().slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("rotalarda ve sunucu yardımcılarında ham hata nesnesi/mesajı günlüğe yazılmaz", () => {
    const offenders: string[] = [];
    const scan = [...files, ...walk(path.join(ROOT, "src/lib"))];
    for (const file of scan) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/console\.(error|warn|log|info)\(([^;]*)\);/g)) {
        const args = m[2];
        if (/,\s*(err|error|e|cause)\s*$/.test(args) || /\.(message|stack)\b/.test(args)) {
          offenders.push(`${rel(file)}: ${m[0].slice(0, 90)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("rotalarda yanıt gövdesine giden sabit Türkçe düz metin Response yok", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/new Response\(\s*("(?:[^"\\]|\\.)*"|`[^`]*`)/g)) {
        if (TR_CHARS.test(m[1])) offenders.push(`${path.relative(ROOT, file)}: ${m[1].slice(0, 50)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
