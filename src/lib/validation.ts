import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { ZodType } from "zod";
import { apiErrorText, resolveServerLocale } from "@/lib/api-i18n";
import { t } from "@/lib/i18n";
import { localizeServerMessage } from "@/lib/server-messages";
import { en as zodEn, tr as zodTr } from "zod/v4/locales";

const ZOD_LOCALE_ERROR = { tr: zodTr().localeError, en: zodEn().localeError } as const;

/**
 * Merkezi girdi doğrulama yardımcısı. JSON ayrıştırma hatası ve şema
 * ihlali için 400 + Türkçe mesajla NextResponse döner; geçerli istekte
 * ayrıştırılmış veriyi verir.
 */
export async function parseBody<T>(
  req: NextRequest,
  schema: ZodType<T>,
  options: { maxBytes?: number } = {}
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  if (options.maxBytes !== undefined) {
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > options.maxBytes) {
      return {
        ok: false,
        response: NextResponse.json({ error: await apiErrorText("api.err.requestBodyTooLarge", undefined, req) }, { status: 413 }),
      };
    }
  }

  let json: unknown;
  try {
    if (options.maxBytes !== undefined) {
      const text = await req.text();
      if (Buffer.byteLength(text, "utf8") > options.maxBytes) {
        return {
          ok: false,
          response: NextResponse.json({ error: await apiErrorText("api.err.requestBodyTooLarge", undefined, req) }, { status: 413 }),
        };
      }
      json = JSON.parse(text);
    } else {
      json = await req.json();
    }
  } catch {
    return { ok: false, response: NextResponse.json({ error: await apiErrorText("api.err.invalidRequestBody", undefined, req) }, { status: 400 }) };
  }

  const locale = await resolveServerLocale(req);
  // Yerleşik zod mesajları istek diline göre; şemadaki özel mesajlar önceliklidir ve katalogdan çevrilir.
  const result = schema.safeParse(json, { error: ZOD_LOCALE_ERROR[locale] });
  if (!result.success) {
    // Alan yolu ve şema mesajı (zod) değer olarak taşınır; önek ve "gövde" yer tutucusu yerelleşir.
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || t(locale, "api.err.bodyPathPlaceholder")}: ${localizeServerMessage(issue.message, locale) ?? issue.message}`)
      .join("; ");
    return {
      ok: false,
      response: NextResponse.json({ error: t(locale, "api.err.invalidInput", { value: message }) }, { status: 400 }),
    };
  }

  return { ok: true, data: result.data };
}

const MAX_ID_REF_LEN = 200;
const MAX_EVENT_DATA_BYTES = 32_000;

const idRefSchema = z
  .union([z.string(), z.number()])
  .refine((v) => v.toString().length <= MAX_ID_REF_LEN, {
    message: `en fazla ${MAX_ID_REF_LEN} karakter olmalı`,
  })
  .optional();

/**
 * Integration Gateway olay sözleşmesi (POST /api/integration/events).
 * Toplu gönderimde tek olay bu şemayı ihlal ederse yalnızca o olay
 * rejectedDetail'e düşer — batch'in geri kalanı işlenmeye devam eder,
 * bu yüzden route bu şemayı istek gövdesi genelinde değil, olay başına
 * (safeParse) uygular.
 */
export const integrationEventSchema = z
  .object({
    id: idRefSchema,
    event_type: z
      .string()
      .trim()
      .min(1, "event_type gerekli")
      .max(100, "event_type en fazla 100 karakter olmalı"),
    advisor_id: idRefSchema,
    actor_ref: idRefSchema,
    lead_id: idRefSchema,
    subject_ref: idRefSchema,
    session_ref: z.string().max(200, "session_ref en fazla 200 karakter olmalı").optional(),
    schema_version: z.string().max(20, "schema_version en fazla 20 karakter olmalı").optional(),
    occurred_at: z.string().optional(),
    data: z.unknown().optional(),
  })
  .superRefine((val, ctx) => {
    if (JSON.stringify(val.data ?? {}).length > MAX_EVENT_DATA_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data"],
        message: `data en fazla ${MAX_EVENT_DATA_BYTES} bayt (serileştirilmiş) olmalı`,
      });
    }
  });

/** Toplu gönderimin tamamına uygulanan ortak kaynak adı (`source`) sınırı. */
export const integrationSourceSchema = z.string().max(60, "source en fazla 60 karakter olmalı");
