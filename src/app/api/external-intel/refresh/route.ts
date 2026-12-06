import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { checkOrgRate } from "@/lib/rate-limit";
import { syncExternalProvider } from "@/lib/external/sync";
import { EXTERNAL_PROVIDERS } from "@/lib/external/types";
import { requireSession } from "../../sector-intel/session";
import { rateLimitText } from "@/lib/api-i18n";

const schema = z.object({ provider: z.enum(EXTERNAL_PROVIDERS).optional() });

/** POST — yetkili kullanıcı için kontrollü yenileme. Sağlayıcı hızları ve önbellek yine de uygulanır. */
export async function POST(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  const rate = checkOrgRate(auth.session.orgId, "external-refresh", 4);
  if (!rate.allowed) return NextResponse.json({ error: await rateLimitText(rate) }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } });
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const providers = parsed.data.provider ? [parsed.data.provider] : [...EXTERNAL_PROVIDERS];
  const results = [];
  for (const provider of providers) {
    results.push(await syncExternalProvider({ orgId: auth.session.orgId, provider, trigger: "manual", actor: auth.session.displayName }));
  }
  return NextResponse.json({ results });
}
