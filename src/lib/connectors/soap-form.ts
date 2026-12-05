import type { CanonicalEntity, SoapConnectorConfig } from "./types";

/**
 * Konnektör ekranındaki SOAP formunun API gövdesini üreten saf yardımcı.
 * Doğrulamanın tek yetkilisi sunucudaki `validateSoapConfig`tır; burada yalnızca
 * kırpma, boş alanları atma ve JSON parametre ayrıştırması yapılır. Sır değeri
 * değil, yalnızca ortam değişkeni adı taşınır.
 */
export interface SoapFormInput {
  endpointUrl: string;
  soapVersion: string;
  soapAction: string;
  operation: string;
  operationNamespace: string;
  responseElement: string;
  parametersText: string;
  authType: string;
  secretEnvVar: string;
  apiKeyHeader: string;
  entity: string;
  recordsPath: string;
  idField: string;
  updatedAtField: string;
  updatedSinceParam: string;
  maxRecords: string;
  fieldMap: Record<string, string>;
  kpiFieldMap: Record<string, string>;
  kpiObservedAtField: string;
}

export type SoapFormResult =
  | { ok: true; config: SoapConnectorConfig }
  | { ok: false; errorKey: "connectors.soapParametersJsonInvalid" | "connectors.soapMaxRecordsInvalid" };

const optional = (value: string) => (value.trim() === "" ? undefined : value.trim());

export function buildSoapConfigPayload(input: SoapFormInput): SoapFormResult {
  let parameters: Record<string, string> | undefined;
  const rawParameters = input.parametersText.trim();
  if (rawParameters !== "" && rawParameters !== "{}") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawParameters);
    } catch {
      return { ok: false, errorKey: "connectors.soapParametersJsonInvalid" };
    }
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !Object.values(parsed).every((value) => typeof value === "string")
    ) {
      return { ok: false, errorKey: "connectors.soapParametersJsonInvalid" };
    }
    parameters = parsed as Record<string, string>;
  }
  let maxRecords: number | undefined;
  if (input.maxRecords.trim() !== "") {
    maxRecords = Number(input.maxRecords);
    if (!Number.isInteger(maxRecords) || maxRecords < 1) return { ok: false, errorKey: "connectors.soapMaxRecordsInvalid" };
  }
  const authType = input.authType as SoapConnectorConfig["authType"];
  const config: SoapConnectorConfig = {
    kind: "soap",
    endpointUrl: input.endpointUrl.trim(),
    soapVersion: input.soapVersion === "1.2" ? "1.2" : "1.1",
    soapAction: optional(input.soapAction),
    operation: input.operation.trim(),
    operationNamespace: input.operationNamespace.trim(),
    responseElement: optional(input.responseElement),
    parameters,
    authType,
    secretEnvVar: authType === "none" ? undefined : optional(input.secretEnvVar),
    apiKeyHeader: authType === "api_key" ? optional(input.apiKeyHeader) : undefined,
    entity: input.entity as CanonicalEntity,
    recordsPath: input.recordsPath.trim(),
    idField: input.idField.trim(),
    updatedAtField: optional(input.updatedAtField),
    updatedSinceParam: optional(input.updatedSinceParam),
    maxRecords,
    fieldMap: input.fieldMap,
    kpiFieldMap: Object.keys(input.kpiFieldMap).length > 0 ? input.kpiFieldMap : undefined,
    kpiObservedAtField: optional(input.kpiObservedAtField),
  };
  for (const key of Object.keys(config) as (keyof SoapConnectorConfig)[]) {
    if (config[key] === undefined) delete config[key];
  }
  return { ok: true, config };
}
