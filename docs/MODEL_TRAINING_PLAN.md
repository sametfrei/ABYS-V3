# ABYS Model Training Plan

**Started:** 2026-12-02
**Status:** Phase 0 — training scope and data readiness. No production model has been trained or promoted.

## 1. First model decision

The first ABYS-trained model will be **ABYS-KPI-Forecaster v1**: a supervised, tabular/time-series model that forecasts a tenant's validated KPI values for the next period(s).

This is not an LLM fine-tune. ABYS already has an LLM inference layer for language tasks and a deterministic forecasting baseline. Numerical forecasts should remain reproducible, measurable, source-linked and independent of free-form LLM number generation.

The first release is intentionally narrow:

- Inputs: approved KPI observations and point-in-time features available before each forecast origin.
- Targets: the same KPI's subsequently observed, validated value.
- Horizons: begin with one period; add three periods only after the one-period benchmark is reliable.
- Output: prediction, interval, model/version, training-data snapshot, backtest metrics, freshness and explicit limitations.
- Usage: advisory evidence only; never auto-approve a decision or execute an external action.

## 2. Existing baseline and evidence

`src/lib/forecasting.ts` currently compares `naive`, `SES` and `linear-trend` using one-step historical MAE, then derives intervals from historical residuals. This is a deterministic statistical baseline, not a newly trained ML model.

The existing public-market proxy experiment (`docs/benchmark/README.md`) contains 10 BIST tickers with 8 quarterly training observations and 3 blind holdout periods per ticker. It reported that the selected existing forecast beat a last-value naive baseline on 8/10 tickers, with 16.67% unweighted mean ticker MAPE. This is adjusted share-price data only; it is not a company-fundamentals forecast and is not evidence of enterprise KPI accuracy.

The existing Yahoo Finance proxy data is retained only as a clearly labelled research/evaluation artifact. Public availability does not establish commercial training or redistribution rights. Do not use it to train or ship a commercial ABYS model until the applicable rights are reviewed and recorded.

## 3. Data contract

Every training observation must preserve at least:

- tenant scope (used for access control; never exposed as a raw feature), entity ID, metric/KPI ID and observation ID;
- period start/end, value, unit, currency, aggregation semantics and `known_at` (the first date/time the observation was actually available to the decision-maker);
- source/connector ID, source record reference, provenance and data-quality/approval state;
- source licence, explicit `training_use_approved` state and a non-empty approval-record reference;
- sector/profile version and any external feature's source, publication time, observation time, validity and licence;
- target actual value and the date on which it became knowable.

Only validated observations from approved KPI definitions can become targets. Draft, quarantined, stale, synthetic-demo or unapproved observations must be excluded or separately labelled. Currency and unit conversions must retain their provenance; incomparable units must never be pooled.

### Tenant and rights controls

1. Default training scope is one tenant at a time.
2. Cross-tenant training, pooled weights, federated learning or reuse of a tenant-derived artifact requires explicit written opt-in and a documented data-use basis. It is off by default.
3. No passwords, API keys, direct identifiers, free-text customer documents or raw personal data belong in a training dataset.
4. External data is usable only when its commercial-use, caching, retention, attribution and derivative-model conditions are documented. An adapter being technically available is not a training licence.
5. Every dataset snapshot is immutable/versioned and identified by a content hash. A model must be traceable to that snapshot and the training code version.

## 4. Candidate models and baseline comparison

First compare:

1. last-value naive and seasonal-naive baselines;
2. the existing ABYS `naive` / `SES` / `linear-trend` selector;
3. regularised linear regression (Ridge/ElasticNet) with lag and calendar features;
4. a tree-based tabular model (HistGradientBoosting, CatBoost or LightGBM) only when observation count and deployment dependencies justify it.

Do not start with LSTM/Transformer forecasting. A larger neural model is not justified until the pilot supplies enough independent series and history to demonstrate a walk-forward advantage.

Potential features, only when available at forecast time:

- lags 1, 2, 3, 6 and 12;
- rolling mean/median/dispersion and period-over-period changes;
- month/quarter and known calendar effects;
- approved sector context and point-in-time external indicators;
- operational drivers that exist in the tenant's canonical data (orders, shipment, inventory, capacity, staffing, etc.).

Missing inputs remain missing and are reported. They are not silently replaced with fabricated business values.

## 5. Evaluation and promotion gates

- Use chronological rolling-origin / expanding-window backtests. Never random-shuffle time-series rows. Historical input rows must have point-in-time availability; the current candidate trainer requires `known_at` to increase strictly with period and treats the previous period's `known_at` as the forecast origin. Backfilled/restated histories without revision-time snapshots are rejected rather than assumed to have been known earlier.
- Compare every candidate with the best existing ABYS baseline on the same series, horizons and forecast origins.
- Report MAE and RMSE; use WAPE/MASE where MAPE is unstable or undefined. Report metrics per KPI, entity, sector and horizon; do not average currencies or unlike metrics into one score.
- Track prediction-interval coverage and width separately from point error.
- Record missing series, excluded rows, source freshness, data leakage checks and all failed runs.
- A candidate is not promoted unless it beats the baseline on a predeclared holdout/backtest without unacceptable regressions in key segments, and its interval calibration is reported.
- Until enough observations exist, return the existing baseline or `insufficient_data`; never make the ML candidate appear more certain than the evidence allows.

Initial data-readiness screen (to be reviewed against the pilot's actual cadence): aim for at least 24 consecutive periods per target series where annual seasonality is relevant, enough independent entity series for pooled training, and at least three chronological backtest origins. The current prototype trainer is stricter: at least 30 monthly or 18 quarterly observations. Passing this technical minimum is not sufficient evidence of production quality. These are initial engineering gates, not statistical guarantees.

## 6. Experiment and artifact record

Each experiment must record:

- experiment/model name and semantic version;
- dataset snapshot ID/hash, source licences and exclusions;
- training code commit, environment/dependency lock and feature-schema version;
- training/validation/test windows, model parameters and random seed;
- per-KPI/per-horizon metrics, interval coverage, duration and resource use;
- reviewer, promotion decision, known limitations and rollback model version.

Training runs are distinct from inference `model_runs`. Do not overload inference telemetry to imply that a model was trained.

## 7. Hardware and EVREN boundary

The local development Mac is an Apple M2 with 16 GB RAM. It is adequate for data validation and classical CPU experiments, but is not the target for training or fine-tuning a large language model. The current local Python environment has pandas and NumPy but no PyTorch, TensorFlow, scikit-learn, XGBoost, LightGBM or MLflow installed.

SAYZEK's 2026-06-09 EVREN announcement describes Phase 1 computer-vision training as active and Phase 3 LLM/NLP training/fine-tuning as roadmap. Its 2026-09-18 notice confirms LLM inference became available; that notice does not establish LLM fine-tuning availability. Therefore do not assume the EVREN LLM endpoint is a model-training endpoint. Re-check the authenticated training portal's current task types and terms before scheduling GPU use.

The first ABYS KPI forecaster is a structured-data ML task; it does not require H200-scale compute. Train a small baseline on CPU once licensed pilot data is available. Use EVREN GPU training only if a supported training workload, dataset rights and cost/credit budget are confirmed.

## 8. Training harness status (2026-12-02)

A first candidate trainer exists at `scripts/ml/train_kpi_forecaster.py`. It uses NumPy only, accepts one tenant/entity/KPI series per CSV, requires source and licence metadata, explicit `training_use_approved` plus an approval reference, `known_at` per observation, and approved/validated quality status. It rejects observations whose knowledge time is before period end or is non-monotonic, mixed units/currencies, duplicate or gapped periods, and requires an explicit flag to accept synthetic fixtures. It runs chronological walk-forward evaluation against a last-value naive baseline and writes a local candidate artifact without raw observations. It does not call the ABYS database, upload data, or alter production inference.

Pipeline smoke test: 36 monthly synthetic observations; 11 walk-forward holdout points; Ridge candidate MAE 2.064 vs naive MAE 20.788. The fixture is deliberately synthetic, so this is a software-pipeline check only—not evidence of real business forecasting quality. The artifact status remains `experiment_only_not_promoted` and was written to `/tmp`, not the repository.

## 9. Immediate blockers / next actions

1. Select the first pilot sector and tenant/company dataset.
2. Obtain a permissioned export or connect a read-only source; include data dictionary, units, cadence and KPI definitions.
3. Run a data-quality and history-depth assessment before training.
4. Freeze a dataset snapshot and a chronological holdout before fitting candidates.
5. Train and compare the first candidate with the existing ABYS baseline; publish the experiment report before integration.

**Current truthful status:** the training workstream is started and its controls are implemented. The harness has only been run on synthetic monthly and quarterly fixtures to verify execution and data guards. No model has been trained or validated on real, permissioned pilot data, and no candidate has been promoted.
