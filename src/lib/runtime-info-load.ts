import type { RuntimeInfo } from "@/lib/runtime-mode";

/** Ayarlar ekranı için /api/runtime-info yükleyicisi (DOM'suz, test edilebilir). */
export type RuntimeInfoLoadResult =
  | { ok: true; info: RuntimeInfo }
  | { ok: false; aborted: boolean; status: number | null };

const DATA_MODES = ["demo", "local", "live"];
const AI_MODES = ["evren", "local", "cloud", "openaiCompatible", "demo"];
const DB_BACKENDS = ["pglite", "postgres"];

export function isRuntimeInfo(value: unknown): value is RuntimeInfo {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    DATA_MODES.includes(v.dataMode as string) &&
    AI_MODES.includes(v.aiMode as string) &&
    DB_BACKENDS.includes(v.dbBackend as string) &&
    Number.isInteger(v.enabledConnectors) &&
    (v.enabledConnectors as number) >= 0
  );
}

export async function loadRuntimeInfo(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<RuntimeInfoLoadResult> {
  try {
    const res = await fetchImpl("/api/runtime-info", { cache: "no-store", signal });
    if (!res.ok) return { ok: false, aborted: false, status: res.status };
    const body: unknown = await res.json();
    if (!isRuntimeInfo(body)) return { ok: false, aborted: false, status: null };
    return { ok: true, info: body };
  } catch (error) {
    const aborted = signal?.aborted === true || (error as { name?: string })?.name === "AbortError";
    return { ok: false, aborted, status: null };
  }
}

export const DATA_MODE_KEYS = {
  demo: "settings.dataMode.demo",
  local: "settings.dataMode.local",
  live: "settings.dataMode.live",
} as const;

export const AI_MODE_KEYS = {
  evren: "settings.aiMode.evren",
  local: "settings.aiMode.local",
  cloud: "settings.aiMode.cloud",
  openaiCompatible: "settings.aiMode.openaiCompatible",
  demo: "settings.aiMode.demo",
} as const;
