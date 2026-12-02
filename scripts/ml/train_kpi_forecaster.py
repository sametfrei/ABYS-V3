#!/usr/bin/env python3
"""Train an experimental single-series ABYS KPI forecaster.

This is a candidate-generation tool only. It never writes to the ABYS database,
never uploads data, and stores weights/metadata (not raw observations) locally.
"""
from __future__ import annotations

import argparse
import calendar
import csv
import hashlib
import json
import math
import platform
import re
import sys
from datetime import datetime, timezone
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

REQUIRED = {
    "tenant_id", "entity_id", "kpi_id", "period", "value", "unit",
    "currency", "source_id", "source_license", "known_at", "training_use_approved",
    "training_approval_ref", "quality_status",
}
L2 = 1.0
MIN_TRAIN_WINDOWS = 8


class DatasetError(ValueError):
    pass


@dataclass(frozen=True)
class Series:
    tenant_id: str
    entity_id: str
    kpi_id: str
    unit: str
    currency: str
    periods: list[str]
    known_at: list[str]
    values: np.ndarray
    frequency: str
    seasonal_period: int
    raw_sha256: str
    source_ids: list[str]
    source_licenses: list[str]
    training_approval_refs: list[str]
    synthetic_fixture: bool


def period_index(value: str) -> tuple[int, str, int]:
    monthly = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", value)
    if monthly:
        year, month = int(monthly.group(1)), int(monthly.group(2))
        return year * 12 + month - 1, "monthly", 12
    quarterly = re.fullmatch(r"(\d{4})-Q([1-4])", value)
    if quarterly:
        year, quarter = int(quarterly.group(1)), int(quarterly.group(2))
        return year * 4 + quarter - 1, "quarterly", 4
    raise DatasetError(f"Unsupported period '{value}'. Use YYYY-MM or YYYY-Qn.")


def period_end_date(value: str, frequency: str):
    if frequency == "monthly":
        year, month = map(int, value.split("-"))
    else:
        year_text, quarter_text = value.split("-Q")
        year, quarter = int(year_text), int(quarter_text)
        month = quarter * 3
    return datetime(year, month, calendar.monthrange(year, month)[1]).date()


def read_dataset(path: Path, allow_synthetic_fixture: bool) -> Series:
    if not path.is_file():
        raise DatasetError(f"Dataset file not found: {path}")
    raw = path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    try:
        rows = list(csv.DictReader(raw.decode("utf-8-sig").splitlines()))
    except (UnicodeDecodeError, csv.Error) as exc:
        raise DatasetError(f"CSV could not be decoded: {exc}") from exc
    if not rows:
        raise DatasetError("CSV has no observations.")
    headers = set(rows[0])
    missing = sorted(REQUIRED - headers)
    if missing:
        raise DatasetError("Missing required columns: " + ", ".join(missing))

    def unique(field: str) -> str:
        values = {str(row[field]).strip() for row in rows}
        if len(values) != 1 or not next(iter(values), ""):
            raise DatasetError(f"All rows must contain one non-empty {field} value.")
        return next(iter(values))

    tenant_id = unique("tenant_id")
    entity_id = unique("entity_id")
    kpi_id = unique("kpi_id")
    unit = unique("unit")
    currency = unique("currency") if any(str(r["currency"]).strip() for r in rows) else ""
    if any(str(r["currency"]).strip() != currency for r in rows):
        raise DatasetError("Currency differs within one KPI series; normalize first.")

    synthetic = any(str(r["source_license"]).strip().lower() == "synthetic_test_only" for r in rows)
    if synthetic and not allow_synthetic_fixture:
        raise DatasetError("Synthetic fixture detected. Pass --allow-synthetic-fixture for a test-only run.")
    if any(not str(r["source_license"]).strip() for r in rows):
        raise DatasetError("Every row must declare source_license; blank licence metadata is rejected.")
    approval_states = {str(r["training_use_approved"]).strip().lower() for r in rows}
    if len(approval_states) != 1:
        raise DatasetError("training_use_approved must be consistent across the series.")
    approval_state = next(iter(approval_states))
    if synthetic:
        if approval_state != "synthetic_only":
            raise DatasetError("Synthetic rows must use training_use_approved=synthetic_only.")
    elif approval_state not in {"yes", "true"}:
        raise DatasetError("Training use is not approved. Obtain explicit data-owner/licence approval first.")
    if any(not str(r["training_approval_ref"]).strip() for r in rows):
        raise DatasetError("Every row must carry a training_approval_ref (approval record or synthetic fixture marker).")
    if any(not str(r["source_id"]).strip() for r in rows):
        raise DatasetError("Every row must declare source_id.")
    if any(str(r["quality_status"]).strip().lower() not in {"approved", "validated"} for r in rows):
        raise DatasetError("Only approved/validated observations may be used for training.")

    parsed: list[tuple[int, str, float, str, int, Any]] = []
    seen: set[str] = set()
    for row in rows:
        period = str(row["period"]).strip()
        if period in seen:
            raise DatasetError(f"Duplicate period: {period}")
        seen.add(period)
        index, frequency, seasonal = period_index(period)
        try:
            value = float(row["value"])
        except (TypeError, ValueError) as exc:
            raise DatasetError(f"Non-numeric value at {period}") from exc
        if not math.isfinite(value):
            raise DatasetError(f"Non-finite value at {period}")
        known_text = str(row["known_at"]).strip()
        try:
            known_date = datetime.fromisoformat(known_text[:10]).date()
        except ValueError as exc:
            raise DatasetError(f"Invalid known_at date at {period}; use YYYY-MM-DD or an ISO timestamp.") from exc
        if known_date <= period_end_date(period, frequency):
            raise DatasetError(f"known_at must be after the end of its reporting period ({period}).")
        parsed.append((index, period, value, frequency, seasonal, known_date))

    parsed.sort(key=lambda x: x[0])
    frequencies = {x[3] for x in parsed}
    seasonal_values = {x[4] for x in parsed}
    if len(frequencies) != 1 or len(seasonal_values) != 1:
        raise DatasetError("Mixed period frequencies are not allowed in one series.")
    if any(parsed[i][0] - parsed[i - 1][0] != 1 for i in range(1, len(parsed))):
        raise DatasetError("Period gaps found. Resolve missing periods before training.")
    if any(parsed[i][5] <= parsed[i - 1][5] for i in range(1, len(parsed))):
        raise DatasetError("known_at must increase strictly with period. Point-in-time/revision history is not safe for this trainer.")

    return Series(
        tenant_id=tenant_id,
        entity_id=entity_id,
        kpi_id=kpi_id,
        unit=unit,
        currency=currency,
        periods=[x[1] for x in parsed],
        known_at=[x[5].isoformat() for x in parsed],
        values=np.asarray([x[2] for x in parsed], dtype=float),
        frequency=next(iter(frequencies)),
        seasonal_period=next(iter(seasonal_values)),
        raw_sha256=digest,
        source_ids=sorted({str(r["source_id"]).strip() for r in rows}),
        source_licenses=sorted({str(r["source_license"]).strip() for r in rows}),
        training_approval_refs=sorted({str(r["training_approval_ref"]).strip() for r in rows}),
        synthetic_fixture=synthetic,
    )


def features(values: np.ndarray, target_index: int, seasonal_period: int) -> tuple[np.ndarray, list[str]]:
    lags = sorted({1, 2, 3, seasonal_period, 6} - {x for x in [6] if seasonal_period == 4})
    vector = [float(values[target_index - lag]) for lag in lags]
    names = [f"lag_{lag}" for lag in lags]
    for window in sorted({3, seasonal_period}):
        window_values = values[target_index - window:target_index]
        vector.append(float(np.mean(window_values)))
        names.append(f"mean_{window}")
        if window == seasonal_period:
            vector.append(float(np.std(window_values)))
            names.append(f"std_{window}")
    phase = (target_index % seasonal_period) / seasonal_period
    vector.extend([math.sin(2 * math.pi * phase), math.cos(2 * math.pi * phase)])
    names.extend(["season_sin", "season_cos"])
    return np.asarray(vector, dtype=float), names


def fit_ridge(x: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    x_mean = np.mean(x, axis=0)
    x_scale = np.std(x, axis=0)
    x_scale = np.where(x_scale < 1e-12, 1.0, x_scale)
    y_mean = float(np.mean(y))
    y_scale = float(np.std(y))
    if y_scale < 1e-12:
        y_scale = 1.0
    z = (x - x_mean) / x_scale
    yz = (y - y_mean) / y_scale
    design = np.column_stack([np.ones(len(z)), z])
    penalty = np.eye(design.shape[1]) * L2
    penalty[0, 0] = 0.0
    try:
        coef = np.linalg.solve(design.T @ design + penalty, design.T @ yz)
    except np.linalg.LinAlgError as exc:
        raise DatasetError(f"Ridge fit failed: {exc}") from exc
    return {
        "x_mean": x_mean,
        "x_scale": x_scale,
        "y_mean": y_mean,
        "y_scale": y_scale,
        "coef": coef,
    }


def predict(model: dict[str, Any], x: np.ndarray) -> float:
    z = (x - model["x_mean"]) / model["x_scale"]
    standardized = float(np.dot(np.concatenate([[1.0], z]), model["coef"]))
    return standardized * model["y_scale"] + model["y_mean"]


def metrics(actual: list[float], predicted: list[float]) -> dict[str, float | None]:
    a = np.asarray(actual, dtype=float)
    p = np.asarray(predicted, dtype=float)
    errors = a - p
    denom = float(np.sum(np.abs(a)))
    return {
        "points": int(len(a)),
        "mae": float(np.mean(np.abs(errors))),
        "rmse": float(np.sqrt(np.mean(errors ** 2))),
        "wape_pct": float(np.sum(np.abs(errors)) / denom * 100) if denom > 1e-12 else None,
    }


def next_period_label(period: str, frequency: str) -> str:
    if frequency == "monthly":
        year, month = map(int, period.split("-"))
        month += 1
        if month == 13:
            year, month = year + 1, 1
        return f"{year:04d}-{month:02d}"
    year_text, quarter_text = period.split("-Q")
    year, quarter = int(year_text), int(quarter_text) + 1
    if quarter == 5:
        year, quarter = year + 1, 1
    return f"{year:04d}-Q{quarter}"


def predict_ses(values: np.ndarray, alpha: float) -> float:
    if len(values) == 0:
        raise DatasetError("SES requires at least one historical observation.")
    level = float(values[0])
    for value in values[1:]:
        level = alpha * float(value) + (1.0 - alpha) * level
    return level


def predict_linear_trend(values: np.ndarray) -> float:
    n = len(values)
    if n == 0:
        raise DatasetError("Linear trend requires historical observations.")
    if n == 1:
        return float(values[0])
    x_mean = (n - 1) / 2.0
    y_mean = float(np.mean(values))
    x = np.arange(n, dtype=float)
    den = float(np.sum((x - x_mean) ** 2))
    slope = float(np.sum((x - x_mean) * (values - y_mean)) / den) if den else 0.0
    return y_mean + slope * (n - x_mean)


def select_ses_alpha(values: np.ndarray) -> float:
    """Select SES alpha using only the history available at this forecast origin."""
    if len(values) < 4:
        return 0.3
    scored: list[tuple[float, float]] = []
    for alpha in (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
        errors = [
            float(values[t]) - predict_ses(values[:t], alpha)
            for t in range(3, len(values))
        ]
        scored.append((float(np.mean(np.abs(errors))), alpha))
    return min(scored, key=lambda item: (item[0], item[1]))[1]


def baseline_predictions(
    values: np.ndarray, test_start: int, seasonal_period: int
) -> dict[str, list[float]]:
    """Evaluate ABYS baselines and seasonal-naive at identical rolling origins."""
    names = ["naive", "seasonal_naive", "ses", "linear_trend"]
    predictions = {name: [] for name in names}
    for origin in range(test_start, len(values)):
        history = values[:origin]
        if len(history) < seasonal_period:
            raise DatasetError("Seasonal-naive baseline lacks a full seasonal history.")
        predictions["naive"].append(float(history[-1]))
        predictions["seasonal_naive"].append(float(history[-seasonal_period]))
        alpha = select_ses_alpha(history)
        predictions["ses"].append(predict_ses(history, alpha))
        predictions["linear_trend"].append(predict_linear_trend(history))
    return predictions


def validate_training_rights(series: Series, confirm_commercial_rights: bool) -> None:
    """Require an explicit operator acknowledgement for non-synthetic model training."""
    if not series.synthetic_fixture and not confirm_commercial_rights:
        raise DatasetError(
            "Real-data training requires --confirm-commercial-rights-reviewed after checking "
            "the source licence and the data owner's written training permission."
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="One-tenant, one-entity, one-KPI CSV series")
    parser.add_argument("--output", type=Path, default=Path(".data/model-artifacts/abys-kpi-forecaster-v1.json"))
    parser.add_argument("--allow-synthetic-fixture", action="store_true", help="Explicitly allow synthetic_test_only rows for pipeline tests")
    parser.add_argument(
        "--confirm-commercial-rights-reviewed",
        action="store_true",
        help="Confirm a human reviewed commercial training rights and the data owner's written approval",
    )
    args = parser.parse_args()

    try:
        series = read_dataset(args.input, args.allow_synthetic_fixture)
        validate_training_rights(series, args.confirm_commercial_rights_reviewed)
        n = len(series.values)
        min_history = series.seasonal_period
        minimum_points = max(18, 2 * series.seasonal_period + 6)
        if n < minimum_points:
            raise DatasetError(
                f"Insufficient history: {n} observations; initial minimum for {series.frequency} is {minimum_points}."
            )
        test_start = max(min_history + MIN_TRAIN_WINDOWS, int(math.floor(n * 0.70)))
        if n - test_start < 3:
            raise DatasetError("Need at least three chronological holdout periods.")

        actual: list[float] = []
        candidate_predictions: list[float] = []
        feature_names: list[str] = []
        for origin in range(test_start, n):
            x_train, y_train = [], []
            for target in range(min_history, origin):
                x_row, names = features(series.values, target, series.seasonal_period)
                x_train.append(x_row)
                y_train.append(float(series.values[target]))
                feature_names = names
            model = fit_ridge(np.asarray(x_train), np.asarray(y_train))
            x_now, _ = features(series.values, origin, series.seasonal_period)
            candidate_predictions.append(predict(model, x_now))
            actual.append(float(series.values[origin]))

        candidate_metrics = metrics(actual, candidate_predictions)
        baseline_prediction_sets = baseline_predictions(series.values, test_start, series.seasonal_period)
        baseline_metrics = {
            name: metrics(actual, predicted)
            for name, predicted in baseline_prediction_sets.items()
        }
        naive_metrics = baseline_metrics["naive"]
        best_baseline_name = min(
            baseline_metrics,
            key=lambda name: (float(baseline_metrics[name]["mae"]), float(baseline_metrics[name]["rmse"]), name),
        )
        best_baseline_metrics = baseline_metrics[best_baseline_name]
        final_x, final_y = [], []
        for target in range(min_history, n):
            row, _ = features(series.values, target, series.seasonal_period)
            final_x.append(row)
            final_y.append(float(series.values[target]))
        final_model = fit_ridge(np.asarray(final_x), np.asarray(final_y))
        future_x, _ = features(series.values, n, series.seasonal_period)
        next_value = predict(final_model, future_x)
        artifact = {
            "artifact_schema_version": 1,
            "model_id": "abys-kpi-forecaster-ridge-v1",
            "trained_at_utc": datetime.now(timezone.utc).isoformat(),
            "training_script_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "runtime": {"python": platform.python_version(), "numpy": np.__version__},
            "status": "experiment_only_not_promoted",
            "target": {"entity_hash": hashlib.sha256(series.entity_id.encode()).hexdigest(), "kpi_hash": hashlib.sha256(series.kpi_id.encode()).hexdigest(), "unit": series.unit, "currency": series.currency},
            "tenant_hash": hashlib.sha256(series.tenant_id.encode()).hexdigest(),
            "dataset_sha256": series.raw_sha256,
            "source_ids_hashes": [hashlib.sha256(x.encode()).hexdigest() for x in series.source_ids],
            "source_licenses": series.source_licenses,
            "training_approval_refs_hashes": [hashlib.sha256(x.encode()).hexdigest() for x in series.training_approval_refs],
            "synthetic_fixture": series.synthetic_fixture,
            "commercial_training_rights_operator_confirmed": bool(
                args.confirm_commercial_rights_reviewed and not series.synthetic_fixture
            ),
            "training_window": {"start": series.periods[0], "end": series.periods[-1], "observations": n, "frequency": series.frequency},
            "point_in_time_policy": {"known_at_strictly_increasing": True, "forecast_origin": "known_at_of_previous_period", "target_known_after_origin": True},
            "walk_forward_holdout": {
                "start": series.periods[test_start],
                "end": series.periods[-1],
                "candidate": candidate_metrics,
                "naive": naive_metrics,
                "baselines": baseline_metrics,
                "best_baseline": {"model": best_baseline_name, **best_baseline_metrics},
            },
            "candidate_beats_naive_mae": candidate_metrics["mae"] < naive_metrics["mae"],
            "candidate_beats_best_baseline_mae": candidate_metrics["mae"] < float(best_baseline_metrics["mae"]),
            "next_period": next_period_label(series.periods[-1], series.frequency),
            "next_prediction": float(next_value),
            "feature_names": feature_names,
            "ridge_l2": L2,
            "parameters": {"x_mean": final_model["x_mean"].tolist(), "x_scale": final_model["x_scale"].tolist(), "y_mean": final_model["y_mean"], "y_scale": final_model["y_scale"], "coefficients": final_model["coef"].tolist()},
            "limitations": [
                "Experimental single-series model; not integrated into ABYS inference.",
                "One-step walk-forward evaluation only; multi-step forecasts are not supported.",
                "Candidate promotion requires review against the production ABYS baseline and segment-specific checks.",
                "Synthetic fixture runs validate code only and provide no evidence of business or forecast quality." if series.synthetic_fixture else "Training validity is limited to the supplied tenant/KPI series and documented source rights.",
            ],
        }
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(artifact, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(json.dumps({
            "ok": True,
            "model_id": artifact["model_id"],
            "status": artifact["status"],
            "synthetic_fixture": series.synthetic_fixture,
            "observations": n,
            "walk_forward_points": candidate_metrics["points"],
            "candidate_mae": candidate_metrics["mae"],
            "naive_mae": naive_metrics["mae"],
            "candidate_beats_naive_mae": artifact["candidate_beats_naive_mae"],
            "best_baseline": {"model": best_baseline_name, **best_baseline_metrics},
            "candidate_beats_best_baseline_mae": artifact["candidate_beats_best_baseline_mae"],
            "artifact": str(args.output),
            "next_period": artifact["next_period"],
            "next_prediction": artifact["next_prediction"],
        }, indent=2, ensure_ascii=False))
        return 0
    except (DatasetError, OSError, ValueError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2, ensure_ascii=False), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
