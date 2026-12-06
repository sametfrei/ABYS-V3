import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { getExternalSettings, saveExternalSettings } from "@/lib/db/repos/external-settings";
import { normalizeConfig } from "@/lib/external/config";
import { EXTERNAL_PROVIDERS } from "@/lib/external/types";
import { activationGate } from "@/lib/external/catalog";
import { requireSession } from "../../sector-intel/session";
import { apiErrorText } from "@/lib/api-i18n";

const schema = z.object({
  provider: z.enum(EXTERNAL_PROVIDERS),
  enabled: z.boolean(),
  intervalMinutes: z.number().int().min(15).max(10080).optional(),
  config: z.record(z.string(), z.unknown()).default({}),
});

export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  return NextResponse.json({ settings: await getExternalSettings(auth.session.orgId) });
}

/** PUT — kurum bazlı lokasyon/ülke/kategori yapılandırması. Sabit şehir yoktur; org_id oturumdan gelir. */
export async function PUT(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const norm = normalizeConfig(parsed.data.provider, parsed.data.config);
  if (!norm.ok) return NextResponse.json({ error: await apiErrorText("api.err.configInvalid"), details: norm.errors }, { status: 400 });
  // Lisans kapısı: review_required/blocked kaynaklar operatör hukuki onayı olmadan ETKİNLEŞTİRİLEMEZ (yapılandırma kaydedilebilir).
  const gate = activationGate(parsed.data.provider, process.env, auth.session.orgId);
  if (parsed.data.enabled && !gate.allowed) return NextResponse.json({ error: gate.reason, code: "activation_blocked" }, { status: 409 });
  const current = (await getExternalSettings(auth.session.orgId))[parsed.data.provider];
  const saved = await saveExternalSettings({
    orgId: auth.session.orgId, provider: parsed.data.provider, actor: auth.session.displayName, enabled: parsed.data.enabled,
    config: norm.config as unknown as Record<string, unknown>, intervalMinutes: parsed.data.intervalMinutes ?? current.intervalMinutes,
  });
  return NextResponse.json({ settings: saved });
}
