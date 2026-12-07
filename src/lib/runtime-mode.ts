import type { AiPolicy } from "@/lib/ai/provider";

/**
 * Çalışma modu — Ayarlar ekranında gösterilen veri ve AI modu, sabit metin
 * yerine gerçek çalışma yapılandırmasından türetilir.
 *
 * Veri modu:
 * - "demo": oturum kurumu yerleşik TAIS demo kurumudur (sentetik veri).
 * - "live": kurumda etkin en az bir canlı veri bağlantısı (ERP/CRM/REST/SQL/SOAP) var.
 * - "local": veriler bu kurulumda elle girilir veya dosyayla (CSV/Excel) yüklenir.
 */
export type DataMode = "demo" | "local" | "live";
export type AiMode = "evren" | "local" | "cloud" | "openaiCompatible" | "demo";
export type DbBackend = "pglite" | "postgres";

export interface RuntimeInfo {
  dataMode: DataMode;
  enabledConnectors: number;
  aiMode: AiMode;
  dbBackend: DbBackend;
}

export function classifyDataMode(input: { isDemoOrg: boolean; enabledConnectors: number }): DataMode {
  if (input.isDemoOrg) return "demo";
  if (input.enabledConnectors > 0) return "live";
  return "local";
}

export function aiModeForPolicy(policy: AiPolicy): AiMode {
  switch (policy) {
    case "EVREN_ONLY":
      return "evren";
    case "OPENAI_COMPATIBLE":
      return "openaiCompatible";
    case "CLOUD_ONLY":
    case "CLOUD_ALLOWED":
      return "cloud";
    case "DEMO_DETERMINISTIC":
      return "demo";
    default:
      return "local";
  }
}

type EnvLike = Record<string, string | undefined>;

/** db/client.ts getDb ile aynı seçim kuralı. */
export function dbBackendFromEnv(env: EnvLike): DbBackend {
  const backend = env.ABYS_DB_BACKEND?.trim().toLowerCase();
  const connectionString = env.ABYS_DATABASE_URL || env.DATABASE_URL;
  return backend === "postgres" || (!backend && connectionString) ? "postgres" : "pglite";
}
