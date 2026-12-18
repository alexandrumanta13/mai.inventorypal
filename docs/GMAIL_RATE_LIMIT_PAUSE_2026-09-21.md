# MailPal Gmail pause — 21 September 2026

## Production state

Gmail scans are manually paused in both BullMQ and MariaDB. No OAuth credentials or senders were changed. Existing queue records remain: 7 completed, 2 previously failed, 0 active/waiting/delayed. Other queues were idle before the rolling process reload; API, worker and import worker remain enabled.

An explicit, non-retried `users.getProfile` identity check returned `office@fabricadeasternuturi.ro` at approximately 10:34 UTC. This was one profile request, not a message read. According to the Support investigation supplied with this task, Support also uses office, while the observed blocked connection was configured as `suport@fabricadeasternuturi.ro`. This deployment does not establish the effective OAuth identity of that Support connection or show that MailPal caused its block.

Google documents that Gmail API bandwidth limits are shared by API clients of the same user: https://developers.google.com/workspace/gmail/api/guides/handle-errors#bandwidth_limits

## Identified application defects and changes

- Per-message catches swallowed Gmail rate-limit failures and continued through the mailbox. List retry handling could also exit the first page and report an empty successful scan.
- The old backoff waited seconds, ignored the provider deadline, and existed only in process memory.
- Queue processing restarted at the first page and did not restore saved progress. Overlapping daily/weekly scans had no Gmail message-ID journal.

Every message list/get now passes through one account gate. Manual pause and provider cooldown are stored in MariaDB; the BullMQ pause additionally prevents workers from taking jobs. Both cron schedules check the gate. All five service entry points (four scan types and diagnostic samples), including direct HTTP calls and dry runs, are covered. Database unavailability prevents reads.

HTTP 429, structured `userRateLimitExceeded`/`rateLimitExceeded`, and the Gmail user-rate-limit message stop the scan immediately. Both Retry-After headers (seconds or HTTP date) and Gmail's timestamp in the message are parsed; the latest deadline wins, plus 60 seconds. Without a usable deadline the fallback is 15 minutes plus 60 seconds. A later failure can extend the stored deadline, never shorten it. Google client automatic retries are disabled for message reads.

Queued jobs move to delayed without consuming ordinary failure attempts. Job data preserves the frozen date window, page IDs, next page token, position and accumulated results. Direct HTTP scans store their page checkpoints in MariaDB and resume when the same operation is retried. Account scans are serialized across processes with a database advisory lock.

Successful processing is recorded by account, Gmail message ID and scan type. Overlapping scans skip these IDs before fetching metadata. Dry runs do not mark messages processed. Metadata filters run before full-body downloads; smart scans retain their candidate filters. Rate-limited messages are not marked processed or silently reported as completed. List/metadata/full attempts and errors are stored separately, with job/batch details and the next provider deadline exposed.

The journal starts at this deployment: old scans did not retain Gmail IDs, so prior history cannot be deduplicated retroactively. Business updates and journal insertion are separate database operations; a process crash between them can replay the current message. Existing update/upsert behavior remains the protection for that small window.

## Verification

- Backend build passed.
- 29 Gmail tests passed, including provider date/header parsing, persistent gate across process instances, manual pause when the Redis pause is absent, stopping on a full-body rate limit, page resumption, overlapping-ID deduplication, scheduled pause and BullMQ delayed transition.
- Production smoke checked all five service entry points, all three read types and both cron handlers while paused.
- Authenticated HTTP checks exercised scan, dry run, orders, abuse, full scan and diagnostic samples. All were blocked before a Gmail read.
- New counters stayed at 0 list / 0 metadata / 0 full / 0 errors. Counters start with deployment and exclude the explicit profile verification.
- Only Gmail source/build files, its additive state migration and its operations script were deployed. Backup: `/tmp/mailpal-gmail-rollback-20260921.tgz` on the MailPal host.

## Conditions for resumption

There is no scheduled restart time while the manual pause is set. First confirm the Support incident has recovered and the affected account's latest provider deadline has passed. Clearing MailPal's manual pause does not clear a Gmail cooldown or prove Google has restored access.

On the MailPal host, from the application directory:

```sh
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs status
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs verify-paused
# Only after the incident owner decides to restart:
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs resume
# To pause again without removing jobs:
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs pause
```

`resume` refuses an unexpired account cooldown. Begin with a small controlled scan and inspect `/api/gmail/scan/control` and its job result; another provider limit must stop it again. If the pause extends beyond the scheduled lookback, run a bounded catch-up window covering the outage. Already completed IDs will be skipped. The Support failed-email retry queue is outside this change; no Support messages were sent or retried.
