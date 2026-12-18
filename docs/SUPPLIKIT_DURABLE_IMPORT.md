# SuppliKit Durable Import

## Purpose

SuppliKit webhook and scheduled imports must survive API deploys, crashes and restarts. The API is only a producer; customer processing belongs to a dedicated BullMQ worker backed by Redis.

## Runtime flow

1. The webhook, manual endpoint or API cron creates an `import_jobs` row with `pending` status.
2. The API adds `inventorypal-import-{importJobId}` to the `inventorypal-import` Redis queue.
3. `inventorypal-email-import-worker` processes one import at a time.
4. Progress and final results remain in `import_jobs`, so the existing UI contract does not change.
5. A transient worker error is retried up to three times with exponential backoff.
6. A final error marks both the import job and SuppliKit sync state as failed.

## Process isolation

- `inventorypal-email-api`: HTTP endpoints, webhook intake and scheduled queue producer.
- `inventorypal-email-worker`: Gmail, email verification and typo scan queues.
- `inventorypal-email-import-worker`: only the `inventorypal-import` queue.

Deploying or restarting the API no longer interrupts an accepted SuppliKit import. Restarting the dedicated import worker does not interrupt Gmail scans.

## Stale reconciliation

The database reconciler checks Redis before marking an old SuppliKit job failed. Jobs in `active`, `waiting`, `delayed`, `prioritized` or `waiting-children` remain protected even after the age threshold. If Redis cannot be inspected, reconciliation fails closed and preserves the database job.

Legacy jobs created before this queue existed have no Redis record and can still be marked stale after 120 minutes.

## Incremental email validation

SuppliKit reconciliation may see the same customer email on many orders. Importing that history must not trigger a fresh SMTP check for every duplicate.

- New and genuinely pending addresses are queued for internal validation.
- Already validated `safe_to_send` addresses, external results, suppressed addresses and unresolved typo candidates are not requeued.
- Unverified legacy review rows can enter validation once.
- Internal SMTP-only failures may be retried after a 24-hour cooldown.
- BullMQ deduplicates by normalized email while a verification job is waiting or active, preventing concurrent checks of the same address.
- Verification jobs retain their trigger (`supplikit_order_import`, `supplikit_recovery` or another caller) in worker logs.

Use `scripts/check-production-queues.sh` before restarting workers to inspect Gmail, verification, typo and SuppliKit queue activity.

## Deployment

`deploy-production.sh` reloads the API, leaves the Gmail/verification worker running and starts or reloads the dedicated import worker. The first rollout also requires one controlled restart of the existing general worker so it loads the process-role guard and stops running the legacy in-process SuppliKit cron.

Before that one-time restart, confirm that `gmail-scan`, `email-verification` and `typo-scan` have no active jobs.

Production rollout completed on 2026-07-10. The API, general worker and dedicated import worker are online as separate PM2 processes.

Natural webhook smoke test `#960` completed `1975/1975` records with `2` new emails, `1842` duplicates and `131` blocked/invalid rows. Only the two new addresses were internally validated; both became `valid / safe_to_send`. The verification queue remained empty after processing, confirming that historical duplicates are no longer revalidated.

## Incident reference

On 2026-07-10, import `#949` started in the API process and was orphaned when that process restarted. It remained `running` until the 120-minute stale threshold. Import `#950` then reconciled the complete source successfully. The durable queue removes this failure mode.
