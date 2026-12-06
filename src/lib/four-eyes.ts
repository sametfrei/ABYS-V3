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
