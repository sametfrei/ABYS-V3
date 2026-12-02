# ABYS V1 Pilot Release — Execution Checklist

**Started:** 2026-12-02
**Target:** one controlled, real-customer pilot; not a general public production launch.

## 1. Verified source baseline

- Repository: `sametfrei/ABYS-V3`
- Branch: `main`
- Current `main` commit at this checklist update: `ad6c14ae30089578580286971acda96dca3587e9`.
- Previous application feature commit `3d26f9b` completed GitHub Actions successfully: application validation and GHCR image publish/container smoke both succeeded.
- Latest `ad6c14a` adds the model-training harness and pilot documentation. Its GitHub Actions run is being tracked separately; the local isolated production build for this exact SHA succeeded.
- The `3d26f9b` full local verification recorded 1,701 tests passed, 15 skipped; lint and TypeScript passed; `npm audit --omit=dev` reported zero vulnerabilities; standalone production build succeeded. The new Python harness was separately smoke-tested against synthetic monthly and quarterly fixtures.

CI/GHCR success proves that the build can be produced and smoke-tested in CI. It does not mean the application is deployed to a customer-accessible production host.

## 2. Current runtime facts

- Port `127.0.0.1:3100` still responds to `/api/health`, but reports build SHA `2550697fab0c3499db804101c520d02e8265a57e` and uses `.data/abys-db`, which contains existing local application data. It was not restarted, migrated, reset or modified.
- A separate pilot preview is now running at `http://127.0.0.1:3101` from isolated worktree `/private/tmp/abys-v1-pilot-ad6c14a`, exact build SHA `ad6c14ae30089578580286971acda96dca3587e9`, and isolated copied DB `/private/tmp/abys-v1-pilot-db`. Health reports DB up, schema ready and no pending migrations; `/login` returns HTTP 200.
- Real Chrome `npm run smoke:browser` on the isolated 3101 preview passed **77/77 checks**: 22 dashboard routes, CEO/data-quality access distinction, action overdue filter, TR/EN switch, six 390 px mobile screens with no horizontal overflow, and mobile navigation. Screenshots are in the isolated worktree under `.data/browser-smoke`. This is a selected browser smoke, not a live customer acceptance test.
- The Mac currently has no Docker CLI or Railway CLI available, and no remote hosting/managed database target is configured in this work session.
- The published GHCR image is available from prior CI, but image publication is not a deployment.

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
| Source build | Isolated standalone build for `ad6c14a`; 130/130 routes emitted, TypeScript passed | PASS
| CI / GHCR for latest source | GitHub Actions run for `ad6c14a` | IN PROGRESS at checklist update; previous `3d26f9b` CI passed
| Local pilot preview | Isolated 3101 health reports `ad6c14a`, DB up, schema ready | PASS
| Selected browser smoke | 77 Chrome checks on isolated 3101 | PASS
| Existing 3100 preview | Health still reports `2550697`; user DB untouched | PRESERVED; not upgraded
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

**No remote production deployment, live customer connection, customer secret transfer, or model training on customer data has been performed. The 3101 pilot preview uses a separate local test DB copy only.**
