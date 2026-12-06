import { NextRequest, NextResponse } from "next/server";
import { getFxSettings } from "@/lib/db/repos/fx";
import { lookupRate, resolveProviderForPair } from "@/lib/fx/service";
import { requireSession } from "../../sector-intel/session";
import { apiErrorText } from "@/lib/api-i18n";

/** GET ?from=USD&to=TRY&date=2026-11-27 — işlem tarihi için seçilen kur ve kaynağı (şeffaflık). */
export async function GET(req: NextRequest) {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const q = req.nextUrl.searchParams;
  const settings = await getFxSettings(auth.session.orgId);
  const from = (q.get("from") ?? "").toUpperCase();
  const to = (q.get("to") ?? settings.baseCurrency).toUpperCase();
  const date = q.get("date") ?? "";
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: await apiErrorText("api.err.fxParamsRequired") }, { status: 400 });
  }
  const lookup = await lookupRate({ settings, provider: resolveProviderForPair(settings.provider, from, to), from, to, date });
  return NextResponse.json({ lookup }, { status: lookup.ok ? 200 : 404 });
}
