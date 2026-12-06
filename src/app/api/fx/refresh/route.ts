import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { getFxSettings } from "@/lib/db/repos/fx";
import { checkOrgRate } from "@/lib/rate-limit";
import { daysBetween, ensureBulletins, resolveAutomaticProviders, todayIso } from "@/lib/fx/service";
import { requireSession } from "../../sector-intel/session";
import { apiErrorText, rateLimitText } from "@/lib/api-i18n";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({ from: date, to: date.optional() });

/** POST — kur geçmişini önbelleğe yükler (en fazla 120 bülten/çağrı, kurum başına dakikada 3 çağrı). */
export async function POST(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  const rate = checkOrgRate(auth.session.orgId, "fx-refresh", 3);
  if (!rate.allowed) return NextResponse.json({ error: await rateLimitText(rate) }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } });
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  await getFxSettings(auth.session.orgId);
  const providers = resolveAutomaticProviders();
  if (providers.length === 0) return NextResponse.json({ error: await apiErrorText("api.err.fxProvidersDisabled") }, { status: 409 });
  const from = parsed.data.from;
  const to = parsed.data.to && parsed.data.to < todayIso() ? parsed.data.to : todayIso();
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > 800) return NextResponse.json({ error: await apiErrorText("api.err.fxRangeInvalid") }, { status: 400 });
  const perProviderBudget = Math.floor(120 / providers.length);
  const results = await Promise.all(providers.map(async (provider) => ({
    provider: provider.id,
    ...(await ensureBulletins(provider, from, to, perProviderBudget)),
  })));
  const totals = results.reduce((acc, item) => ({
    fetched: acc.fetched + item.fetched,
    absent: acc.absent + item.absent,
    errors: acc.errors + item.errors,
    skipped: acc.skipped + item.skipped,
    networkCalls: acc.networkCalls + item.networkCalls,
  }), { fetched: 0, absent: 0, errors: 0, skipped: 0, networkCalls: 0 });
  return NextResponse.json({
    providers: results,
    from,
    to,
    ...totals,
    complete: totals.skipped === 0 && totals.errors === 0,
    next: totals.skipped > 0 ? from : null,
  });
}
