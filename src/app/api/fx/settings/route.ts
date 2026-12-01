import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { getFxSettings, saveFxSettings } from "@/lib/db/repos/fx";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { resolveProvider } from "@/lib/fx/service";
import { requireSession } from "../../sector-intel/session";

const schema = z.object({
  baseCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Para birimi üç harfli ISO kodu olmalı."),
  rateType: z.enum(["forex_buying", "forex_selling", "reference"]),
  provider: z.enum(["tcmb", "ecb", "frankfurter"]).optional(),
  maxStalenessDays: z.number().int().min(1).max(30),
  sameDayRule: z.boolean(),
});

/** GET — kurumun kur ayarları ve sağlayıcı durumu. */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const settings = await getFxSettings(auth.session.orgId);
  const disabled = process.env.ABYS_FX_PROVIDER?.trim().toLowerCase() === "none";
  return NextResponse.json({
    settings,
    // Geriye dönük uyumluluk: eski istemciler bu iki alanı okur. Artık tek sağlayıcı yok; yönlendirme otomatik.
    providerAvailable: !disabled && resolveProvider(settings.provider) !== null,
    provider: disabled ? null : "automatic",
    automaticRouting: {
      enabled: !disabled,
      tryPairs: "tcmb",
      nonTryPairs: "frankfurter",
      userSelectable: false,
      legacyProviderSetting: settings.provider,
      legacyProviderIgnored: true,
      rateTypes: {
        tcmb: ["forex_buying", "forex_selling"],
        frankfurter: ["reference"],
      },
      note:
        "Sağlayıcı kur çiftine göre otomatik seçilir: TRY içeren her çift TCMB (döviz alış/satış), TRY içermeyen yabancı para çifti " +
        "Frankfurter (yalnızca 'reference' — karma orta referans kuru; alış/satış veya banka işlem kuru değildir). " +
        "Eski 'provider' ayarı saklanır ancak yönlendirmeyi etkilemez; 'rateType' yalnızca TCMB çiftlerinde (alış/satış) uygulanır.",
    },
  });
}

/** PUT — kur ayarlarını günceller (veri alım yetkisi). Geçmiş kayıtlar değişmez; yalnızca sonraki analizler etkilenir. */
export async function PUT(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const current = await getFxSettings(auth.session.orgId);
  const saved = await saveFxSettings(auth.session.orgId, auth.session.displayName, { ...current, ...parsed.data });
  await recordAuditEvent({ orgId: auth.session.orgId, actor: auth.session.displayName, type: "fx_settings_updated", summary: `Kur ayarları güncellendi: baz ${saved.baseCurrency}, ${saved.rateType}`, detail: JSON.stringify(saved) });
  return NextResponse.json({ settings: saved });
}
