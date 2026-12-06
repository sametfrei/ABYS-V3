import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { resolveDossier } from "@/lib/sector-intel/catalog";
import { saveSectorFocus } from "@/lib/db/repos/sector-intel";
import { requireSession } from "../session";
import { apiErrorText } from "@/lib/api-i18n";

const schema = z.object({
  naceCode: z.string().trim().min(1).max(40),
  scale: z.enum(["micro", "small", "medium", "large"]),
  operatingModel: z.enum(["b2b", "b2c", "mixed", "public"]),
  priorities: z.array(z.string().trim().min(1).max(60)).max(5),
});

/** PUT — kurumun sektör odağı (ilk kullanım akışı). Öncelikler o sektörün sorun kimlikleri olmalı. */
export async function PUT(req: NextRequest) {
  const auth = await requireSession(["confirm_business_profile", "run_analysis"]);
  if (auth.error) return auth.error;
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const resolved = resolveDossier(parsed.data.naceCode);
  if (!resolved) return NextResponse.json({ error: await apiErrorText("api.err.invalidNace") }, { status: 400 });
  const known = new Set(resolved.dossier.problems.map((p) => p.id));
  const unknown = parsed.data.priorities.filter((p) => !known.has(p));
  if (unknown.length > 0) {
    return NextResponse.json({ error: await apiErrorText("api.err.unknownPriority", { value: unknown.join(", ") }) }, { status: 400 });
  }
  const focus = await saveSectorFocus({ orgId: auth.session.orgId, actor: auth.session.displayName, ...parsed.data });
  return NextResponse.json({ focus });
}
