import type { CanonicalEntity, SoapConnectorConfig, SoapPagination } from "./types";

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
  /** Sayfalama alanları isteğe bağlıdır; verilmezse veya `none` ise gövdeye girmez. */
  paginationType?: string;
  pageParam?: string;
  pageSizeParam?: string;
  pageSize?: string;
  cursorParam?: string;
  cursorPath?: string;
  maxPages?: string;
  /** WS-Security: `none` veya `username_token_digest`; yalnızca ortam değişkeni ADLARI. */
  wsseType?: string;
  wsseUsernameEnvVar?: string;
  wssePasswordEnvVar?: string;
}

export type SoapFormErrorKey =
  | "connectors.soapParametersJsonInvalid"
  | "connectors.soapMaxRecordsInvalid"
  | "connectors.soapPageSizeInvalid"
  | "connectors.soapMaxPagesInvalid"
  | "connectors.soapWsseAuthConflict";

export type SoapFormResult = { ok: true; config: SoapConnectorConfig } | { ok: false; errorKey: SoapFormErrorKey };

const optional = (value: string) => (value.trim() === "" ? undefined : value.trim());

const positiveInteger = (value: string, max: number): number | null => {
  const parsed = Number(value.trim());
  return value.trim() !== "" && Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : null;
};

/** Sayfalama alanları; ad doğrulaması (NCNAME, çakışma) sunucudadır. */
function buildPagination(
  input: SoapFormInput
): { ok: true; pagination?: SoapPagination; maxPages?: number } | { ok: false; errorKey: SoapFormErrorKey } {
  const type = input.paginationType ?? "none";
  if (type !== "page" && type !== "cursor") return { ok: true };
  let maxPages: number | undefined;
  if ((input.maxPages ?? "").trim() !== "") {
    const parsed = positiveInteger(input.maxPages ?? "", 100);
    if (parsed === null) return { ok: false, errorKey: "connectors.soapMaxPagesInvalid" };
    maxPages = parsed;
  }
  if (type === "cursor") {
    return {
      ok: true,
      pagination: { type: "cursor", cursorParam: (input.cursorParam ?? "").trim(), cursorPath: (input.cursorPath ?? "").trim() },
      maxPages,
    };
  }
  const pageSize = positiveInteger(input.pageSize ?? "", 1_000);
  if (pageSize === null) return { ok: false, errorKey: "connectors.soapPageSizeInvalid" };
  const pagination: SoapPagination = { type: "page", pageParam: (input.pageParam ?? "").trim(), pageSize };
  const pageSizeParam = optional(input.pageSizeParam ?? "");
  if (pageSizeParam) pagination.pageSizeParam = pageSizeParam;
  return { ok: true, pagination, maxPages };
}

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
  const paging = buildPagination(input);
  if (!paging.ok) return paging;
  const authType = input.authType as SoapConnectorConfig["authType"];
  const wsseEnabled = input.wsseType === "username_token_digest";
  // Kimliği Authorization başlığında taşıyan modlarla UsernameToken birlikte kullanılamaz (sunucu da reddeder).
  if (wsseEnabled && (authType === "basic" || authType === "bearer_token")) {
    return { ok: false, errorKey: "connectors.soapWsseAuthConflict" };
  }
  const wsSecurity: SoapConnectorConfig["wsSecurity"] = wsseEnabled
    ? {
        type: "username_token_digest",
        usernameEnvVar: (input.wsseUsernameEnvVar ?? "").trim(),
        passwordEnvVar: (input.wssePasswordEnvVar ?? "").trim(),
      }
    : undefined;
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
    pagination: paging.pagination,
    maxPages: paging.maxPages,
    wsSecurity,
    fieldMap: input.fieldMap,
    kpiFieldMap: Object.keys(input.kpiFieldMap).length > 0 ? input.kpiFieldMap : undefined,
    kpiObservedAtField: optional(input.kpiObservedAtField),
  };
  for (const key of Object.keys(config) as (keyof SoapConnectorConfig)[]) {
    if (config[key] === undefined) delete config[key];
  }
  return { ok: true, config };
}

/** WSDL keşif yanıtının istemcide kullanılan güvenli alt kümesi (`/api/connectors/wsdl`). */
export interface WsdlDiscoveryView {
  endpoint: { service: string; port: string; soapVersion: "1.1" | "1.2"; endpointUrl: string };
  operations: {
    operation: string;
    soapAction?: string;
    operationNamespace: string;
    responseElement: string;
    recordsPath: string | null;
    recordsPathReason?: string;
    unqualifiedChildren?: boolean;
  }[];
  skippedOperations: { operation: string; reason: string }[];
}

export interface SoapFieldsFromWsdl {
  endpointUrl: string;
  soapVersion: "1.1" | "1.2";
  soapAction: string;
  operation: string;
  operationNamespace: string;
  responseElement: string;
  /** null: şemadan güvenle çıkarılamadı; mevcut değer korunur, kullanıcı elle girer. */
  recordsPath: string | null;
  unqualifiedChildren: boolean;
}

/**
 * Seçilen keşif operasyonunu form alanlarına eşler. Yalnızca uç nokta/SOAP
 * meta verisi doldurulur; varlık, kimlik alanı, alan eşlemesi ve kimlik
 * bilgileri bilinçli olarak elle kalır. Operasyon listede yoksa null.
 */
export function soapFieldsFromWsdl(discovery: WsdlDiscoveryView, operationName: string): SoapFieldsFromWsdl | null {
  const op = discovery.operations.find((candidate) => candidate.operation === operationName);
  if (!op) return null;
  return {
    endpointUrl: discovery.endpoint.endpointUrl,
    soapVersion: discovery.endpoint.soapVersion,
    soapAction: op.soapAction ?? "",
    operation: op.operation,
    operationNamespace: op.operationNamespace,
    responseElement: op.responseElement,
    recordsPath: op.recordsPath,
    unqualifiedChildren: op.unqualifiedChildren === true,
  };
}
