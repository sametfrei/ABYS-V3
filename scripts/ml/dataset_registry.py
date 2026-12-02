#!/usr/bin/env python3
"""Inspect and freeze an approved, single-series ABYS KPI training dataset.

Reports and manifests contain hashes and metadata only, never observation values.
Frozen CSV snapshots live under .data/model-datasets (gitignored).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import stat
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from train_kpi_forecaster import DatasetError, MIN_TRAIN_WINDOWS, Series, read_dataset


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sufficiency(series: Series) -> dict[str, Any]:
    n = len(series.periods)
    minimum = max(18, 2 * series.seasonal_period + 6)
    test_start = max(
        series.seasonal_period + MIN_TRAIN_WINDOWS,
        int(n * 0.70),
    )
    holdout_points = n - test_start
    checks = {
        "minimum_history": n >= minimum,
        "at_least_three_holdout_periods": holdout_points >= 3,
        "contiguous_periods": True,
        "single_tenant_entity_kpi": True,
        "source_license_present": bool(series.source_licenses),
        "explicit_training_permission": bool(series.training_approval_refs),
        "approved_data_quality": True,
        "point_in_time_order": True,
    }
    return {
        "ready_for_experiment": all(checks.values()),
        # Readiness is not a legal approval. A human rights review is recorded only at registration.
        "training_eligible": False,
        "candidate_training_eligible_before_rights_review": all(checks.values()) and not series.synthetic_fixture,
        "checks": checks,
        "observations": n,
        "minimum_observations": minimum,
        "holdout_start": series.periods[test_start] if holdout_points else None,
        "holdout_points": holdout_points,
        "period_frequency": series.frequency,
        "seasonal_period": series.seasonal_period,
        "period_start": series.periods[0],
        "period_end": series.periods[-1],
        "synthetic_fixture": series.synthetic_fixture,
    }


def inspect_dataset(path: Path, allow_synthetic_fixture: bool = False) -> dict[str, Any]:
    raw_hash = sha256_file(path)
    series = read_dataset(path, allow_synthetic_fixture=allow_synthetic_fixture)
    ready = sufficiency(series)
    return {
        "schema_version": 1,
        "dataset_sha256": raw_hash,
        "source_file_name": path.name,
        "tenant_hash": hashlib.sha256(series.tenant_id.encode()).hexdigest(),
        "entity_hash": hashlib.sha256(series.entity_id.encode()).hexdigest(),
        "kpi_hash": hashlib.sha256(series.kpi_id.encode()).hexdigest(),
        "source_ids_hashes": [hashlib.sha256(x.encode()).hexdigest() for x in series.source_ids],
        "source_licenses": series.source_licenses,
        "training_approval_refs_hashes": [hashlib.sha256(x.encode()).hexdigest() for x in series.training_approval_refs],
        "unit": series.unit,
        "currency": series.currency,
        "readiness": ready,
        "rights_review_status": (
            "synthetic_test_only" if series.synthetic_fixture else "operator_review_required"
        ),
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
    }


def _atomic_json(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temp, path)
    path.chmod(stat.S_IRUSR | stat.S_IRGRP)


def register_snapshot(
    input_path: Path,
    registry_dir: Path,
    *,
    confirm_commercial_rights: bool = False,
    allow_synthetic_fixture: bool = False,
) -> dict[str, Any]:
    report = inspect_dataset(input_path, allow_synthetic_fixture=allow_synthetic_fixture)
    readiness = report["readiness"]
    if not readiness["ready_for_experiment"]:
        raise DatasetError("Dataset does not meet the initial experiment-readiness gate.")
    if not report["readiness"]["synthetic_fixture"] and not confirm_commercial_rights:
        raise DatasetError(
            "Review the source licence and written training approval, then pass "
            "--confirm-commercial-rights-reviewed. This flag records an operator decision; it does not grant rights."
        )

    digest = report["dataset_sha256"]
    snapshots = registry_dir / "snapshots"
    manifests = registry_dir / "manifests"
    snapshot_path = snapshots / f"{digest}.csv"
    manifest_path = manifests / f"{digest}.json"
    snapshots.mkdir(parents=True, exist_ok=True)
    manifests.mkdir(parents=True, exist_ok=True)

    if snapshot_path.exists():
        if sha256_file(snapshot_path) != digest:
            raise DatasetError("Existing content-addressed snapshot hash mismatch; refusing overwrite.")
    else:
        temp_snapshot = snapshots / f".{digest}.tmp"
        shutil.copyfile(input_path, temp_snapshot)
        if sha256_file(temp_snapshot) != digest:
            temp_snapshot.unlink(missing_ok=True)
            raise DatasetError("Snapshot changed while copying; refusing to register.")
        os.replace(temp_snapshot, snapshot_path)
        snapshot_path.chmod(stat.S_IRUSR | stat.S_IRGRP)

    if manifest_path.exists():
        previous_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if previous_manifest.get("dataset_sha256") != digest:
            raise DatasetError("Existing manifest hash mismatch; refusing overwrite.")
        report["created_at_utc"] = previous_manifest.get("created_at_utc", report["created_at_utc"])

    report["snapshot_path"] = str(Path("snapshots") / snapshot_path.name)
    report["rights_review_status"] = (
        "synthetic_test_only"
        if report["readiness"]["synthetic_fixture"]
        else "operator_confirmed"
    )
    report["commercial_training_rights_operator_confirmed"] = bool(
        confirm_commercial_rights and not report["readiness"]["synthetic_fixture"]
    )
    report["readiness"]["training_eligible"] = bool(
        report["readiness"]["ready_for_experiment"]
        and report["commercial_training_rights_operator_confirmed"]
    )
    _atomic_json(manifest_path, report)

    registry_path = registry_dir / "registry.json"
    if registry_path.exists():
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
    else:
        registry = {"schema_version": 1, "datasets": {}}
    registry.setdefault("datasets", {})[digest] = {
        "manifest_path": str(Path("manifests") / manifest_path.name),
        "snapshot_path": str(Path("snapshots") / snapshot_path.name),
        "readiness": readiness["ready_for_experiment"],
        "training_eligible": readiness["training_eligible"] and report["commercial_training_rights_operator_confirmed"],
        "synthetic_fixture": readiness["synthetic_fixture"],
    }
    _atomic_json(registry_path, registry)
    return {
        "registered": True,
        "dataset_sha256": digest,
        "snapshot_path": str(snapshot_path),
        "manifest_path": str(manifest_path),
        "registry_path": str(registry_path),
        "training_eligible": registry["datasets"][digest]["training_eligible"],
        "synthetic_fixture": readiness["synthetic_fixture"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--registry-dir", type=Path, default=Path(".data/model-datasets"))
    parser.add_argument("--register", action="store_true", help="Freeze a content-addressed CSV snapshot and register its manifest")
    parser.add_argument("--confirm-commercial-rights-reviewed", action="store_true", help="Record that a human reviewed the source licence and written training permission")
    parser.add_argument("--allow-synthetic-fixture", action="store_true", help="Explicitly allow synthetic test fixtures")
    args = parser.parse_args()
    try:
        if args.register:
            result = register_snapshot(
                args.input,
                args.registry_dir,
                confirm_commercial_rights=args.confirm_commercial_rights_reviewed,
                allow_synthetic_fixture=args.allow_synthetic_fixture,
            )
        else:
            result = inspect_dataset(args.input, allow_synthetic_fixture=args.allow_synthetic_fixture)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (DatasetError, OSError, ValueError, json.JSONDecodeError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False, indent=2), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
