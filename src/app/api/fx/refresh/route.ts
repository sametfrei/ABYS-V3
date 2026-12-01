import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { getFxSettings } from "@/lib/db/repos/fx";
import { checkOrgRate } from "@/lib/rate-limit";
import { addDays, daysBetween, ensureBulletins, resolveProvider, todayIso } from "@/lib/fx/service";
import { requireSession } from "../../sector-intel/session";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({ from: date, to: date.optional() });

/** POST — kur geçmişini önbelleğe yükler (en fazla 120 bülten/çağrı, kurum başına dakikada 3 çağrı). */
export async function POST(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  const rate = checkOrgRate(auth.session.orgId, "fx-refresh", 3);
  if (!rate.allowed) return NextResponse.json({ error: rate.message }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } });
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const settings = await getFxSettings(auth.session.orgId);
  const provider = resolveProvider(settings.provider);
  if (!provider) return NextResponse.json({ error: "Kur sağlayıcısı yapılandırılmamış veya kapalı." }, { status: 409 });
  const from = parsed.data.from;
  const to = parsed.data.to && parsed.data.to < todayIso() ? parsed.data.to : todayIso();
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > 800) return NextResponse.json({ error: "Tarih aralığı geçersiz veya çok geniş (en fazla ~2 yıl)." }, { status: 400 });
  const result = await ensureBulletins(provider, from, to, 120);
  return NextResponse.json({ provider: provider.id, from, to, ...result, complete: result.skipped === 0 && result.errors === 0, next: result.skipped > 0 ? addDays(from, 0) : null });
}
