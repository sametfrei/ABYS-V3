/**
 * İstemci catch bloklarında kullanıcıya gösterilecek hata metni.
 *
 * Sunucunun yerelleştirilmiş `error` alanından kurulan `Error` mesajı aynen
 * gösterilir. Tarayıcının kendi ürettiği hatalar ise ("Failed to fetch",
 * "Unexpected token '<' … is not valid JSON", "Cannot read properties of
 * undefined") kullanıcı diline ait değildir ve iç ayrıntı sızdırır: bunların
 * yerine çağıranın yerel yedek metni döner.
 */
export function clientErrorMessage<T extends string | undefined>(err: unknown, fallback: T): string | T {
  if (err instanceof TypeError || err instanceof SyntaxError || err instanceof RangeError) return fallback;
  if (typeof DOMException !== "undefined" && err instanceof DOMException) return fallback;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}
