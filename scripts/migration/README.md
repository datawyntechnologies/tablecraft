# Table Craft — Database Migration Scripts

Migrates the single-document `tablecraftstates` payload into the normalized
multi-collection schema (`vendors`, `users`, `roles`, `tables`, `menuCategories`,
`menuItems`, `orders`, `bills`, `payments`, `paymentIntents`, `customers`,
`reviews`, `campaigns`, `notificationTemplates`, `notificationLogs`,
`auditLogs`, `subscriptions`, `subscriptionPlans`, `realtimeevents`, `counters`).

## Safety model

- **Writes only to a database whose name contains `staging`** unless
  `--allow-any-db` is explicitly passed. `connectTarget()` enforces this.
- Source collections (`tablecraftstates`, `tablecraftrealtimeevents`) are
  **never modified or deleted** by any script here.
- All migrations are **idempotent upserts/replaces keyed on deterministic `_id`**.
- Production (`test`) must never be the target. Production cutover is a
  separate, explicitly-approved step.

## Scripts

| Script | Purpose |
|---|---|
| `inspectDatabase.js` | Read-only inventory of the source DB (counts, refs, financials, indexes). |
| `copyProdToStaging.js` | Copies `tablecraftstates` + `tablecraftrealtimeevents` verbatim into the staging DB. |
| `migrate.js` | Runs the payload → collections migration (`--dry-run` supported). |
| `validateMigration.js` | Read-only post-migration assertions (counts, money, isolation, orphans, indexes). |
| `buildIndexes.ts` | Builds all Mongoose schema indexes — **staging DB only** (hard guard). |
| `maskStagingPII.js` | Deterministically masks customer PII in staging (names/phones/emails/addresses → hashes; joins preserved). |
| `reconcileToState.js` | Rollback: rebuilds the `tablecraftstates` payload from collections. Dry-run diffs by default; `--write` backs up then replaces. |
| `../dev-staging.ts` | Runs the API server pinned to `tablecraft_staging` for E2E testing. |
| `../provisionSuperAdmin.js` | Env-driven super-admin provisioning / `--rotate` password rotation. Staging default; other DBs need `--db` + `--confirm-db`. |

## Typical staging run

```bash
# 1. copy prod -> staging (read-only on prod)
node scripts/migration/copyProdToStaging.js

# 2. inspect (optional, read-only)
node scripts/migration/inspectDatabase.js

# 3. dry-run the migration
node scripts/migration/migrate.js --dry-run

# 4. real migration
node scripts/migration/migrate.js

# 5. build indexes
npx tsx scripts/migration/buildIndexes.ts

# 6. validate
node scripts/migration/validateMigration.js

# 7. E2E against staging
npx tsx scripts/dev-staging.ts   # serves on PORT (default 3100)
```

## Environment

- `MONGODB_URI` — production URI (source reads only).
- `STAGING_MONGODB_URI` — optional explicit staging URI; otherwise derived by
  swapping the DB path to `tablecraft_staging`.
- `--target-uri` / `--source-uri` flags override per-invocation.

## Notes

- Historical `orderNumber`/`billNumber` values are preserved verbatim.
  New documents get sequential `ORD-YYYY-NNNN` / `INV-YYYY-NNNN` numbers from
  the `counters` collection (atomic `$inc`).
- `payments.amountPaise` (integer) is authoritative; `amount` is a rupee mirror.
- Orphaned `orderIds` on bills/reviews/notificationLogs are preserved verbatim
  and reported by `validateMigration.js` — they reference historically deleted
  orders and are informational, not errors.
