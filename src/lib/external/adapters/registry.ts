import type { ExternalProviderId } from "../types";
import { kevAdapter, nvdAdapter, osvAdapter } from "./cyber";
import { pinkSheetAdapter } from "./commodities";
import { openFdaAdapter } from "./health";
import { eonetAdapter, gdacsAdapter, usgsAdapter } from "./disaster";
import { eurlexAdapter, tedAdapter } from "./eu";
import { gdeltAdapter, weatherAdapter, worldBankAdapter } from "./legacy";
import { comtradeAdapter, eiaAdapter, eurostatAdapter, faostatAdapter, wtoAdapter } from "./stats";
import type { ProviderAdapter } from "./types";

/** Tek kayıt defteri: her sağlayıcı bir adaptördür; yeni sağlayıcı = yeni adaptör + katalog kaydı. */
export const ADAPTERS: Record<ExternalProviderId, ProviderAdapter<never>> = {
  weatherapi: weatherAdapter as ProviderAdapter<never>,
  gdelt: gdeltAdapter as ProviderAdapter<never>,
  worldbank: worldBankAdapter as ProviderAdapter<never>,
  usgs: usgsAdapter as ProviderAdapter<never>,
  eonet: eonetAdapter as ProviderAdapter<never>,
  gdacs: gdacsAdapter as ProviderAdapter<never>,
  cisa_kev: kevAdapter as ProviderAdapter<never>,
  nvd: nvdAdapter as ProviderAdapter<never>,
  osv: osvAdapter as ProviderAdapter<never>,
  eurostat: eurostatAdapter as ProviderAdapter<never>,
  eia: eiaAdapter as ProviderAdapter<never>,
  faostat: faostatAdapter as ProviderAdapter<never>,
  ted: tedAdapter as ProviderAdapter<never>,
  eurlex: eurlexAdapter as ProviderAdapter<never>,
  comtrade: comtradeAdapter as ProviderAdapter<never>,
  wto: wtoAdapter as ProviderAdapter<never>,
  openfda: openFdaAdapter as ProviderAdapter<never>,
  pink_sheet: pinkSheetAdapter as ProviderAdapter<never>,
};

export function getAdapter(id: ExternalProviderId): ProviderAdapter<Record<string, unknown>> {
  return ADAPTERS[id] as unknown as ProviderAdapter<Record<string, unknown>>;
}
