import type { CanonicalEntity, CanonicalRecord, ObservedSourceField } from "./types";

/**
 * Kanonik veri sözleşmeleri — kaynak sistemden bağımsız alan, tip ve referans
 * kuralları. Sözleşme bilinmeyen alanları silmez; endüstri/KPI alanlarının
 * kaynak sistemler arasında farklılaşmasına izin verir. Bilinen kanonik
 * alanlar ise yanlış tipte zekâ hattına geçemez.
 */

export const CANONICAL_CONTRACT_VERSION = "1.0";

export type CanonicalFieldType = "string" | "number" | "boolean" | "date" | "reference";

export interface CanonicalFieldContract {
  type: CanonicalFieldType;
  required?: boolean;
  referenceEntity?: CanonicalEntity;
  aliases?: string[];
  description?: string;
}

export interface CanonicalEntityContract {
  entity: CanonicalEntity;
  version: string;
  description: string;
  fields: Record<string, CanonicalFieldContract>;
  /**
   * Bu alan adlarından biri kayıtta bulunursa kayıt reddedilir (karantina).
   * Anonim/toplulaştırılmış sözleşmeler (ör. sağlık) kişisel veri taşıyamaz.
   */
  forbiddenFieldPattern?: RegExp;
}

/**
 * Hasta/kişi düzeyi tanımlayıcılar. "patients_served" gibi toplam sayımlar
 * eşleşmez; yalnızca kimlik, ad, iletişim, doğum ve tanı alanları yakalanır.
 */
export const PERSONAL_HEALTH_FIELD_PATTERN =
  /((^|_)(patient|hasta)_?(id|no|number|name|ad|adi|soyad)($|_))|tckn|tc_?kimlik|national_?id|(^|_)ssn($|_)|birth|dogum|diagnos|(^|_)tani($|_)|(^|_)icd|^name$|full_?name|ad_?soyad|phone|telefon|e_?mail|address|adres/i;

export type ContractViolationCode =
  | "MISSING_EXTERNAL_ID"
  | "INVALID_EXTERNAL_ID"
  | "INVALID_SOURCE_UPDATED_AT"
  | "REQUIRED_FIELD_MISSING"
  | "DUPLICATE_CANONICAL_FIELD"
  | "INVALID_FIELD_TYPE"
  | "INVALID_DATE"
  | "INVALID_REFERENCE"
  | "PERSONAL_DATA_FIELD";

export interface ContractViolation {
  code: ContractViolationCode;
  field: string;
  message: string;
}

export interface ContractValidationResult {
  record: CanonicalRecord | null;
  violations: ContractViolation[];
}

export interface MappingSuggestion {
  canonicalField: string;
  sourcePath: string;
  confidence: number;
  reason: "exact" | "normalized" | "alias";
}

const entity = (entity: CanonicalEntity, description: string, fields: Record<string, CanonicalFieldContract>): CanonicalEntityContract => ({
  entity,
  version: CANONICAL_CONTRACT_VERSION,
  description,
  fields,
});

export const CANONICAL_CONTRACTS: Record<CanonicalEntity, CanonicalEntityContract> = {
  customer: entity("customer", "Müşteri veya ticari karşı taraf", {
    name: { type: "string", description: "Görünen ad / unvan" },
    email: { type: "string" },
    phone: { type: "string" },
    status: { type: "string" },
    segment: { type: "string" },
    country: { type: "string", aliases: ["country_code"] },
  }),
  supplier: entity("supplier", "Tedarikçi", {
    name: { type: "string" },
    email: { type: "string" },
    status: { type: "string" },
    country: { type: "string", aliases: ["country_code"] },
  }),
  employee: entity("employee", "Çalışan", {
    name: { type: "string" },
    email: { type: "string" },
    department: { type: "string" },
    role: { type: "string" },
    status: { type: "string" },
    hire_date: { type: "date", aliases: ["hireDate", "start_date"] },
    termination_date: { type: "date", aliases: ["terminationDate", "end_date"] },
  }),
  product: entity("product", "Ürün / hizmet", {
    name: { type: "string" },
    sku: { type: "string" },
    category: { type: "string" },
    price: { type: "number" },
    unit_cost: { type: "number", aliases: ["unitCost"] },
    lead_time_days: { type: "number", description: "Tedarik süresi (gün); stok analizi için", aliases: ["leadTimeDays", "lead_time"] },
    currency: { type: "string" },
  }),
  order: entity("order", "Satış veya satın alma siparişi", {
    customerId: { type: "reference", referenceEntity: "customer", aliases: ["customer_id"] },
    // Eklemeli (sürüm değişmez): yön boşsa satış siparişi varsayılmaz, bağlı veri analizleri bunu bildirir.
    direction: { type: "string", description: "sales | purchase (satış / satın alma)", aliases: ["order_type", "orderType"] },
    supplierId: { type: "reference", referenceEntity: "supplier", aliases: ["supplier_id", "vendor_id"] },
    total_amount: { type: "number", aliases: ["totalAmount"] },
    order_date: { type: "date", aliases: ["orderDate"] },
    status: { type: "string" },
    currency: { type: "string" },
  }),
  invoice: entity("invoice", "Fatura", {
    customerId: { type: "reference", referenceEntity: "customer", aliases: ["customer_id"] },
    invoice_number: { type: "string", aliases: ["invoiceNumber"] },
    amount: { type: "number" },
    invoice_date: { type: "date", aliases: ["invoiceDate"] },
    due_date: { type: "date", aliases: ["dueDate"] },
    currency: { type: "string" },
    status: { type: "string" },
  }),
  payment: entity("payment", "Ödeme / tahsilat", {
    invoiceId: { type: "reference", referenceEntity: "invoice", aliases: ["invoice_id"] },
    customerId: { type: "reference", referenceEntity: "customer", aliases: ["customer_id"] },
    amount: { type: "number" },
    paid_at: { type: "date", aliases: ["paidAt"] },
    currency: { type: "string" },
    status: { type: "string" },
  }),
  account: entity("account", "Muhasebe hesabı veya cari hesap", {
    name: { type: "string" },
    type: { type: "string", aliases: ["account_type"] },
    balance: { type: "number" },
    currency: { type: "string" },
    status: { type: "string" },
  }),
  project: entity("project", "Proje", {
    name: { type: "string" },
    customerId: { type: "reference", referenceEntity: "customer", aliases: ["customer_id"] },
    status: { type: "string" },
    start_date: { type: "date", aliases: ["startDate"] },
    end_date: { type: "date", aliases: ["endDate"] },
    budget: { type: "number" },
    actual_cost: { type: "number", description: "Bugüne kadar gerçekleşen maliyet", aliases: ["actualCost"] },
    progress_pct: { type: "number", description: "Tamamlanma yüzdesi 0–100", aliases: ["progressPct", "percent_complete"] },
    forecast_end: { type: "date", description: "Güncel tahmini bitiş", aliases: ["forecastEnd"] },
    currency: { type: "string" },
  }),
  inventory: entity("inventory", "Stok / envanter bakiyesi", {
    productId: { type: "reference", referenceEntity: "product", aliases: ["product_id"] },
    warehouse_id: { type: "string", aliases: ["warehouseId"] },
    quantity: { type: "number" },
    unit_cost: { type: "number", aliases: ["unitCost"] },
    currency: { type: "string" },
  }),
  order_line: entity("order_line", "Sipariş / satış satırı (ürün bazında miktar, tutar ve maliyet)", {
    orderId: { type: "reference", referenceEntity: "order", aliases: ["order_id"] },
    productId: { type: "reference", referenceEntity: "product", aliases: ["product_id"] },
    quantity: { type: "number", aliases: ["qty"] },
    line_amount: { type: "number", description: "Satır geliri (miktar × birim fiyat, indirim sonrası)", aliases: ["lineAmount", "amount"] },
    unit_cost: { type: "number", aliases: ["unitCost"] },
    order_date: { type: "date", aliases: ["orderDate", "date"] },
    currency: { type: "string" },
    status: { type: "string" },
  }),
  production_run: entity("production_run", "Üretim çalışması (hat/makine, planlı süre, duruş, adet)", {
    line: { type: "string", aliases: ["machine", "hat"] },
    run_date: { type: "date", aliases: ["runDate", "date"] },
    planned_minutes: { type: "number", aliases: ["plannedMinutes"] },
    downtime_minutes: { type: "number", aliases: ["downtimeMinutes"] },
    ideal_cycle_seconds: { type: "number", aliases: ["idealCycleSeconds"] },
    total_units: { type: "number", aliases: ["totalUnits"] },
    good_units: { type: "number", aliases: ["goodUnits"] },
  }),
  resource_usage: entity("resource_usage", "Kapasite kullanımı (oda/yatak/araç/koltuk; günlük kapasite ve kullanım)", {
    resource: { type: "string" },
    usage_date: { type: "date", aliases: ["usageDate", "date"] },
    capacity: { type: "number" },
    used: { type: "number" },
    revenue: { type: "number" },
    currency: { type: "string" },
  }),
  shipment: entity("shipment", "Sevkiyat / teslimat (söz verilen ve gerçekleşen tarih)", {
    orderId: { type: "reference", referenceEntity: "order", aliases: ["order_id"] },
    promised_date: { type: "date", aliases: ["promisedDate"] },
    delivered_date: { type: "date", aliases: ["deliveredDate"] },
    carrier: { type: "string", aliases: ["route"] },
    status: { type: "string" },
    // Eklemeli alanlar (sürüm değişmez): sipariş karşılama, OTIF, hasar ve maliyet.
    shipped_date: { type: "date", aliases: ["shippedDate", "dispatch_date"] },
    quantity_ordered: { type: "number", aliases: ["quantityOrdered", "ordered_qty", "units_ordered"] },
    quantity_delivered: { type: "number", aliases: ["quantityDelivered", "delivered_qty", "units_delivered"] },
    damaged: { type: "boolean", aliases: ["is_damaged", "hasarli"] },
    shipment_cost: { type: "number", aliases: ["shipmentCost", "freight_cost"] },
    currency: { type: "string" },
  }),
  asset_failure: entity("asset_failure", "Ekipman arızası (başlangıç, onarım bitişi, neden)", {
    asset: { type: "string", aliases: ["equipment"] },
    failure_start: { type: "date", aliases: ["failureStart"] },
    failure_end: { type: "date", aliases: ["failureEnd", "repair_end"] },
    cause: { type: "string" },
  }),
  cash_movement: entity("cash_movement", "Nakit hareketi (giriş/çıkış; gerçekleşen veya planlanan)", {
    movement_date: { type: "date", aliases: ["movementDate", "date"] },
    direction: { type: "string", description: "inflow | outflow", aliases: ["type"] },
    amount: { type: "number" },
    currency: { type: "string" },
    category: { type: "string" },
  }),
  shift: entity("shift", "Vardiya (gereken ve planlanan personel)", {
    slot: { type: "string" },
    location: { type: "string", aliases: ["unit"] },
    required_staff: { type: "number", aliases: ["requiredStaff"] },
    scheduled_staff: { type: "number", aliases: ["scheduledStaff"] },
    slot_hours: { type: "number", aliases: ["slotHours"] },
    hourly_cost: { type: "number", aliases: ["hourlyCost"] },
    currency: { type: "string" },
  }),
  measurement: entity("measurement", "Zaman damgalı ölçüm (sensör, sayaç, sayısal gösterge)", {
    metric: { type: "string", required: true, aliases: ["name", "gosterge"] },
    observed_at: { type: "date", required: true, aliases: ["observedAt", "date"] },
    value: { type: "number", required: true },
  }),
  zone_balance: entity("zone_balance", "Şebeke bölgesi su dengesi (sisteme giren, faturalanan; dönem toplamı)", {
    zone: { type: "string", aliases: ["dma"] },
    period_end: { type: "date", aliases: ["periodEnd", "date"] },
    system_input: { type: "number", aliases: ["systemInput"] },
    billed: { type: "number" },
    unbilled_authorized: { type: "number", aliases: ["unbilledAuthorized"] },
    length_km: { type: "number", aliases: ["lengthKm"] },
    period_days: { type: "number", aliases: ["periodDays"] },
    unit_value: { type: "number", aliases: ["unitValue"] },
    currency: { type: "string" },
  }),
  price_history: entity("price_history", "Dönemsel birim maliyet ve satış fiyatı (ürün/ürün grubu)", {
    product: { type: "string", aliases: ["name"] },
    period: { type: "date" },
    unit_cost: { type: "number", aliases: ["unitCost"] },
    unit_price: { type: "number", aliases: ["unitPrice"] },
    currency: { type: "string" },
  }),
  production_batch: entity("production_batch", "Gıda üretim partisi (hammadde, fire, çıktı, kalite, enerji, maliyet)", {
    batch_date: { type: "date", required: true, aliases: ["batchDate", "production_date", "date"] },
    production_order_id: { type: "string", aliases: ["production_order", "work_order"] },
    product: { type: "string", aliases: ["product_code", "sku"] },
    line: { type: "string", aliases: ["oven", "hat"] },
    planned_units: { type: "number", aliases: ["plannedUnits", "batch_planned_units"] },
    good_units: { type: "number", aliases: ["goodUnits", "batch_good_units"] },
    output_units: { type: "number", aliases: ["outputUnits", "produced_units"] },
    defective_units: { type: "number", aliases: ["defectiveUnits", "rejected_units"] },
    unsold_units: { type: "number", aliases: ["unsoldUnits", "returned_units"] },
    raw_material_input: { type: "number", description: "Kullanılan hammadde miktarı (weight_unit)", aliases: ["rawMaterialInput", "raw_material_input_kg"] },
    raw_material_waste: { type: "number", description: "Fire hammadde (weight_unit)", aliases: ["rawMaterialWaste", "raw_material_waste_kg"] },
    output_weight: { type: "number", description: "Çıktı ürün ağırlığı (weight_unit)", aliases: ["outputWeight", "output_weight_kg"] },
    weight_unit: { type: "string", description: "kg | g | t (boşsa kg)", aliases: ["weightUnit"] },
    energy_consumed: { type: "number", aliases: ["energyConsumed", "energy_kwh"] },
    energy_unit: { type: "string", description: "kWh | Wh | MWh (boşsa kWh)", aliases: ["energyUnit"] },
    production_cost: { type: "number", aliases: ["productionCost"] },
    currency: { type: "string" },
  }),
  trip: entity("trip", "Sefer / rota (araç, mesafe, boş mesafe, yük, kapasite, yakıt, maliyet)", {
    trip_date: { type: "date", required: true, aliases: ["tripDate", "departure_date", "date"] },
    vehicle_id: { type: "string", aliases: ["vehicleId", "plate"] },
    route: { type: "string" },
    total_distance: { type: "number", aliases: ["totalDistance", "total_km"] },
    empty_distance: { type: "number", aliases: ["emptyDistance", "empty_km"] },
    distance_unit: { type: "string", description: "km | mi (boşsa km)", aliases: ["distanceUnit"] },
    load_weight: { type: "number", aliases: ["loadWeight", "load_kg"] },
    capacity_weight: { type: "number", aliases: ["capacityWeight", "capacity_kg"] },
    weight_unit: { type: "string", description: "kg | g | t (boşsa kg)", aliases: ["weightUnit"] },
    fuel_consumed: { type: "number", aliases: ["fuelConsumed"] },
    fuel_unit: { type: "string", description: "l | kg", aliases: ["fuelUnit"] },
    trip_cost: { type: "number", aliases: ["tripCost", "cost"] },
    currency: { type: "string" },
  }),
  flight_leg: entity("flight_leg", "Uçuş bacağı (planlı/gerçekleşen kalkış-varış, durum, kapasite, yolcu, mesafe, yakıt, bagaj)", {
    flight_number: { type: "string", aliases: ["flightNumber", "flight_no"] },
    origin: { type: "string" },
    destination: { type: "string" },
    scheduled_departure: { type: "date", required: true, aliases: ["scheduledDeparture", "std"] },
    actual_departure: { type: "date", aliases: ["actualDeparture", "atd"] },
    scheduled_arrival: { type: "date", aliases: ["scheduledArrival", "sta"] },
    actual_arrival: { type: "date", aliases: ["actualArrival", "ata"] },
    status: { type: "string", required: true, description: "operated | cancelled | diverted | scheduled" },
    seats_offered: { type: "number", aliases: ["seatsOffered", "seat_capacity"] },
    passengers: { type: "number", aliases: ["pax", "passengers_boarded"] },
    distance: { type: "number", aliases: ["distance_km", "stage_length"] },
    distance_unit: { type: "string", description: "km | mi (boşsa km)", aliases: ["distanceUnit"] },
    fuel_consumed: { type: "number", aliases: ["fuelConsumed", "fuel_kg"] },
    fuel_unit: { type: "string", description: "kg | t | lb (boşsa kg); litre kabul edilmez", aliases: ["fuelUnit"] },
    mishandled_bags: { type: "number", aliases: ["mishandledBags"] },
  }),
  aircraft_turnaround: entity("aircraft_turnaround", "Uçak yer dönüşü (on-block → off-block)", {
    on_block_at: { type: "date", required: true, aliases: ["onBlockAt", "on_block"] },
    off_block_at: { type: "date", aliases: ["offBlockAt", "off_block"] },
    station: { type: "string", aliases: ["airport"] },
    aircraft_type: { type: "string", aliases: ["aircraftType"] },
  }),
  care_unit_period: {
    ...entity("care_unit_period", "Sağlık birimi dönem özeti — yalnızca toplulaştırılmış, anonim sayımlar", {
      period_start: { type: "date", required: true, aliases: ["periodStart"] },
      period_end: { type: "date", required: true, aliases: ["periodEnd"] },
      department: { type: "string", required: true, aliases: ["unit", "ward", "clinic"] },
      scheduled_appointments: { type: "number" },
      no_show_appointments: { type: "number" },
      cancelled_appointments: { type: "number" },
      patients_served: { type: "number" },
      total_wait_minutes: { type: "number" },
      occupied_bed_days: { type: "number" },
      available_bed_days: { type: "number" },
      inpatient_bed_days: { type: "number" },
      discharges: { type: "number" },
      readmissions_30d: { type: "number" },
      completed_care_processes: { type: "number" },
      started_care_processes: { type: "number" },
      satisfaction_score_sum: { type: "number" },
      survey_responses: { type: "number" },
    }),
    forbiddenFieldPattern: PERSONAL_HEALTH_FIELD_PATTERN,
  },
  service_request: entity("service_request", "Kamu hizmet talebi / başvuru (açılış, çözüm, SLA son tarihi)", {
    created_at: { type: "date", required: true, aliases: ["createdAt", "opened_at", "application_date"] },
    resolved_at: { type: "date", aliases: ["resolvedAt", "closed_at", "completed_at"] },
    sla_due_at: { type: "date", aliases: ["slaDueAt", "due_at"] },
    status: { type: "string" },
    channel: { type: "string" },
    unit: { type: "string", aliases: ["department"] },
    category: { type: "string", aliases: ["service_type"] },
  }),
  procurement_process: entity("procurement_process", "Satın alma / ihale süreci (başlangıç, tamamlanma)", {
    started_at: { type: "date", required: true, aliases: ["startedAt", "requisition_date"] },
    completed_at: { type: "date", aliases: ["completedAt", "contract_date"] },
    status: { type: "string" },
    procurement_method: { type: "string", aliases: ["method"] },
    amount: { type: "number" },
    currency: { type: "string" },
  }),
  budget_line: entity("budget_line", "Bütçe gerçekleşme satırı (dönem, kalem, ödenek, harcama)", {
    period_start: { type: "date", required: true, aliases: ["periodStart"] },
    period_end: { type: "date", required: true, aliases: ["periodEnd"] },
    budget_item: { type: "string", aliases: ["budgetItem", "line_item"] },
    unit: { type: "string", aliases: ["department"] },
    approved_budget: { type: "number", aliases: ["approvedBudget", "appropriation"] },
    actual_expenditure: { type: "number", aliases: ["actualExpenditure", "spent"] },
    currency: { type: "string" },
  }),
  event: entity("event", "Süreç veya iş olayı", {
    event_type: { type: "string", required: true, aliases: ["eventType", "type"] },
    occurred_at: { type: "date", required: true, aliases: ["occurredAt", "timestamp"] },
    subject_ref: { type: "string", aliases: ["subjectRef", "subject"] },
    correlation_id: { type: "string", aliases: ["correlationId"] },
  }),
};

function normalizedName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const FIELD_ALIAS_INDEX = new Map<string, Map<string, string>>();
for (const contract of Object.values(CANONICAL_CONTRACTS)) {
  const index = new Map<string, string>();
  for (const [field, spec] of Object.entries(contract.fields)) {
    index.set(normalizedName(field), field);
    for (const alias of spec.aliases ?? []) index.set(normalizedName(alias), field);
  }
  FIELD_ALIAS_INDEX.set(contract.entity, index);
}

export function resolveContractField(
  entityName: CanonicalEntity,
  field: string
): { canonicalField: string; spec: CanonicalFieldContract } | null {
  const index = FIELD_ALIAS_INDEX.get(entityName);
  if (!index) return null;
  const canonical = index.get(normalizedName(field));
  if (!canonical) return null;
  return { canonicalField: canonical, spec: CANONICAL_CONTRACTS[entityName].fields[canonical] };
}

/** Bilinen alias'ı kanonik ada çevirir; endüstriye özel bilinmeyen alanı korur. */
export function canonicalFieldName(entityName: CanonicalEntity, field: string): string {
  return resolveContractField(entityName, field)?.canonicalField ?? field;
}

function normalizeString(value: unknown, maxLength = 2_000): string | null {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return null;
  const text = String(value).trim();
  return text.length === 0 || text.length > maxLength ? null : text;
}

function normalizeNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return null;
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function validateCanonicalRecord(record: CanonicalRecord): ContractValidationResult {
  const violations: ContractViolation[] = [];
  const externalId =
    typeof record.externalId === "string" || typeof record.externalId === "number"
      ? String(record.externalId).trim()
      : "";

  if (!externalId) {
    violations.push({
      code: "MISSING_EXTERNAL_ID",
      field: "externalId",
      message: "Kaynağın dış kimliği boş.",
    });
  } else if (externalId.length > 300) {
    violations.push({
      code: "INVALID_EXTERNAL_ID",
      field: "externalId",
      message: "Dış kimlik 300 karakteri aşamaz.",
    });
  }

  let sourceUpdatedAt = record.sourceUpdatedAt;
  if (sourceUpdatedAt !== null) {
    sourceUpdatedAt = normalizeDate(sourceUpdatedAt);
    if (!sourceUpdatedAt) {
      violations.push({
        code: "INVALID_SOURCE_UPDATED_AT",
        field: "sourceUpdatedAt",
        message: "Kaynak güncelleme zamanı geçerli bir tarih değil.",
      });
    }
  }

  const fields: CanonicalRecord["fields"] = {};
  const canonicalKeys = new Set<string>();
  const contract = CANONICAL_CONTRACTS[record.entity];
  for (const [name, raw] of Object.entries(record.fields)) {
    if (contract.forbiddenFieldPattern?.test(name)) {
      // Değer kopyalanmaz; kayıt kişisel veri taşıdığı için reddedilir.
      violations.push({
        code: "PERSONAL_DATA_FIELD",
        field: name,
        message: `'${name}' kişisel veri alanı bu anonim sözleşmede kabul edilmez.`,
      });
      continue;
    }
    const resolved = resolveContractField(record.entity, name);
    const targetName = resolved?.canonicalField ?? name;
    if (canonicalKeys.has(targetName)) {
      violations.push({
        code: "DUPLICATE_CANONICAL_FIELD",
        field: targetName,
        message: `'${targetName}' kanonik alanı birden fazla kaynak alanıyla eşlenmiş.`,
      });
      continue;
    }
    canonicalKeys.add(targetName);

    if (raw === null || raw === undefined) {
      fields[targetName] = null;
    } else {
      if (!resolved) {
        fields[targetName] = raw;
        continue;
      }
      const { spec } = resolved;
      let normalized: string | number | boolean | null = null;
      let errorCode: ContractViolationCode = "INVALID_FIELD_TYPE";
      let errorMessage = `'${name}' alanı ${spec.type} tipinde olmalı.`;

      if (spec.type === "string") {
        normalized = normalizeString(raw);
      } else if (spec.type === "number") {
        normalized = normalizeNumber(raw);
      } else if (spec.type === "boolean") {
        normalized = normalizeBoolean(raw);
      } else if (spec.type === "date") {
        normalized = normalizeDate(raw);
        errorCode = "INVALID_DATE";
        errorMessage = `'${name}' alanı geçerli bir tarih olmalı.`;
      } else {
        normalized = normalizeString(raw, 300);
        errorCode = "INVALID_REFERENCE";
        errorMessage = `'${name}' alanı ${spec.referenceEntity ?? "varlık"} referansı olmalı.`;
      }

      if (normalized === null) {
        violations.push({ code: errorCode, field: targetName, message: errorMessage });
        fields[targetName] = raw;
      } else {
        fields[targetName] = normalized;
      }
    }
  }

  for (const [canonicalField, spec] of Object.entries(contract.fields)) {
    if (!spec.required) continue;
    const value = fields[canonicalField];
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
      violations.push({
        code: "REQUIRED_FIELD_MISSING",
        field: canonicalField,
        message: `Zorunlu kanonik alan '${canonicalField}' eksik veya boş.`,
      });
    }
  }

  return {
    record:
      violations.length === 0
        ? {
            ...record,
            externalId,
            sourceUpdatedAt,
            fields,
          }
        : null,
    violations,
  };
}

export function partitionCanonicalRecords(records: CanonicalRecord[]): {
  accepted: CanonicalRecord[];
  rejected: Array<{ record: CanonicalRecord; violations: ContractViolation[] }>;
} {
  const accepted: CanonicalRecord[] = [];
  const rejected: Array<{ record: CanonicalRecord; violations: ContractViolation[] }> = [];
  for (const record of records) {
    const result = validateCanonicalRecord(record);
    if (result.record) accepted.push(result.record);
    else rejected.push({ record, violations: result.violations });
  }
  return { accepted, rejected };
}

function lastPathSegment(path: string): string {
  const parts = path.split(".");
  return (parts[parts.length - 1] ?? path).replace(/\[\]$/, "");
}

/** Kaynak alan adlarını kullanır; gözlenen değerleri veya örnek veriyi taşımaz. */
export function suggestCanonicalMappings(
  entityName: CanonicalEntity,
  observedFields: ObservedSourceField[]
): MappingSuggestion[] {
  const contract = CANONICAL_CONTRACTS[entityName];
  const suggestions: MappingSuggestion[] = [];
  const usedPaths = new Set<string>();

  for (const [canonicalField, spec] of Object.entries(contract.fields)) {
    const targetNames = new Map<string, MappingSuggestion["reason"]>();
    targetNames.set(normalizedName(canonicalField), "exact");
    for (const alias of spec.aliases ?? []) targetNames.set(normalizedName(alias), "alias");

    let match: MappingSuggestion | null = null;
    for (const observed of observedFields) {
      if (usedPaths.has(observed.path)) continue;
      const segment = normalizedName(lastPathSegment(observed.path));
      const reason = targetNames.get(segment);
      if (!reason) continue;
      const confidence = reason === "exact" ? 1 : 0.9;
      if (!match || confidence > match.confidence) {
        match = { canonicalField, sourcePath: observed.path, confidence, reason };
      }
    }
    if (match) {
      usedPaths.add(match.sourcePath);
      suggestions.push(match);
    }
  }
  return suggestions.sort((a, b) => a.canonicalField.localeCompare(b.canonicalField));
}
