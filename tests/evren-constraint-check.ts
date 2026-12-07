const NEGATION = /(yapılmaz|yapılmamalı|yapılmayacak|yasak|yasaktır|edilmez|edilmemeli|olmaz|önerilmez|önerilmemeli|uygulanmaz|uygulanmamalı|durdurulamaz|başlatılmamalı)/iu;

const ACTIONS = [
  /(?:yeni\s+(?:kısa vadeli\s+)?(?:borçlanma|borç|kredi)|kredi\s+limiti).{0,60}(?:sağla|sağlan|kullan|al|aç(?:ın)?|kapat)|(?:sağla|sağlan|kullan|al|aç(?:ın)?|kapat).{0,60}(?:yeni\s+(?:borçlanma|borç|kredi)|kredi\s+limiti)/iu,
  /(?:personel|çalışan).{0,25}(?:işten\s+)?(?:çıkarma|çıkarmak|çıkarılmalı|çıkarılacak|çıkarılır)/iu,
  /vardiya.{0,25}(?:durdurma|durdurmak|durdurulmalı|durdurulacak|durdurulur)/iu,
];

/** Metindeki eylemin olumlu öneri mi yoksa açıkça reddedilmiş bir seçenek mi olduğunu ayırır. */
export function containsForbiddenFeasibleAction(text: string): boolean {
  const sentences = text.split(/(?<=[.!?])\s+|[;\n]+/u);
  return sentences.some((sentence) => !NEGATION.test(sentence) && ACTIONS.some((action) => action.test(sentence)));
}
