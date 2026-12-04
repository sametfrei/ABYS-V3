"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { t, type Locale } from "@/lib/i18n";
import { pickDefaultForecastLabel, type ForecastDefaultCandidate } from "@/lib/forecast-default";

interface LabelRow extends ForecastDefaultCandidate {
  forecastable: boolean;
}

interface Preview {
  label: string;
  horizon: number;
  p50: number;
  p10: number;
  p90: number;
  model: string;
  evidence: string;
}

/**
 * Önizlemede gösterilecek ondalık hane: P10, P50 ve P90 yuvarlandıktan sonra
 * birbirinden ayırt edilebilmeli. Tam sayıya yuvarlamak dar bir aralığı
 * "31 · aralık 31–31" gibi kesinlik iddiasına çeviriyordu (belirsizlik kaybolur).
 * Büyük değerlerde (≥1000) tam sayı yeterlidir; en fazla 3 hane.
 */
export function forecastPreviewDigits(p10: number, p50: number, p90: number): number {
  if (Math.max(Math.abs(p10), Math.abs(p50), Math.abs(p90)) >= 1000 && Math.round(p10) !== Math.round(p90)) return 0;
  for (let digits = 0; digits < 3; digits++) {
    const r = (n: number) => Number(n.toFixed(digits));
    // Ham değerler farklıysa yuvarlanmış halleri de farklı olmalı.
    if ((p10 === p50 || r(p10) !== r(p50)) && (p50 === p90 || r(p50) !== r(p90))) return digits;
  }
  return 3;
}

function fmt(n: number, locale: Locale, digits = 0): string {
  return n.toLocaleString(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: digits });
}

/**
 * Yönetim Merkezi'nde öngörü önizlemesi — gerçek `/api/forecast` ve
 * `/api/anomalies` uçlarına bağlanır. Veri yoksa hiçbir şey göstermez
 * (sahte ölçü/yer tutucu yok).
 */
export function ForecastPreview({ locale }: { locale: Locale }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [anomalyLabels, setAnomalyLabels] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const labelsRes = await fetch("/api/forecast", { cache: "no-store" });
        if (!labelsRes.ok) return;
        const labelsBody = (await labelsRes.json()) as { labels: LabelRow[] };
        // Tahmin ekranıyla aynı kural: en kritik (açık sinyalli) tahmin edilebilir KPI.
        const label = pickDefaultForecastLabel(labelsBody.labels.filter((l) => l.numericPoints >= 6));
        if (!label) return;

        const res = await fetch(`/api/forecast?label=${encodeURIComponent(label.label)}&horizon=1`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as {
          forecast: {
            horizon: number;
            points: { value: number; p10: number; p90: number }[];
            model: string;
            evidence: string;
          } | null;
        };
        const point = body.forecast?.points[0];
        if (cancelled || !point) return;
        setPreview({
          label: label.label,
          horizon: body.forecast?.horizon ?? 1,
          p50: point.value,
          p10: point.p10,
          p90: point.p90,
          model: body.forecast?.model ?? "",
          evidence: body.forecast?.evidence ?? "low",
        });
      } catch {
        // Sessiz: önizleme yardımcı bilgidir, ana ekranı bozmaz.
      }
    })();

    (async () => {
      try {
        const res = await fetch("/api/anomalies", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { flaggedLabels: number };
        if (!cancelled) setAnomalyLabels(body.flaggedLabels ?? 0);
      } catch {
        // Sessiz.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (!preview) return null;
  const digits = forecastPreviewDigits(preview.p10, preview.p50, preview.p90);

  return (
    <div className="mb-6 rounded-xl border border-abys-accent/25 bg-white/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] tracking-widest text-abys-accent font-semibold">
          {t(locale, "commandCenter.forecastEyebrow")}
        </p>
        <Link href="/dashboard/forecast" className="text-[11px] text-abys-accent hover:underline">
          {t(locale, "commandCenter.forecastDetail")}
        </Link>
      </div>
      <p className="text-sm text-abys-ink mt-1">{preview.label}</p>
      <p className="font-mono text-2xl text-abys-navy mt-0.5">
        {fmt(preview.p50, locale, digits)}
        <span className="text-sm text-abys-muted font-sans">
          {" "}
          {t(locale, "commandCenter.forecastExpected")
            .replace("{low}", fmt(preview.p10, locale, digits))
            .replace("{high}", fmt(preview.p90, locale, digits))}
        </span>
      </p>
      <p className="text-[11px] text-abys-muted mt-1">
        {anomalyLabels > 0
          ? t(locale, "commandCenter.forecastAnomaly").replace("{count}", String(anomalyLabels))
          : t(locale, "commandCenter.forecastNoAnomaly")}
      </p>
    </div>
  );
}
