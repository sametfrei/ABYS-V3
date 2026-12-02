import { NextRequest, NextResponse } from "next/server";
import { getScoredSignals, pickHighlights, signalView } from "@/lib/external/intelligence";
import { SECTORS } from "@/lib/external/sectors";
import { requireSession } from "../../sector-intel/session";

const clean = (v: string | null, max = 40) => (v && /^[\w.-]{1,40}$/.test(v) ? v.slice(0, max) : null);

/** GET — kuruma göre puanlanmış dış sinyaller (ülke/sektör/konu/sağlayıcı filtresi) + en önemli 3–5. Dış çağrı yapmaz. */
export async function GET(req: NextRequest) {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const q = req.nextUrl.searchParams;
  const filter = { country: clean(q.get("country"), 3), sector: clean(q.get("sector")), category: clean(q.get("category")), provider: clean(q.get("provider")) };
  try {
    const { signals, ctx } = await getScoredSignals(auth.session.orgId, { filter, limit: Math.max(1, Math.min(100, Number(q.get("limit") ?? "50") || 50)) });
    const facets = { sectors: new Map<string, number>(), countries: new Map<string, number>(), categories: new Map<string, number>(), providers: new Map<string, number>() };
    for (const s of signals) {
      for (const sec of new Set([...s.sectors, ...s.impacts.map((i) => i.sector)])) facets.sectors.set(sec, (facets.sectors.get(sec) ?? 0) + 1);
      for (const c of s.countries) facets.countries.set(c, (facets.countries.get(c) ?? 0) + 1);
      facets.categories.set(s.category, (facets.categories.get(s.category) ?? 0) + 1);
      facets.providers.set(s.provider, (facets.providers.get(s.provider) ?? 0) + 1);
    }
    const obj = (m: Map<string, number>) => Object.fromEntries([...m].sort((a, b) => b[1] - a[1]));
    return NextResponse.json({
      orgSectors: ctx.sectors.map((id) => ({ id, label: SECTORS.find((s) => s.id === id)?.labelTr ?? id })),
      highlights: pickHighlights(signals, 5).map(signalView),
      signals: signals.map(signalView),
      facets: { sectors: obj(facets.sectors), countries: obj(facets.countries), categories: obj(facets.categories), providers: obj(facets.providers) },
      filter,
      note: "Sinyaller karar bağlamıdır; otomatik kabul edilmez ve sayısal tahmine girmez.",
    });
  } catch {
    return NextResponse.json({ orgSectors: [], highlights: [], signals: [], facets: {}, filter, note: "Dış sinyaller şu an okunamadı; karar akışı etkilenmez." });
  }
}
