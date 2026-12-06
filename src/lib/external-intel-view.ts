/**
 * Küresel sektör istihbaratı sayfasının görünüm kuralları (saf).
 */

/** "Gösterilecek gelişme yok" yalnız yükleme bittiyse ve yükleme hatası yoksa gösterilir. */
export function showIntelEmpty(state: { loaded: boolean; loadError: string | null; count: number }): boolean {
  return state.loaded && !state.loadError && state.count === 0;
}

export type SecondarySection = "scenarios" | "catalog" | "exposure";

/** Senaryo/katalog/maruziyet isteklerinden başarısız olanlar (sessizce boş gösterilmez). */
export function secondaryFailures(ok: Record<SecondarySection, boolean>): SecondarySection[] {
  return (["scenarios", "catalog", "exposure"] as const).filter((k) => !ok[k]);
}
