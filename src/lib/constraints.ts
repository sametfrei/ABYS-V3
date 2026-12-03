/**
 * Canlı kısıt modeli: ABYS bir aksiyon önermeden önce bu kısıtlara
 * bakar ve gerçekçi olmayan seçenekleri eler ya da gerekçesiyle
 * "uygulanamaz" olarak işaretler. Kısıtları kullanıcı kendisi girer;
 * şablon/örnek kısıt üretilmez.
 */

export interface Constraint {
  id: string;
  label: string;
  value: string;
  note?: string;
}

export function constraintsToPrompt(constraints: Constraint[]): string {
  return constraints.map((c) => `- ${c.label}: ${c.value}${c.note ? ` (${c.note})` : ""}`).join("\n");
}
