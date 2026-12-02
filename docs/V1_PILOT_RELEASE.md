# ABYS V1 Pilot Release — Execution Checklist

**Started:** 2026-12-02
**Target:** one controlled, real-customer pilot; not a general public production launch.

## 1. Verified source baseline

- Repository: `sametfrei/ABYS-V3`
- Branch: `main`
- Source commit: `3d26f9bfa22088a8428e20c1e45405b5ff579a7d`
- Local branch was clean and matched `origin/main` after push.
- GitHub Actions for `3d26f9b` completed successfully: application validation and GHCR image publish/container smoke both succeeded.
- Local verification for the same source changes: 1,701 tests passed, 15 skipped; lint and TypeScript passed; `npm audit --omit=dev` reported zero vulnerabilities; standalone production build succeeded.

CI/GHCR success proves that the build can be produced and smoke-tested in CI. It does not mean the application is deployed to a customer-accessible production host.

## 2. Current runtime facts

- Mac preview at `127.0.0.1:3100` responds to `/api/health` with DB up and schema ready.
- The running preview reports build SHA `2550697fab0c3499db804101c520d02e8265a57e`, older than the current `main` commit `3d26f9b`.
- Port 3100 uses `.data/abys-db`, which contains local application data. Do not replace its build, apply migrations, reset it or alter its records as part of staging preparation without a backup and explicit approval.
- Port 3101 is currently not listening. The Mac currently has no Docker CLI or Railway CLI available, and no remote hosting/managed database target is configured in this work session.
- The published GHCR image is available from CI, but image publication is not a deployment.

## 3. Staging prerequisites

- Choose/authorize a hosting account and region.
- Provision a dedicated staging application and a managed PostgreSQL database (not the local PGlite directory).
- Configure domain/subdomain, TLS, trusted origins, CSRF proxy settings and webhook organization binding.
- Configure secrets through the hosting provider's secret manager; never copy `.env.local` or local credentials into staging.
- Define backup frequency, restore target, retention, monitoring and incident owner.
- Prove PostgreSQL TLS, connection-pool limits, migration locking, backup/restore and rollback on staging.
- Handle Migration 18 only through its explicit approval gate; never set the approval flag persistently.

## 4. Pilot safety and acceptance

- Select one pilot tenant and one initial sector; do not mix tenant data.
- Connect one real source in read-only mode first. Record the vendor, endpoint, credential scope and owner; test using a least-privilege account.
- Map a small executive KPI set (target 3–5) and have the customer approve definitions, units, period and data lineage.
- Validate source-to-canonical-to-KPI-to-signal-to-decision traceability and quarantine behavior with real but permissioned data.
- Verify all relevant roles and tenant isolation in staging; repeat the selected browser flows on the deployed build.
- Keep external execution disabled for the first pilot. Recommendations and execution intents require human review; no unattended write-back.
- Demonstrate one complete decision lifecycle: evidence → issue → alternatives → human decision → action record → measured outcome. Do not claim causal impact from correlation alone.
- Have the customer sign off on data-use, retention, training reuse (separate opt-in), external-provider rights and support expectations.

## 5. Model-training workstream

The first model candidate is defined in `docs/MODEL_TRAINING_PLAN.md` as ABYS-KPI-Forecaster v1. A local candidate trainer now exists at `scripts/ml/train_kpi_forecaster.py`; its pipeline smoke test used only a synthetic fixture and did not produce a production model. Training is tenant-scoped by default. The pilot's actual historical KPI data must carry an explicit training-use approval and approval reference, be quality-checked and snapshotted before fitting a real candidate. Do not use local demo data, synthetic evaluation cases or the Yahoo Finance adjusted-price proxy as production training data.

## 6. Release gates

| Gate | Required evidence | Status |
|---|---|---|
| Source build and CI | `3d26f9b` CI validation + GHCR smoke | PASS |
| Local preview reflects current SHA | Preview health reports `3d26f9b` | NOT STARTED; 3100 still reports `2550697` |
| Dedicated staging host + PostgreSQL | Health, TLS, migration, restore and rollback proof | BLOCKED: hosting target not selected/configured |
| Real pilot data connection | Read-only source sync and lineage proof | BLOCKED: pilot tenant/credentials not supplied |
| KPI definitions and customer acceptance | Customer-approved 3–5 KPI set | BLOCKED: pilot scope not selected |
| Model benchmark | Trained candidate beats existing baseline on frozen chronological holdout | BLOCKED: approved dataset not ready |
| Security / operational sign-off | Tenant/RBAC checks, secrets, backups, monitoring, runbook | PARTIAL; staging-specific checks outstanding |
| Customer pilot sign-off | Customer acceptance and named owner | NOT STARTED |

## 7. Decisions needed to proceed

- First pilot sector and company/tenant.
- Hosting provider/account and staging region.
- Permissioned historical data export or read-only connection, including retention/training-use permission.
- Whether customer data may be used only within that tenant or is separately licensed for broader model improvement. Default is tenant-only.

**No production deployment, live customer connection, secret transfer, data migration or model training on customer data has been performed by this checklist.**
