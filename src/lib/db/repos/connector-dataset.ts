import { createHash } from "node:crypto";

/**
 * Bir konnektör yapılandırmasının KPI veri kümesi kimliği. org + config ile
 * kararlıdır; KPI serisi kapsamı ("connector:<datasetId>") bu kimlikle
 * belirlenir.
 */
export function connectorDatasetId(orgId: string, configId: string): string {
  return createHash("sha256")
    .update(["connector-dataset", orgId, configId].join("\u001f"))
    .digest("hex")
    .slice(0, 32);
}

/** Konnektör senkronunun oluşturduğu veri kümelerinin `ingested_by` değeri. */
export const CONNECTOR_DATASET_INGESTED_BY = "connector-sync";
