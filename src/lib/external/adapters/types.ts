import type { OrgExposure } from "@/lib/db/repos/external-exposure";
import type { ExternalApiError, ExternalDraft, ExternalProviderId } from "../types";

export interface Counters {
  apiCalls: number;
  cacheHits: number;
  fetched: number;
  skipped: number;
  rateLimited: boolean;
  errors: { code: string; message: string }[];
  stop: boolean;
}

export interface FetchRequest {
  cacheKey: string;
  url: string;
  ttlMs: number;
  method?: "GET" | "POST";
  body?: string;
  headers?: Record<string, string>;
  accept?: string;
  secrets?: (string | undefined)[];
  classifyError?: (status: number, body: unknown) => ExternalApiError | null;
  rateLimitStatuses?: number[];
  maxBytes?: number;
  timeoutMs?: number;
  /** false disables persistent response caching (e.g. a mixed-rights workbook). */
  cache?: boolean;
}

export interface OrgContextProfile {
  sections: string[];
  sectors: string[];
  naceCode: string | null;
}

export interface AdapterContext<C> {
  orgId: string;
  provider: ExternalProviderId;
  config: C;
  exposure: OrgExposure;
  profile: OrgContextProfile;
  env: Record<string, string | undefined>;
  now: () => Date;
  trigger: "manual" | "scheduled";
  state: Record<string, unknown>;
  counters: Counters;
  /** Eski sağlayıcıların test/çalışma bağımlılıkları (hava/haber/makro). */
  deps: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; gdeltMinIntervalMs?: number; gdeltMaxWaitMs?: number; gdeltMaxCategories?: number };
  /** Önbellek → geri çekilme → istek aralığı → kota → istek. Ham yanıt (JSON) döner. */
  fetch: (req: FetchRequest) => Promise<unknown>;
  /** Güvenli ikili dosya alımı (örn. resmî XLSX), aynı kota/önbellek/geri çekilme kapılarıyla. */
  fetchBinary: (req: FetchRequest) => Promise<Uint8Array>;
}

export interface ConfigField {
  key: string;
  label: string;
  kind: "list" | "locations" | "number" | "checklist" | "text";
  help?: string;
  options?: { value: string; label: string }[];
}

export interface ProviderAdapter<C = Record<string, unknown>> {
  id: ExternalProviderId;
  /** Küresel istek aralığı ve önbellek süresi (kamuya açık veri; tüm kurumlarca paylaşılır). */
  pacing: { minIntervalMs: number; cacheTtlMs: number };
  configFields: ConfigField[];
  normalizeConfig(raw: unknown): { ok: true; config: C } | { ok: false; errors: string[] };
  configStatus(config: C, env: Record<string, string | undefined>, exposure: OrgExposure): { configured: boolean; missing: string[] };
  collect(ctx: AdapterContext<C>): Promise<{ drafts: ExternalDraft[]; state?: Record<string, unknown> }>;
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const strOf = (v: unknown): string => (typeof v === "string" ? v : "");
export const numOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
export const strList = (v: unknown, max = 20, maxLen = 80): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => x.length > 0 && x.length <= maxLen))].slice(0, max) : [];
