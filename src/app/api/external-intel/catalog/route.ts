import { NextResponse } from "next/server";
import { SOURCE_CATALOG } from "@/lib/external/catalog";
import { requireSession } from "../../sector-intel/session";

/** GET — kaynak kataloğu (erişim, kota, maliyet, lisans statüsü, kanıt). Anahtar değeri içermez; dış çağrı yapmaz. */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  return NextResponse.json({
    sources: SOURCE_CATALOG.map((e) => ({ ...e, access: { ...e.access, keyEnv: e.access.keyEnv.map((name) => ({ name, present: Boolean(process.env[name]?.trim()) })) } })),
    apilayer: { reviewed: 178, document: "docs/APILAYER_CATALOG.md", commercialFree: 0, integrated: 0 },
  });
}
