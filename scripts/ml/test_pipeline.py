from __future__ import annotations

import csv
import json
import stat
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
from dataset_registry import inspect_dataset, register_snapshot
from train_kpi_forecaster import baseline_predictions, read_dataset, validate_training_rights


class ModelPipelineTests(unittest.TestCase):
    def make_dataset(self, folder: Path, *, synthetic: bool = False) -> Path:
        path = folder / "series.csv"
        fields = [
            "tenant_id", "entity_id", "kpi_id", "period", "value", "unit", "currency",
            "source_id", "source_license", "known_at", "training_use_approved",
            "training_approval_ref", "quality_status",
        ]
        rows = []
        year, month = 2021, 1
        for index in range(36):
            period = f"{year:04d}-{month:02d}"
            known_month = month + 1
            known_year = year
            if known_month == 13:
                known_month = 1
                known_year += 1
            value = 1000 + index * 8 + (index % 12) * 13
            rows.append({
                "tenant_id": "tenant-test",
                "entity_id": "plant-test",
                "kpi_id": "output-test",
                "period": period,
                "value": str(value),
                "unit": "units",
                "currency": "",
                "source_id": "test-source",
                "source_license": "synthetic_test_only" if synthetic else "customer-owned-test",
                "known_at": f"{known_year:04d}-{known_month:02d}-15",
                "training_use_approved": "synthetic_only" if synthetic else "yes",
                "training_approval_ref": "synthetic-fixture-marker" if synthetic else "approval-test-ref",
                "quality_status": "approved",
            })
            month += 1
            if month == 13:
                month = 1
                year += 1
        with path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=fields)
            writer.writeheader()
            writer.writerows(rows)
        return path

    def test_baselines_share_identical_walk_forward_origins(self) -> None:
        values = np.asarray([100 + i * 2 + (i % 4) * 3 for i in range(30)], dtype=float)
        predictions = baseline_predictions(values, test_start=19, seasonal_period=4)
        self.assertEqual(set(predictions), {"naive", "seasonal_naive", "ses", "linear_trend"})
        self.assertTrue(all(len(x) == 11 for x in predictions.values()))
        self.assertTrue(all(np.isfinite(v) for values_ in predictions.values() for v in values_))

    def test_inspection_reports_readiness_without_raw_observations(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            path = self.make_dataset(Path(temp))
            report = inspect_dataset(path)
            self.assertTrue(report["readiness"]["ready_for_experiment"])
            self.assertFalse(report["readiness"]["training_eligible"])
            self.assertEqual(report["rights_review_status"], "operator_review_required")
            self.assertTrue(report["readiness"]["candidate_training_eligible_before_rights_review"])
            self.assertEqual(report["readiness"]["observations"], 36)
            serialized = json.dumps(report)
            self.assertNotIn('"value"', serialized)
            self.assertNotIn("tenant-test", serialized)
            self.assertNotIn("approval-test-ref", serialized)
            self.assertNotIn("test-source", serialized)

    def test_snapshot_registration_is_content_addressed_and_idempotent(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            path = self.make_dataset(folder)
            registry_dir = folder / "registry"
            first = register_snapshot(path, registry_dir, confirm_commercial_rights=True)
            manifest_before = Path(first["manifest_path"]).read_bytes()
            second = register_snapshot(path, registry_dir, confirm_commercial_rights=True)
            manifest_after = Path(second["manifest_path"]).read_bytes()
            self.assertEqual(manifest_before, manifest_after)
            self.assertEqual(first["dataset_sha256"], second["dataset_sha256"])
            self.assertTrue(first["training_eligible"])
            snapshot = Path(first["snapshot_path"])
            self.assertEqual(snapshot.read_bytes(), path.read_bytes())
            self.assertFalse(snapshot.stat().st_mode & stat.S_IWUSR)
            registry = json.loads(Path(first["registry_path"]).read_text(encoding="utf-8"))
            self.assertEqual(len(registry["datasets"]), 1)

    def test_real_dataset_registration_requires_rights_review(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            path = self.make_dataset(folder)
            with self.assertRaisesRegex(ValueError, "confirm-commercial-rights-reviewed"):
                register_snapshot(path, folder / "registry", confirm_commercial_rights=False)


    def test_real_model_training_requires_human_rights_confirmation(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            path = self.make_dataset(Path(temp))
            series = read_dataset(path, allow_synthetic_fixture=False)
            with self.assertRaisesRegex(ValueError, "confirm-commercial-rights-reviewed"):
                validate_training_rights(series, confirm_commercial_rights=False)
            validate_training_rights(series, confirm_commercial_rights=True)

    def test_synthetic_dataset_cannot_be_marked_training_eligible(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            path = self.make_dataset(folder, synthetic=True)
            with self.assertRaisesRegex(ValueError, "Synthetic fixture detected"):
                read_dataset(path, allow_synthetic_fixture=False)
            report = inspect_dataset(path, allow_synthetic_fixture=True)
            self.assertFalse(report["readiness"]["training_eligible"])
            registered = register_snapshot(path, folder / "registry", allow_synthetic_fixture=True)
            self.assertFalse(registered["training_eligible"])
            self.assertTrue(registered["synthetic_fixture"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
