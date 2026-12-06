import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { checkApiKeyRate } from "@/lib/rate-limit";
import { localizedError, localizedErrorWith } from "@/lib/api-i18n";
import { importWsdl } from "@/lib/connectors/soap-wsdl-import";
import { WsdlDiscoveryError, type WsdlErrorCode } from "@/lib/connectors/soap-wsdl";
import type { ShellKey } from "@/lib/i18n";

/**
 * POST /api/connectors/wsdl — sınırlı WSDL 1.1 keşfi (yalnızca alan ön doldurma).
 *
 * Konnektör oluşturmayla aynı yetki (`ingest_data`) ve kurum başına dakikalık
 * sınır. Hiçbir şey saklanmaz: WSDL URL'si/XML'i veya kimlik bilgisi konnektör
 * yapılandırmasına, veritabanına ya da yanıta yazılmaz; yanıt yalnızca güvenli
 * üst veridir (uç nokta, sürüm, operasyon adları, yollar). WSDL içeriği yankılanmaz.
 */

const WSDL_RATE_PER_MINUTE = 10;

const bodySchema = z.strictObject({
  wsdlUrl: z.string().trim().min(1).max(2000),
  service: z.string().max(200).optional(),
  port: z.string().max(200).optional(),
});

const ERROR_STATUS: Record<WsdlErrorCode, number> = {
  invalid_url: 400,
  host_not_allowed: 400,
  fetch_failed: 502,
  redirect_rejected: 502,
  invalid_content_type: 422,
  too_large: 422,
  invalid_xml: 422,
  not_wsdl11: 422,
  unsupported_construct: 422,
  endpoint_rejected: 422,
  ambiguous_endpoint: 409,
  selection_not_found: 400,
  no_compatible_operation: 422,
  duplicate_definition: 422,
  invalid_definition: 422,
};

export async function POST(req: Request) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }
  const verdict = checkApiKeyRate(`org:${session.orgId}`, "connectors:wsdl", WSDL_RATE_PER_MINUTE);
  if (!verdict.allowed) {
    const retry = String(verdict.retryAfterSec ?? 60);
    return localizedError(req, "api.connectors.wsdl.rate_limited", 429, { headers: { "Retry-After": retry } });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return localizedError(req, "api.connectors.wsdl.invalid_request", 400);

  try {
    const discovery = await importWsdl(parsed.data);
    return NextResponse.json(discovery);
  } catch (err) {
    if (!(err instanceof WsdlDiscoveryError)) return localizedError(req, "api.connectors.wsdl.fetch_failed", 502);
    const response = localizedErrorWith(req, `api.connectors.wsdl.${err.code}` as ShellKey, ERROR_STATUS[err.code], {
      construct: err.construct ?? "",
    });
    const body = (await response.json()) as { error: string };
    return NextResponse.json(
      {
        error: body.error,
        code: err.code,
        ...(err.construct ? { construct: err.construct } : {}),
        ...(err.choices ? { choices: err.choices } : {}),
      },
      { status: ERROR_STATUS[err.code] }
    );
  }
}
