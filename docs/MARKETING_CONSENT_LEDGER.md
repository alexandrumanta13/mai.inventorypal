# Marketing Consent Ledger

Status: Phase 1 backend implemented and verified locally; not deployed. Real marketing sending
remains disabled.

Last updated: 2026-07-12

## Purpose

Create one auditable source of truth for marketing permission across all shops. Customer provenance,
technical validation and marketing permission are separate facts and must never be inferred from
one another.

The existing `email_sources.consentGiven` field is not a trustworthy marketing-permission source.
Current import paths automatically write `true` for orders, imports and typo-review records. Those
rows prove where an address entered MailPal; they do not prove that the person accepted marketing.

This correction must not stop ingestion. Every order email continues to be stored, linked to its
customer and shop, validated and retained. The new ledger adds a permission marker; it does not
delete the address, reject the customer or suppress transactional communication.

## State Model

Current marketing-permission state:

- `unknown` - no auditable decision exists;
- `not_consented` - consent was not granted on the recorded collection surface;
- `consented` - affirmative consent exists;
- `existing_customer_basis` - separately approved customer-marketing rule applies;
- `objected` - the customer explicitly opposed marketing;
- `unsubscribed` - previously eligible recipient withdrew permission;
- `legacy_unverified` - an older subscribed claim exists without sufficient evidence.

`not_consented` is not a permanent suppression. A later affirmative action can become `consented`.
`objected` and `unsubscribed` block marketing until a later explicit, auditable re-consent. Complaint
and hard bounce remain terminal delivery suppressions in the existing marketing-event ledger and
cannot be weakened by a consent event.

`unknown`, `not_consented` and `legacy_unverified` are marketing-permission states, not technical
`Do Not Send` reasons. They remain visible and searchable and can be processed by validation and
provenance workflows. Only the marketing campaign gate interprets the permission state.

## Three Independent Axes

MailPal must never collapse these concerns into one status:

1. **Ingestion/provenance** - where the address came from and whether it is linked to a customer,
   order and shop;
2. **Marketing permission** - whether an auditable marketing basis is known;
3. **Delivery suppression** - whether bounce, complaint, unsubscribe, objection or a manual safety
   decision blocks delivery.

Required behavior:

| Situation | Keep and process | Marketing marker | Technical Do Not Send |
| --- | --- | --- | --- |
| New order, no consent signal | Yes | `unknown` | No |
| Checkbox left unchecked | Yes | `not_consented` | No |
| Historical subscribed claim without evidence | Yes | `legacy_unverified` | No |
| Affirmative consent recorded | Yes | `consented` | No, unless another suppression exists |
| Existing-customer basis approved | Yes | `existing_customer_basis` | No, unless another suppression exists |
| Explicit objection or unsubscribe | Yes | `objected` / `unsubscribed` | Yes for marketing |
| Hard bounce or complaint | Yes for audit | permission unchanged | Yes |

No address is deleted merely because its marketing permission is unknown. Conversely, technical
validity or customer provenance must not silently change its marketing-permission marker.

## Append-Only Events

Every decision creates an immutable `marketing_consent_event` containing:

- email and customer references;
- shop/domain and optional order reference;
- action and resulting permission state;
- legal-basis classification;
- collection surface and first-party source;
- exact checkbox/form wording and immutable policy version;
- occurrence timestamp;
- IP address and user agent where appropriate;
- double-opt-in request and confirmation references where enabled;
- source event ID and idempotency key;
- operator and reason for any manual administrative event;
- raw evidence metadata required for later audit.

A separate current-state projection points to the latest effective event for fast campaign checks.
History is never overwritten.

## Phase 1 API

Implemented authenticated endpoints:

- `POST /api/marketing/consent/events` - idempotently record checkout, form or account decisions;
- `GET /api/marketing/consent/:emailId` - current state and campaign effect;
- `GET /api/marketing/consent/:emailId/history` - immutable timeline;
- `GET /api/marketing/consent/summary` - counts by state, shop, source and policy version;

The signed shop-facing endpoint is implemented locally but parked for non-order forms:

- `POST /api/marketing/consent/shop-events` - allowlisted raw-body HMAC endpoint with timestamp,
  durable nonce replay protection and a technical receipt ledger.

Double-opt-in request/confirmation endpoints remain later work. See
[Marketing Shop Consent Integration](./MARKETING_SHOP_CONSENT_INTEGRATION.md).

WooCommerce order consent uses the existing SuppliKit order transport instead. The checkout stores
the exact decision and evidence as order meta, SuppliKit exposes all decisions through an
authenticated paginated feed, and the durable MailPal import records them after email ingestion.
This path uses stable source event IDs and requires no MailPal secret in WordPress.

## Checkout Behaviour

Every shop uses the same contract:

```text
unchecked checkbox -> not_consented event
checked checkbox   -> consented event, or pending until double-opt-in confirmation
later unsubscribe  -> unsubscribed event + existing Do Not Send protection
explicit objection -> objected event + Do Not Send protection
```

The marketing checkbox is optional, unchecked by default and separate from mandatory terms and
privacy acknowledgement. Its exact text and policy version are sent with the event.

## Campaign Eligibility

Campaign eligibility becomes the intersection of independent gates:

```text
auditable marketing permission
+ safe technical validation
+ no complaint, bounce, unsubscribe or manual suppression
+ campaign frequency and cohort rules
= eligible recipient
```

Campaign preview, immutable snapshot creation and the final send-time check must all evaluate the
current permission projection before real delivery is enabled. Phase 1 is intentionally mark-only:
preview reports permission totals, an optional permission filter is available and snapshots capture
the exact marker, source, basis and evidence timestamp. Unknown permission does not shrink the
default technical audience yet. An old `email_sources.consentGiven = true` value never creates a
new consent-ledger event.

## Legacy Handling

- Preserve `email_sources` as acquisition/provenance history.
- Continue creating source rows and importing every legitimate order/customer address.
- Record new order/import sources as provenance without granting marketing consent automatically.
- Do not backfill the new ledger from the legacy boolean.
- Preserve existing legacy booleans for audit and classify unsupported historical subscription
  claims as `legacy_unverified`; do not delete or suppress those addresses solely for this reason.
- Promote a legacy address only through fresh consent or an independently approved and auditable
  existing-customer basis.
- Produce a one-time audit showing how many source rows currently contain automatic `true` values.

## Order Reconciliation Rule

Any stored legacy address that later appears in a real order must be promoted to customer
provenance automatically, regardless of its previous marketing marker or campaign history:

1. normalize and match the existing email record rather than creating a duplicate;
2. upsert the real customer from the order;
3. link the existing email to the resulting `customerId`;
4. append the unique order source, order reference and shop/domain;
5. preserve all earlier validation, consent, suppression and campaign history;
6. expose the address as order-confirmed customer provenance from that point forward.

This association changes provenance, not marketing permission. A new order without a consent signal
does not grant consent and does not erase an earlier consent, objection or unsubscribe. An unchecked
checkbox is retained as an event but does not revoke affirmative consent from an earlier event.

The current SuppliKit recovery/import path matches an existing normalized address, upserts the
customer, updates `emails.customer_id` and creates an idempotent `inventorypal_order` source. When
the matched address was not previously linked to a customer, MailPal now also appends a dedicated
`marketing_customer_recovery_event`. The event captures the email and customer, unique order
source, order reference, shop, occurrence time and permission state at that moment.

Mixing an address into a campaign is never treated as provenance evidence. Only the later real
order/customer linkage changes its provenance classification.

## Recovered Customer History And Attribution

A recovered customer is counted only when a previously stored email without a customer link later
appears in a real SuppliKit order and becomes linked to that customer. Re-importing the same order
is idempotent, and later orders for an already linked customer do not inflate this recovery metric.

Every recovery starts as `unattributed`. A later analytics phase may attribute it to a campaign
only when MailPal has direct evidence such as a campaign recipient, tracked click, signed campaign
identifier or controlled UTM journey. Temporal proximity or previous campaign inclusion is not
enough to claim that marketing won the customer back.

Implemented authenticated analytics endpoints:

- `GET /api/marketing/customer-recoveries` - paginated immutable recovery history;
- `GET /api/marketing/customer-recoveries/summary` - total, last 30 days, shop and attribution
  breakdowns.

## UI

Add **Marketing > Consent** with:

- permission totals and source breakdown;
- search by email/customer;
- current state and campaign effect;
- chronological evidence timeline;
- shop and policy-version filters;
- read-only evidence details;
- protected manual correction that always appends an event and requires a reason.

## Delivery Order

1. ✅ database migration, entities and state projector;
2. ✅ idempotent authenticated consent API and tests;
3. ✅ campaign preview markers, optional filter and immutable snapshot evidence;
4. ✅ append-only order-to-customer recovery history and backend analytics;
5. ✅ consent and recovered-customer audit UI implemented locally;
6. ✅ signed endpoint parked for future non-order forms;
7. ✅ Woo order-meta capture, SuppliKit consent feed and MailPal reconciliation implemented locally;
8. approve and publish the privacy/checkout text and immutable version;
9. deploy with reconciliation disabled, then run the domain-8 end-to-end pilot;
10. roll out to the remaining shops only after pilot evidence is complete;
11. production audit confirming no automatic consent inference;
12. only then resume SES sandbox infrastructure work.

## Local Verification Snapshot

Verified on 2026-07-12:

- migrations `CreateMarketingConsentLedger1777651900000` and
  `CreateMarketingCustomerRecoveryHistory1777652000000` ran successfully locally;
- local schema reports `26/26` migrations applied;
- all `28` MailPal Jest suites and `173` tests passed;
- focused SuppliKit consent-feed tests passed;
- both backend production builds passed;
- no existing import path was stopped or changed;
- no production migration, shop integration or deploy was performed.

## Verification Requirements

- repeated shop events create one consent event;
- unchecked checkout never becomes campaign-eligible;
- consent can follow `not_consented` with complete history;
- a later unchecked checkbox does not revoke an earlier affirmative consent;
- unsubscribe/objected override earlier consent;
- complaint and hard bounce remain suppressed after later consent events;
- snapshots exclude unknown and legacy-unverified permission;
- policy text and version are recoverable for every granted event;
- no test sends or production sends are enabled by this implementation.
