# Marketing Campaign Implementation Plan

The template-builder architecture and rollout are defined in
[`TEMPLATE_BUILDER_ARCHITECTURE.md`](./TEMPLATE_BUILDER_ARCHITECTURE.md). Templates are owned by
MailPal, compiled from MJML and remain independent from the delivery provider.

Status: the template builder and safe campaign foundation were deployed to production on
2026-07-11. Real marketing sending remains disabled and no real marketing send was performed.

The consolidated operational checkpoint is documented in
[`MARKETING_CURRENT_STATE.md`](./MARKETING_CURRENT_STATE.md).

## Implemented Foundation

- campaign drafts can be created only from an active published template version;
- the exact template version and checksum are frozen when the campaign is created;
- audience preview reports `safe_to_send`, `review`, `pending` and `do_not_send` separately;
- snapshots contain only `safe_to_send` rows and are immutable once created;
- snapshots default to 1,000 recipients and are capped at 10,000;
- each captured recipient preserves email, customer, source, domain and validation evidence;
- dry-run re-checks current eligibility and suppresses addresses that changed after snapshot;
- dry-run writes an idempotent delivery-attempt ledger through provider `noop`;
- the Campaigns UI exposes the draft, preview, snapshot, dry-run and recipient audit states;
- the local smoke test confirms zero deliveries and zero duplicate attempts on a repeated dry-run.
- delivery, bounce, complaint and unsubscribe events are persisted idempotently;
- every event records email state before and after processing;
- hashed unsubscribe tokens and a public confirmation page are implemented;
- the Marketing sidebar exposes Campaigns, Templates and Delivery events.
- the Amazon SES adapter reports readiness but refuses all sends;
- signed SNS delivery events are normalized through the common event ledger;
- per-recipient unsubscribe merge data and RFC 8058 headers are prepared for Raw MIME.

## First Objective

Build the campaign domain and audience safety rules without sending real email.

The first increment must support creating a campaign, previewing its audience, freezing an auditable recipient snapshot and running a dry-run delivery queue. Amazon SES credentials and sending are not required for this increment.

## Non-Negotiable Rules

1. A recipient enters a campaign snapshot only when `sendEligibility = safe_to_send`.
2. Suppression is checked again immediately before queueing and immediately before provider delivery.
3. Unsubscribe, abuse, hard bounce and manual do-not-send always win over campaign membership.
4. A campaign snapshot never changes silently when the underlying customer or email changes.
5. Every campaign-recipient pair has an idempotency key and can be submitted at most once per intentional send version.
6. Provider webhooks are idempotent and preserve their raw event identifiers.
7. Marketing traffic never uses the current transactional Elastic Email stream.

## Initial Data Model

### `marketing_campaigns`

- name, subject and sender identity
- status: `draft`, `ready`, `scheduled`, `sending`, `paused`, `completed`, `cancelled`
- content/template version
- scheduled time and timezone
- audience filter definition
- created/updated/approved audit fields

### `marketing_campaign_recipients`

- campaign ID and immutable email ID
- normalized recipient address captured at snapshot time
- customer/source/domain context captured at snapshot time
- eligibility and validation evidence captured at snapshot time
- state: `eligible`, `suppressed`, `queued`, `sent`, `delivered`, `bounced`, `complained`, `unsubscribed`, `failed`
- unique idempotency key per campaign, recipient and content version

### `marketing_delivery_attempts`

- campaign recipient ID
- provider and provider message ID
- attempt number and state
- request/response audit metadata
- error category and retry eligibility
- timestamps

### `marketing_events`

- provider event ID and raw event type
- normalized event type
- campaign recipient and delivery attempt
- raw payload
- received/processed timestamps

## API Sequence

1. `POST /api/marketing/campaigns` creates a draft.
2. `POST /api/marketing/campaigns/:id/audience/preview` returns counts only.
3. `POST /api/marketing/campaigns/:id/audience/snapshot` freezes eligible recipients.
4. `GET /api/marketing/campaigns/:id/recipients` audits included and suppressed rows.
5. `POST /api/marketing/campaigns/:id/dry-run` exercises queueing and suppression without a provider call.
6. Real `send` and `schedule` endpoints remain disabled until SES infrastructure and webhook ingestion are verified.

## Delivery Adapter

Define one provider contract before integrating any vendor:

- `send(message, idempotencyKey)`
- `getMessageStatus(providerMessageId)`
- `normalizeWebhook(payload)`
- `classifyError(error)`
- `healthCheck()`

Implementations are planned in this order:

1. `NoopMarketingProvider` for deterministic dry-runs.
2. Amazon SES with Standard Dedicated IP.
3. SendGrid Pro dedicated-IP fallback.
4. Elastic Email Private IP only after exclusive-pool behavior is confirmed.

## Delivery Phases

### Phase 1: Safe Campaign Foundation

- [x] migrations and entities
- [x] campaign draft creation and read API
- [x] audience preview and immutable snapshot
- [x] suppression re-checks
- [x] dry-run ledger and audit
- [x] operational Angular Campaigns workspace
- [x] no provider credentials and no real sends

Local verification command:

```bash
npm run test:campaign-smoke
```

The smoke test refuses non-local API URLs and deletes its temporary campaign after verification.

### Phase 2: SES Sandbox

- marketing subdomain, DKIM, SPF and DMARC
- SES account and dedicated-IP configuration
- provider adapter
- event ingestion for delivery, bounce and complaint
- internal seed-list sends only

### Phase 3: Controlled Production Warm-Up

- small, engaged segment
- rate and daily-volume controls
- automatic pause thresholds
- reputation monitoring
- no automatic provider fallback during an active incident

## External Prerequisites For Real Sending

- dedicated marketing subdomain selected
- Amazon SES production access approved
- Standard Dedicated IP allocated
- DKIM, SPF and DMARC verified
- custom MAIL FROM domain configured
- SNS/webhook event path configured and tested
- unsubscribe page and one-click unsubscribe headers implemented
- legal sender identity and campaign consent policy confirmed

## Next Implementation Boundary

Before any real send endpoint is introduced:

1. configure and verify SES identity, marketing subdomain, DKIM, SPF and DMARC;
2. create the SES configuration set and SNS topics in the selected region;
3. persist prepared Raw MIME payload metadata on the delivery attempt;
4. implement the AWS SDK send call behind a new sandbox-only approval gate;
5. verify SES sandbox traffic only against an internal seed list;
6. keep public `send` and `schedule` absent until those checks pass.

Event and unsubscribe details are documented in
[`MARKETING_EVENTS_AND_UNSUBSCRIBE.md`](./MARKETING_EVENTS_AND_UNSUBSCRIBE.md).
