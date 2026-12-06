/**
 * Dört göz arayüz yardımcısı: kural açıksa oturum sahibinin kendi hazırladığı kayıt
 * için onay düğmesi gösterilmez. Bu yalnızca bilgilendirmedir; sunucu aynı durumu
 * onay transaction'ında reddeder.
 */
export function isOwnBlockedByFourEyes(
  fourEyesRequired: boolean,
  record: { prepared_by_current_user?: boolean }
): boolean {
  return fourEyesRequired && record.prepared_by_current_user === true;
}

export type KpiApprovalControl = "hidden" | "available" | "blocked_own_revision";

/**
 * KPI tanımı onay düğmesinin durumu. Onay izni yoksa veya tanım "validated" değilse
 * gizli; dört göz açık ve son revizyonu oturum sahibi yazdıysa düğme yerine açıklama;
 * aksi halde (kural kapalıyken yazar dahil) onaylanabilir. Sunucu yine reddeder.
 */
export function kpiApprovalControl(
  capabilities: { canApprove: boolean; fourEyesKpiApproval?: boolean },
  definition: { governanceState: string; latestRevisionByCurrentUser?: boolean }
): KpiApprovalControl {
  if (!capabilities.canApprove || definition.governanceState !== "validated") return "hidden";
  if (capabilities.fourEyesKpiApproval === true && definition.latestRevisionByCurrentUser === true) {
    return "blocked_own_revision";
  }
  return "available";
}
