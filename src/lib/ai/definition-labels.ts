import { packDefinitionEnglish } from "@/lib/industry/packs";
import type { KpiLabel } from "./number-claims";

/**
 * Sayı/risk/vaka doğrulayıcılarına verilen KPI etiketleri.
 *
 * TR adı ve birimi her zaman tanımdan gelir. İngilizce ad yalnızca
 * `packDefinitionEnglish` sözleşmesi sağlanırsa (güncel sektör paketi sürümü,
 * değiştirilmemiş TR ad, `industry-pack` kaynağı) aynı KPI'nın takma adı olarak
 * eklenir. Elle oluşturulan, adı değiştirilen, eski sürümlü veya bilinmeyen
 * paketten gelen tanımlar takma ad almaz.
 */
export function kpiLabelsForDefinitions(
  definitions: readonly { name: string; unit: string | null; source: string; sourceRef: string | null; formulaText: string | null }[]
): KpiLabel[] {
  return definitions.map((definition) => {
    const { nameEn } = packDefinitionEnglish(definition);
    return nameEn && nameEn.trim() !== definition.name.trim()
      ? { name: definition.name, unit: definition.unit, aliases: [nameEn] }
      : { name: definition.name, unit: definition.unit };
  });
}
