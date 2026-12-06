/**
 * Uzun süren AI işlerini NDJSON stream olarak dönen route yardımcısı.
 *
 * Sebep: yerel model CPU'da 5 dakikayı aşabiliyor; tarayıcı ve Node (undici),
 * yanıt başlığı ~300 sn içinde gelmezse bağlantıyı "fetch failed" ile kesiyor.
 * Bu yardımcı bağlantıyı ilk saniyede açar, iş sürerken 10 sn'de bir
 * {"type":"ping"} atar, bitince {"type":"result","data":...} ya da
 * {"type":"error","error":...} gönderir. İstemci karşılığı: lib/ndjson-client.ts
 */
import { resolveServerLocale } from "@/lib/api-i18n";
import { t } from "@/lib/i18n";
import { localizeServerMessage } from "@/lib/server-messages";
import { logSafeServerError } from "@/lib/server-diagnostics";

export function streamedJsonResponse<T>(work: () => Promise<T>): Response {
  const encoder = new TextEncoder();
  // Dil istek kapsamındayken çözülür; akış içinde çerez bağlamı olmayabilir.
  const localePromise = resolveServerLocale();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      const heartbeat = setInterval(() => {
        try {
          send({ type: "ping" });
        } catch {
          clearInterval(heartbeat);
        }
      }, 10_000);

      send({ type: "start" });
      try {
        const data = await work();
        send({ type: "result", data });
      } catch (err) {
        // Yalnızca katalogdaki bilinen sunucu mesajları (AI kapısı, doğrulama) istemciye gider;
        // sağlayıcı/altyapı ham hatası sunucu günlüğünde kalır.
        const locale = await localePromise;
        const known = err instanceof Error ? localizeServerMessage(err.message, locale) : null;
        if (known === null) logSafeServerError("ai-stream", err, "api.err.aiProviderFailed");
        send({ type: "error", error: known ?? t(locale, "api.err.aiProviderFailed") });
      } finally {
        clearInterval(heartbeat);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
