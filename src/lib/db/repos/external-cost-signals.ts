import { getDb, migrate } from "../client";
import { getOrgExposure } from "./external-exposure";
import { buildExternalCostSignals, type PriceObservation } from "@/lib/intelligence/external-cost-signals";

/**
 * Kurumun toplanmış emtia/enerji fiyat gözlemleri (son 18 ay, reddedilenler hariç).
 * Gözlemler yalnızca lisans kapısından geçmiş sağlayıcılardan gelir; org_id oturumdan.
 */
export async function loadExternalCostSignals(orgId: string, now = Date.now()) {
  await migrate();
  const since = new Date(now - 548 * 86_400_000).toISOString();
  const rows = await getDb().query<{
    provider: string;
    source_name: string;
    source_uri: string;
    attribution_text: string;
    observed_at: string | Date;
    topic: string;
    payload: Record<string, unknown>;
  }>(
    `SELECT s.provider, s.name AS source_name, o.source_uri, o.attribution_text, o.observed_at, o.topic, o.payload
       FROM external_context_observations o
       JOIN external_context_sources s ON s.id = o.source_id AND s.org_id = o.org_id
      WHERE o.org_id = $1
        AND o.observed_at >= $2
        AND o.payload->'signal'->>'category' IN ('commodity_price', 'energy_price')
        AND NOT EXISTS (
          SELECT 1 FROM external_context_reviews r
           WHERE r.org_id = o.org_id AND r.observation_id = o.id AND r.decision = 'rejected'
             AND r.created_at = (SELECT max(r2.created_at) FROM external_context_reviews r2
                                  WHERE r2.org_id = o.org_id AND r2.observation_id = o.id))
      ORDER BY o.observed_at DESC
      LIMIT 2000`,
    [orgId, since]
  );
  const observations: PriceObservation[] = rows.rows.map((r) => ({
    provider: r.provider,
    sourceName: r.source_name,
    sourceUri: r.source_uri,
    attributionText: r.attribution_text,
    observedAt: new Date(r.observed_at).toISOString(),
    payload: { ...r.payload, topic: r.topic },
  }));
  const exposure = await getOrgExposure(orgId);
  return buildExternalCostSignals(observations, { inputs: exposure.inputs, now });
}
