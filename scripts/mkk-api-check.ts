import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

import { MkkApiClient, MkkApiError } from "../src/lib/integrations/mkk/client";

async function main() {
  const client = new MkkApiClient();
  try {
    const members = await client.getMembers<unknown>();
    const index = await client.getLastDisclosureIndex<unknown>();
    const memberCount = Array.isArray(members)
      ? members.length
      : typeof members === "object" && members !== null && "data" in members && Array.isArray((members as { data: unknown[] }).data)
        ? (members as { data: unknown[] }).data.length
        : null;
    console.log(JSON.stringify({
      ok: true,
      memberCount,
      lastDisclosureIndex: index,
      rateLimitPerMinute: client.rateLimitPerMinute,
      fallbackRateUsed: client.usedFallbackRate,
      persisted: false,
      note: "Bu kontrol yalnızca bağlantıyı doğrular; finansal bildirim verisi kaydetmez.",
    }, null, 2));
  } catch (error) {
    const err = error instanceof MkkApiError ? error : new Error("Beklenmeyen bağlantı hatası");
    console.error(JSON.stringify({
      ok: false,
      code: error instanceof MkkApiError ? error.code : "unexpected_error",
      status: error instanceof MkkApiError ? error.status : undefined,
      message: err.message,
    }, null, 2));
    process.exitCode = 1;
  }
}

void main();
