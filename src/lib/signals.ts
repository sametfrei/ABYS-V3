import type { SignalStatus } from "./entities";

export type Severity = "critical" | "warning" | "info" | "healthy";

export interface Signal {
  id: string;
  status?: SignalStatus;
  categoryId: string;
  categoryLabel: string;
  severity: Severity;
  title: string;
  sources: string[];
  recommendedAction?: string;
  /** Sunucu kaydı mı (true) yoksa örnek/yerel mi (false). */
  isReal?: boolean;
  serviceType?: string | null;
  customerName?: string | null;
  locationName?: string | null;
  rootCause?: string;
  expectedImpact?: string;
  confidence?: number;
  dataAsOf?: string;
  evidence?: { type: string; id: string }[];
}

export const SEVERITY_META: Record<Severity, { label: string; color: string; soft: string }> = {
  critical: { label: "KRİTİK", color: "var(--abys-critical)", soft: "var(--abys-critical-soft)" },
  warning: { label: "DİKKAT", color: "var(--abys-warning)", soft: "var(--abys-warning-soft)" },
  info: { label: "BİLGİ", color: "var(--abys-info)", soft: "var(--abys-info-soft)" },
  healthy: { label: "SAĞLIKLI", color: "var(--abys-healthy)", soft: "var(--abys-healthy-soft)" },
};
