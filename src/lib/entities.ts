export interface Entity {
  id: string;
  createdAt: string;
}

export interface SavedReport extends Entity {
  title: string;
  roleId: string;
  content: string;
}

export interface WarRoomNote extends Entity {
  signalId: string;
  author: string;
  text: string;
}

export type SignalStatus = "open" | "handled" | "snoozed" | "escalated";

export interface HandledSignal extends Entity {
  signalId: string;
  status: SignalStatus;
}

export interface UrgentTask extends Entity {
  title: string;
  done: boolean;
}

export interface Reminder extends Entity {
  title: string;
  dueDate: string;
}

export interface CounselorStat {
  name: string;
  assigned: number;
  sales: number;
  revenue: number;
  conversionPct: number;
}

export interface ImportedDataset extends Entity {
  sectorId: string;
  fileName: string;
  kpis: { label: string; value: string }[];
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  counselors?: CounselorStat[];
}

export interface AssessedRisk extends Entity {
  sectorId: string;
  categoryId: string;
  categoryLabel: string;
  severity: "critical" | "warning" | "info" | "healthy";
  explanation: string;
  recommendedAction: string;
}

export function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
