import { getDb, migrate } from "../client";

/**
 * Kurum maruziyet profili: dış sinyallerin kurumla ilgisini hesaplamak için kurumun BEYAN ettiği ülke, bölge, girdi,
 * ürün, tedarikçi, müşteri, yazılım bileşeni ve satıcı listesi. Kurum (org_id) kapsamlıdır; muhasebe/KPI verisiyle
 * karıştırılmaz. Boş profil = "bilinmiyor"; ilgililik nötr hesaplanır, veri uydurulmaz.
 */

export interface SoftwareComponent {
  ecosystem: string;
  name: string;
  version: string | null;
}

export interface OrgExposure {
  /** Faaliyet ülkeleri (ISO-2/ISO-3). */
  countries: string[];
  /** Faaliyet/ilgi bölgeleri (serbest metin: Karadeniz, Kızıldeniz, Avrupa…). */
  regions: string[];
  /** İthal/kritik girdiler (emtia anahtar kelimeleri: steel, aluminium, wheat, jet_fuel…). */
  inputs: string[];
  products: string[];
  suppliers: { name: string; country: string }[];
  customers: { segment: string; country: string }[];
  softwareComponents: SoftwareComponent[];
  /** Yazılım/donanım satıcıları ve ürünleri (KEV/NVD eşleşmesi için: "Microsoft Exchange", "Fortinet"…). */
  vendors: string[];
  /** Kurumun ek sektörleri (ABYS sektör kimlikleri). */
  extraSectors: string[];
}

export const EMPTY_EXPOSURE: OrgExposure = { countries: [], regions: [], inputs: [], products: [], suppliers: [], customers: [], softwareComponents: [], vendors: [], extraSectors: [] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown, max: number, maxLen = 80) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => x && x.length <= maxLen))].slice(0, max) : [];

export const OSV_ECOSYSTEMS = ["npm", "PyPI", "Maven", "Go", "NuGet", "crates.io", "RubyGems", "Packagist", "Pub", "Hex", "Hackage", "CRAN"] as const;

/** Doğrulama + normalizasyon. Hatalar kullanıcıya listelenir. */
export function normalizeExposure(raw: unknown): { ok: true; exposure: OrgExposure } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const r = isObj(raw) ? raw : {};
  const countries = list(r.countries, 30, 20).map((c) => c.toUpperCase());
  if (countries.some((c) => !/^[A-Z]{2,3}$/.test(c))) errors.push("Ülke kodları ISO-2/ISO-3 harf olmalı.");
  const pairs = (v: unknown, a: string, b: string, max: number) =>
    (Array.isArray(v) ? v : []).filter(isObj).slice(0, max).map((x) => ({ [a]: String(x[a] ?? "").trim().slice(0, 80), [b]: String(x[b] ?? "").trim().toUpperCase().slice(0, 3) })).filter((x) => x[a]);
  const suppliers = pairs(r.suppliers, "name", "country", 50) as { name: string; country: string }[];
  const customers = pairs(r.customers, "segment", "country", 50) as { segment: string; country: string }[];
  if ([...suppliers, ...customers].some((x) => x.country && !/^[A-Z]{2,3}$/.test(x.country))) errors.push("Tedarikçi/müşteri ülke kodu ISO-2/ISO-3 olmalı.");
  const components: SoftwareComponent[] = [];
  for (const c of (Array.isArray(r.softwareComponents) ? r.softwareComponents : []).slice(0, 100)) {
    if (!isObj(c)) continue;
    const ecosystem = String(c.ecosystem ?? "").trim();
    const name = String(c.name ?? "").trim();
    const version = typeof c.version === "string" && c.version.trim() ? c.version.trim().slice(0, 40) : null;
    if (!name) continue;
    if (!(OSV_ECOSYSTEMS as readonly string[]).includes(ecosystem)) { errors.push(`Bilinmeyen paket ekosistemi: ${ecosystem.slice(0, 20)} (izinli: ${OSV_ECOSYSTEMS.join(", ")})`); continue; }
    if (name.length > 120 || !/^[\w@./:\-]+$/.test(name)) { errors.push(`Geçersiz paket adı: ${name.slice(0, 30)}`); continue; }
    components.push({ ecosystem, name, version });
  }
  const exposure: OrgExposure = {
    countries,
    regions: list(r.regions, 20, 60),
    inputs: list(r.inputs, 40, 60).map((x) => x.toLowerCase()),
    products: list(r.products, 40, 80),
    suppliers,
    customers,
    softwareComponents: components,
    vendors: list(r.vendors, 40, 80),
    extraSectors: list(r.extraSectors, 10, 40),
  };
  return errors.length ? { ok: false, errors } : { ok: true, exposure };
}

export async function getOrgExposure(orgId: string): Promise<OrgExposure & { updatedAt: string | null; updatedBy: string | null }> {
  await migrate();
  const r = await getDb().query<{ profile: unknown; updated_at: string | Date; updated_by: string }>("SELECT profile, updated_at, updated_by FROM external_org_exposure WHERE org_id = $1", [orgId]);
  const row = r.rows[0];
  if (!row) return { ...EMPTY_EXPOSURE, updatedAt: null, updatedBy: null };
  const n = normalizeExposure(row.profile);
  return { ...(n.ok ? n.exposure : EMPTY_EXPOSURE), updatedAt: new Date(row.updated_at).toISOString(), updatedBy: row.updated_by };
}

export async function saveOrgExposure(orgId: string, exposure: OrgExposure, actor: string): Promise<void> {
  await migrate();
  await getDb().query(
    `INSERT INTO external_org_exposure (org_id, profile, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (org_id) DO UPDATE SET profile = EXCLUDED.profile, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [orgId, JSON.stringify(exposure), actor]
  );
}
