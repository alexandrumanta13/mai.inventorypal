# Marketing - Current State

Checkpoint: 2026-07-11

Production status: deployed on 2026-07-11 with real marketing sending disabled.

Local status: consent ledger, recovered-customer analytics, combined audit workspace and the
WooCommerce -> SuppliKit -> MailPal domain-8 consent path are implemented on 2026-07-12, not
deployed. The signed direct endpoint is parked for future non-order forms.

## Executive Summary

MailPal now has a provider-independent marketing foundation that can prepare campaigns and preserve
their complete audit trail without sending real email. The current implementation is intentionally
send-disabled: it supports templates, safe audience selection, immutable recipient snapshots,
dry-runs, delivery-event ingestion and unsubscribe handling, but it exposes no production send or
schedule operation.

The central consent ledger and checkout transport now exist locally. The remaining gate is policy
approval plus a controlled domain-8 end-to-end pilot. Amazon SES infrastructure and the internal
seed-list sandbox follow only after those controls are verified.

## What Is Visible In The Application

The authenticated sidebar contains a dedicated **Marketing** section:

- **Campaigns** - create a draft from a published template, preview the audience, freeze a snapshot,
  run a zero-delivery dry-run and inspect every captured recipient;
- **Templates** - create and edit MJML templates, preview merge data, publish immutable versions and
  retain revision history;
- **Delivery events** - inspect normalized delivery, bounce, complaint and unsubscribe evidence,
  plus the current Amazon SES configuration/readiness state.

The public route `/unsubscribe/:token` provides a confirmation page. Opening the page is read-only;
only the explicit confirmation request applies the suppression.

## Complete Flow Available Today

```text
Published template version
        |
        v
Campaign draft
        |
        v
Audience preview (counts only)
        |
        v
Immutable snapshot (safe_to_send only)
        |
        v
Suppression re-check + noop dry-run
        |
        v
Recipient and delivery-attempt audit

Provider event / unsubscribe confirmation
        |
        v
Idempotent marketing event ledger
        |
        v
Email state transition + permanent audit history
```

## Safety Guarantees

- Only `safe_to_send` addresses enter a campaign snapshot.
- Snapshot membership is immutable and keeps the exact email, source and validation evidence.
- Eligibility is checked again during the dry-run.
- Unsubscribe, complaint, hard bounce and manual do-not-send decisions override campaign state.
- Repeated dry-runs and repeated provider events are idempotent.
- A delivery event records evidence but never promotes an unsafe address.
- Unsubscribe links are opaque; only SHA-256 token hashes are stored.
- The Amazon SES adapter reports configuration health but refuses every send.
- Application startup is rejected if `MARKETING_SES_SEND_ENABLED=true` in the current phase.
- The current transactional Elastic Email stream is not used for marketing campaigns.

## Data And Audit Trail

The marketing module owns durable records for:

- templates, revisions, published versions and assets;
- test-send render audits through a noop provider;
- campaigns and frozen template checksums;
- campaign recipients and captured eligibility evidence;
- delivery attempts and idempotency keys;
- delivery, bounce, complaint and unsubscribe events;
- email state before and after every processed event;
- hashed unsubscribe tokens and their lifecycle.
- consent decisions and their current-state projection;
- order-confirmed transitions from an unlinked legacy address to a real customer, including shop,
  order and permission evidence without assuming campaign attribution.

## Current Provider Boundary

Amazon SES is represented by a send-disabled adapter. The application can:

- report missing SES configuration;
- prepare per-recipient unsubscribe URLs and RFC 8058 headers;
- verify signed SNS messages against an exact topic allowlist;
- normalize SES delivery, bounce, delay and complaint events.

The application cannot:

- call the SES send API;
- schedule a campaign;
- deliver a test email through SES;
- route to SendGrid or Elastic Email as a marketing fallback.

No AWS SDK sender is installed and no public send endpoint exists.

## Verification Baseline

Before this checkpoint:

- 24 Jest suites and 152 tests passed;
- the complete backend and frontend production build passed;
- the campaign smoke test confirmed immutable snapshots, zero deliveries and idempotent dry-runs;
- the marketing-event smoke test confirmed durable events, read-only unsubscribe preview and
  idempotent suppression;
- all five marketing migrations passed locally in sequence.

## Production Deployment

The first production deployment of this checkpoint completed on 2026-07-11:

1. the normal production preflight passed;
2. Gmail, verification, typo and import queues were idle before the restart;
3. database backup `inventorypal_email_pre_migration_20260711_144108.sql.gz` was created;
4. all five marketing migrations ran in one successful transaction, bringing production to 23/23;
5. the Angular build and backend were deployed through `deploy-production.sh`;
6. API, Redis, MariaDB and all three PM2 processes passed post-deploy checks;
7. every new Marketing lazy chunk returned HTTP 200;
8. all queues returned to idle after the first post-deploy SuppliKit import;
9. Amazon SES remains explicitly **Disabled** and there is no real send endpoint.

## Next Chapter

The next implementation phase is the consent and policy gate:

1. ✅ add an append-only consent event ledger without stopping customer/email ingestion;
2. ✅ keep `email_sources` as provenance and mark marketing permission separately;
3. ✅ expose authenticated idempotent consent endpoints and snapshot evidence locally;
4. ✅ append order-confirmed customer recovery events and expose backend analytics locally;
5. ✅ add the Marketing consent and recovered-customer audit workspace;
6. ✅ keep a signed, replay-protected endpoint parked for non-order first-party surfaces;
7. ✅ capture Woo decisions on orders and reconcile them through the existing SuppliKit path;
8. approve and publish the versioned privacy and checkout wording;
9. deploy disabled, run the domain-8 pilot and verify checked plus unchecked evidence end to end;
10. resume SES infrastructure and internal-only sandbox work only after this gate passes.

Related documents:

- [Template Builder Architecture](./TEMPLATE_BUILDER_ARCHITECTURE.md)
- [Marketing Campaign Implementation Plan](./MARKETING_IMPLEMENTATION_PLAN.md)
- [Marketing Events And Unsubscribe](./MARKETING_EVENTS_AND_UNSUBSCRIBE.md)
- [Marketing Email Delivery Architecture](./EMAIL_MARKETING_DELIVERY_ARCHITECTURE.md)
- [Amazon SES Clean Launch Decision Log](./SES_CLEAN_LAUNCH_DECISION_LOG.md)
- [Marketing Consent Ledger](./MARKETING_CONSENT_LEDGER.md)
