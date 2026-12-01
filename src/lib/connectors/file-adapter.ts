import { parseTable } from "@/lib/data/parse-table";
import { observeSourceSchema } from "./schema-discovery";
import { mapRows } from "./sql-adapter";
import type {
  CanonicalEntity,
  ConnectorAdapter,
  FileConnectorConfig,
  SyncOutcome,
} from "./types";

/**
 * Dosya içe aktarma adaptörü (CSV / TSV / XLSX / XLS / JSON).
 *
 * Ağ çağrısı yapmaz: satırlar yalnızca yükleme rotasından `ctx.inlineRows`
 * ile gelir. Eşleme ve kanonik sözleşme doğrulaması SQL adaptörüyle aynı
 * `mapRows` fonksiyonudur; reddedilen satırlar karantinaya, geçerliler
 * idempotent olarak (config, entity, external_id) kanonik kayda yazılır.
 */
export const FILE_MAX_BYTES = 5 * 1024 * 1024;
export const FILE_DEFAULT_MAX_ROWS = 5_000;
export const FILE_HARD_MAX_ROWS = 20_000;

const ENTITIES: CanonicalEntity[] = [
  "customer", "supplier", "employee", "product", "order", "invoice",
  "payment", "account", "project", "inventory", "order_line", "production_run", "resource_usage", "shipment", "asset_failure", "cash_movement", "shift", "measurement", "zone_balance", "price_history", "event",
];

export type FileFormat = "csv" | "excel" | "json";

export interface ParsedUpload {
  format: FileFormat;
  rows: Record<string, unknown>[];
}

function isJson(mime: string, fileName: string): boolean {
  return mime.toLowerCase().includes("json") || fileName.toLowerCase().endsWith(".json");
}

/**
 * Yüklenen dosyayı satır nesnelerine çevirir. CSV/Excel'de ilk satır başlıktır;
 * JSON'da kök dizi veya `records` / `data` / `items` dizisi kabul edilir.
 */
export function parseUploadedRows(buf: Buffer, mime: string, fileName: string): ParsedUpload {
  if (isJson(mime, fileName)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(buf.toString("utf8").replace(/^﻿/, ""));
    } catch {
      throw new Error("JSON dosyası ayrıştırılamadı.");
    }
    const container =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? ((parsed as Record<string, unknown>).records ??
          (parsed as Record<string, unknown>).data ??
          (parsed as Record<string, unknown>).items)
        : parsed;
    if (!Array.isArray(container)) {
      throw new Error("JSON kökü bir dizi veya records/data/items dizisi içermeli.");
    }
    const rows = container.filter(
      (item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item)
    );
    return { format: "json", rows };
  }

  const table = parseTable(buf, mime, fileName);
  const headers = table.headers.map((header) => header.trim());
  const duplicate = headers.find((header, index) => header && headers.indexOf(header) !== index);
  if (duplicate) throw new Error(`Başlık satırında tekrarlanan sütun: '${duplicate}'.`);
  const rows = table.rows
    .filter((cells) => cells.some((cell) => String(cell ?? "").trim() !== ""))
    .map((cells) => {
      const row: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        if (!header) return;
        const value = cells[index];
        row[header] = value === undefined || value === "" ? null : value;
      });
      return row;
    });
  const lower = fileName.toLowerCase();
  return { format: lower.endsWith(".xlsx") || lower.endsWith(".xls") ? "excel" : "csv", rows };
}

export function validateFileConfig(input: unknown): string[] {
  const errors: string[] = [];
  if (!input || typeof input !== "object") return ["Konfigürasyon nesnesi bekleniyordu."];
  const config = input as Partial<FileConnectorConfig>;
  if (config.kind !== "file") errors.push("Dosya konnektörü için kind='file' olmalı.");
  if (!config.entity || !ENTITIES.includes(config.entity)) errors.push("Geçerli bir kanonik varlık seçilmeli.");
  if (!config.idField || typeof config.idField !== "string") errors.push("idField (dış kimlik sütunu) zorunlu.");
  if (!config.fieldMap || typeof config.fieldMap !== "object" || Object.keys(config.fieldMap).length === 0) {
    errors.push("En az bir alan eşlemesi (fieldMap) gerekli.");
  }
  if (
    config.maxRows !== undefined &&
    (!Number.isInteger(config.maxRows) || config.maxRows < 1 || config.maxRows > FILE_HARD_MAX_ROWS)
  ) {
    errors.push(`maxRows 1–${FILE_HARD_MAX_ROWS} arasında olmalı.`);
  }
  return errors;
}

export const fileAdapter: ConnectorAdapter = {
  id: "file-import",
  status: "ready",
  validate: validateFileConfig,

  async sync(rawConfig, ctx): Promise<SyncOutcome> {
    const errors = validateFileConfig(rawConfig);
    if (errors.length) throw new Error(errors.join("; "));
    const config = rawConfig as FileConnectorConfig;
    if (!ctx.inlineRows) {
      throw new Error("Dosya konnektörü yalnızca dosya yüklemesiyle çalışır (POST /api/connectors/[id]/import).");
    }
    const maxRows = config.maxRows ?? FILE_DEFAULT_MAX_ROWS;
    if (ctx.inlineRows.length > maxRows) {
      // Kısmi içe aktarım sessizce yapılmaz: dosyanın tamamı reddedilir.
      throw new Error(`Dosya ${ctx.inlineRows.length} satır içeriyor; sınır ${maxRows}. Dosyayı bölerek yükleyin.`);
    }
    const mapped = mapRows(config, ctx.inlineRows);
    return {
      ...mapped,
      pages: 1,
      readCount: ctx.inlineRows.length,
      warnings: [],
      // Dosya içe aktarımı artımlı değildir; checkpoint değişmez.
      checkpoint: ctx.checkpoint,
      sourceSchema: observeSourceSchema(ctx.inlineRows.slice(0, 200)),
    };
  },
};
