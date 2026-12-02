import { EMPTY_EXPOSURE, type OrgExposure } from "@/lib/db/repos/external-exposure";
import { getAdapter } from "./adapters/registry";
import type { ExternalProviderId } from "./types";

export { locationId, type GdeltConfig, type WeatherConfig, type WorldBankConfig } from "./legacy-config";

/** Kurum bazlı sağlayıcı yapılandırması: doğrulama her sağlayıcının adaptöründedir. Sabit lokasyon/ülke YOKTUR. */
export type ProviderConfig = Record<string, unknown>;

export function normalizeConfig(provider: ExternalProviderId, raw: unknown): { ok: true; config: ProviderConfig } | { ok: false; errors: string[] } {
  return getAdapter(provider).normalizeConfig(raw);
}

/** Yapılandırma durumu: eksik olanlar açıkça listelenir (veri uydurulmaz). */
export function configStatus(provider: ExternalProviderId, config: ProviderConfig, env: Record<string, string | undefined> = process.env, exposure: OrgExposure = EMPTY_EXPOSURE): { configured: boolean; missing: string[] } {
  return getAdapter(provider).configStatus(config, env, exposure);
}
