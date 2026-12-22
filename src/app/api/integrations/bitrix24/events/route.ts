import { bindRequestOrg } from "@/lib/db/org-scope";
import { NextRequest, NextResponse } from "next/server";
import { getDb, migrate } from "@/lib/db/client";
import { resolveBitrixConfig } from "@/lib/integrations/bitrix24/config";
import {
  parseIncomingWebhookEvent,
  verifyWebhookToken,
  computeEventIdempotencyKey,
  redactWebhookEvent,
  MAX_EVENT_PAYLOAD_BYTES,
} from "@/lib/integrations/bitrix24/events";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { readBodyCapped } from "@/lib/integrations/webhook";
import { localizedError, localizedErrorWith, apiErrorText } from "@/lib/api-i18n";

const AUDIT_TYPE = "bitrix24_webhook_event";

/**
 * Gelecekteki Bitrix24 outbound webhook alımı için HAZIR uç. Bu uç OTURUM
 * GEREKTİRMEZ (Bitrix24 portalı çağırır) — güvenlik application_token
 * karşılaştırmasına dayanır, tıpkı /api/webhook/[orgId]'nin imzaya
 * dayanması gibi. org_id burada oturumdan DEĞİL, ?orgId= sorgu
 * parametresinden gelir; token BITRIX24_WEBHOOK_ORG_ID ile tek kuruma bağlıdır
 * ve orgId bu kurumla eşleşmek zorundadır (tenant izolasyonu).
 *
 * Bitrix24 outbound webhook'ları application/x-www-form-urlencoded
 * gönderir (event, data[FIELDS][ID], ts, auth[application_token]); JSON
 * gövde de kabul edilir (test/entegrasyon kolaylığı için).
 */
export async function POST(req: NextRequest) {
  const orgId = req.nextUrl.searchParams.get("orgId");
  if (!orgId) {
    return localizedError(req, "api.bitrix.orgIdRequired", 400);
  }

  // Kimlik doğrulamasından önce gövde sınırsız okunmaz: bildirilen uzunluk ve akış sınırlı.
  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  const rawBody =
    Number.isFinite(declaredLength) && declaredLength > MAX_EVENT_PAYLOAD_BYTES
      ? null
      : await readBodyCapped(req, MAX_EVENT_PAYLOAD_BYTES);
  if (rawBody === null) {
    return localizedErrorWith(req, "api.bitrix.payloadTooLarge", 413, { max: MAX_EVENT_PAYLOAD_BYTES });
  }

  let raw: unknown;
  try {
    raw = parseEventBody(rawBody, req.headers.get("content-type"));
  } catch {
    return localizedError(req, "api.bitrix.invalidBody", 400);
  }

  const parsed = parseIncomingWebhookEvent(raw);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }
  const event = parsed.event;

  const config = resolveBitrixConfig();
  if (!verifyWebhookToken(config, event.auth?.application_token)) {
    return localizedError(req, "api.bitrix.invalidToken", 401);
  }
  // Tenant sınırı: token tek kuruma bağlıdır; URL'deki orgId yalnızca o kurum olabilir.
  if (!config.webhookOrgId) {
    return NextResponse.json({ error: await apiErrorText("api.err.bitrixOrgUnbound") }, { status: 503 });
  }
  if (config.webhookOrgId !== orgId) {
    return NextResponse.json({ error: await apiErrorText("api.err.bitrixTokenNotAuthorized") }, { status: 403 });
  }

  bindRequestOrg(config.webhookOrgId);
  await migrate();
  const db = getDb();
  const org = await db.query("SELECT 1 FROM organizations WHERE id = $1", [orgId]);
  if (org.rows.length === 0) {
    return localizedError(req, "api.bitrix.orgNotFound", 404);
  }

  const idempotencyKey = computeEventIdempotencyKey(event);
  const dup = await db.query(
    `SELECT 1 FROM audit_events WHERE org_id = $1 AND type = $2 AND detail LIKE $3 LIMIT 1`,
    [orgId, AUDIT_TYPE, `%${idempotencyKey}%`]
  );
  if (dup.rows.length > 0) {
    return NextResponse.json({ ok: true, duplicate: true, idempotencyKey });
  }

  await recordAuditEvent({
    orgId,
    actor: "bitrix24-webhook",
    type: AUDIT_TYPE,
    summary: `Bitrix24 olayı alındı: ${event.event}`,
    detail: JSON.stringify({ idempotencyKey, ...redactWebhookEvent(event) }),
  });

  return NextResponse.json({ ok: true, event: event.event, idempotencyKey });
}

function parseEventBody(rawBody: string, contentType: string | null): unknown {
  if (contentType?.includes("application/json")) {
    return rawBody.trim() ? JSON.parse(rawBody) : {};
  }
  return formUrlEncodedToObject(rawBody);
}

/** "data[FIELDS][ID]=5&event=x" gibi köşeli parantez yollarını iç içe nesneye çevirir. */
function formUrlEncodedToObject(rawBody: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const params = new URLSearchParams(rawBody);
  for (const [key, value] of params.entries()) {
    const path = key
      .replace(/\]/g, "")
      .split("[")
      .filter((segment) => segment.length > 0);
    let cursor = result;
    for (let i = 0; i < path.length - 1; i++) {
      const segment = path[i];
      if (typeof cursor[segment] !== "object" || cursor[segment] === null) {
        cursor[segment] = {};
      }
      cursor = cursor[segment] as Record<string, unknown>;
    }
    const lastSegment = path[path.length - 1];
    if (lastSegment !== undefined) cursor[lastSegment] = value;
  }
  return result;
}
