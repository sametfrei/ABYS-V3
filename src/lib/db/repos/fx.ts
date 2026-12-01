import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "../client";
import { DEFAULT_FX_SETTINGS, type FxBulletin, type FxProviderDetail, type FxRateType, type FxSettings } from "@/lib/fx/types";

export async function saveBulletin(provider: string, bulletin: FxBulletin | { date: string; absent: true }): Promise<void> {
  await migrate();
  await getDb().transaction(async (tx: Transaction) => {
    if ("absent" in bulletin) {
      await tx.query(
        `INSERT INTO fx_bulletins (provider, bulletin_date, status) VALUES ($1, $2, 'absent')
         ON CONFLICT (provider, bulletin_date) DO UPDATE SET status = CASE WHEN fx_bulletins.status = 'published' THEN 'published' ELSE 'absent' END,
           fetched_at = CASE WHEN fx_bulletins.status = 'published' THEN fx_bulletins.fetched_at ELSE now() END`,
        [provider, bulletin.date]
      );
      return;
    }
    await tx.query(
      `INSERT INTO fx_bulletins (provider, bulletin_date, status, bulletin_no, source_url) VALUES ($1, $2, 'published', $3, $4)
       ON CONFLICT (provider, bulletin_date) DO UPDATE SET status = 'published', bulletin_no = EXCLUDED.bulletin_no, source_url = EXCLUDED.source_url, fetched_at = now()`,
      [provider, bulletin.date, bulletin.bulletinNo, bulletin.sourceUrl]
    );
    for (const r of bulletin.rates) {
      for (const [type, value] of [["forex_buying", r.forexBuying], ["forex_selling", r.forexSelling], ["reference", r.reference ?? null]] as const) {
        if (value === null) continue;
        await tx.query(
          `INSERT INTO fx_rates (provider, bulletin_date, currency, rate_type, rate, unit, provider_details) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (provider, bulletin_date, currency, rate_type) DO NOTHING`,
          [provider, bulletin.date, r.currency, type, value / r.unit, r.unit, r.providerDetails && r.providerDetails.length > 0 ? JSON.stringify(r.providerDetails) : null]
        );
      }
    }
  });
}

export interface KnownBulletin {
  date: string;
  status: "published" | "absent";
  fetchedAt: number;
}

export async function getKnownBulletins(provider: string, from: string, to: string): Promise<Map<string, KnownBulletin>> {
  await migrate();
  const r = await getDb().query<{ d: string; status: "published" | "absent"; fetched_at: string | Date }>(
    `SELECT bulletin_date::text AS d, status, fetched_at FROM fx_bulletins WHERE provider = $1 AND bulletin_date BETWEEN $2 AND $3`,
    [provider, from, to]
  );
  return new Map(r.rows.map((x) => [x.d, { date: x.d, status: x.status, fetchedAt: new Date(x.fetched_at).getTime() }]));
}

export interface StoredRate {
  rate: number;
  bulletinDate: string;
  bulletinNo: string | null;
  /** Yalnızca Frankfurter satırlarında; diğerlerinde bulunmaz. */
  providerDetails?: FxProviderDetail[];
}

/** `cutoff` tarihine kadar (dahil) yayımlanmış en son bülten kuru (birim başına). */
export async function latestRate(provider: string, currency: string, rateType: FxRateType, cutoff: string): Promise<StoredRate | null> {
  await migrate();
  const r = await getDb().query<{ rate: string; d: string; no: string | null; details: FxProviderDetail[] | null }>(
    `SELECT x.rate::text AS rate, x.bulletin_date::text AS d, b.bulletin_no AS no, x.provider_details AS details
       FROM fx_rates x JOIN fx_bulletins b ON b.provider = x.provider AND b.bulletin_date = x.bulletin_date
      WHERE x.provider = $1 AND x.currency = $2 AND x.rate_type = $3 AND x.bulletin_date <= $4
      ORDER BY x.bulletin_date DESC LIMIT 1`,
    [provider, currency, rateType, cutoff]
  );
  const row = r.rows[0];
  return row ? { rate: Number(row.rate), bulletinDate: row.d, bulletinNo: row.no, ...(row.details ? { providerDetails: row.details } : {}) } : null;
}

export async function latestPublishedDate(provider: string): Promise<string | null> {
  await migrate();
  const r = await getDb().query<{ d: string | null }>(`SELECT max(bulletin_date)::text AS d FROM fx_bulletins WHERE provider = $1 AND status = 'published'`, [provider]);
  return r.rows[0]?.d ?? null;
}

export async function getFxSettings(orgId: string): Promise<FxSettings> {
  await migrate();
  const r = await getDb().query<{ base_currency: string; provider: string; rate_type: FxRateType; max_staleness_days: number; same_day_rule: boolean }>(
    "SELECT base_currency, provider, rate_type, max_staleness_days, same_day_rule FROM fx_settings WHERE org_id = $1",
    [orgId]
  );
  const row = r.rows[0];
  if (!row) return { ...DEFAULT_FX_SETTINGS };
  return { baseCurrency: row.base_currency, provider: row.provider, rateType: row.rate_type, maxStalenessDays: Number(row.max_staleness_days), sameDayRule: row.same_day_rule };
}

export async function saveFxSettings(orgId: string, actor: string, s: FxSettings): Promise<FxSettings> {
  await migrate();
  await getDb().query(
    `INSERT INTO fx_settings (org_id, base_currency, provider, rate_type, max_staleness_days, same_day_rule, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (org_id) DO UPDATE SET base_currency = EXCLUDED.base_currency, provider = EXCLUDED.provider, rate_type = EXCLUDED.rate_type,
       max_staleness_days = EXCLUDED.max_staleness_days, same_day_rule = EXCLUDED.same_day_rule, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [orgId, s.baseCurrency, s.provider, s.rateType, s.maxStalenessDays, s.sameDayRule, actor]
  );
  return getFxSettings(orgId);
}
