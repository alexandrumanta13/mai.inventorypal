# Marketing Events And Unsubscribe

Status: implemented, verified and deployed on 2026-07-11. The Amazon SES adapter exists in
send-disabled mode. No real marketing send is enabled.

## Purpose

The marketing event ledger owns campaign delivery evidence independently from validation-provider
history. It stores `delivery`, `bounce`, `complaint` and `unsubscribe` events, connects them to the
campaign recipient and delivery attempt when possible, and records the email state before and after
processing.

## State Rules

- `delivery` records evidence but never promotes a risky or suppressed email;
- soft bounce moves an otherwise sendable email to `review`;
- soft bounce never weakens an existing `do_not_send` state;
- hard bounce applies `do_not_send` and `invalid`;
- hard bounce after unsubscribe records `bounce_after_unsubscribe`;
- complaint applies terminal `do_not_send` with reason `marketing_complaint`;
- unsubscribe applies terminal `do_not_send` with reason `marketing_unsubscribed`;
- an unsubscribe arriving after a hard bounce does not replace the stronger bounce state;
- provider and event ID form a database unique key, so webhook retries are idempotent.

Every durable event stores:

- provider event and message IDs;
- campaign, recipient, attempt and email references when resolved;
- recipient address and occurrence time;
- raw provider payload;
- processing and suppression result;
- verification status, send eligibility and reason before and after processing.

## Unsubscribe Safety

Unsubscribe links use a random opaque token. Only its SHA-256 hash is stored.

- authenticated code issues a token for a campaign recipient;
- issuing a new token revokes older active tokens for that recipient;
- `GET` returns a masked confirmation preview and never changes email state;
- `POST` applies unsubscribe through the same durable event service;
- repeated `POST` requests return success without creating duplicate events;
- revoked or unknown links do not expose recipient information;
- tokens expire after one year unless they were already used.

The browser confirmation page is `/unsubscribe/:token`, outside the authenticated application
layout. SES recipient preparation now produces:

- footer merge value `unsubscribe_url` for the browser confirmation page;
- `List-Unsubscribe: <one-click API URL>`;
- `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.

These headers are prepared for a future SES Raw MIME message. They are not sent in this phase.
Amazon SES API v2 does not allow these custom headers in Simple or Templated content, so the later
sender must use Raw content or consciously adopt SES-managed subscription lists.

## API

Authenticated:

- `GET /api/marketing/events`
- `GET /api/marketing/events/summary`
- `POST /api/marketing/events/ingest`
- `POST /api/marketing/unsubscribe/tokens`
- `GET /api/marketing/provider/status`
- `POST /api/marketing/provider/prepare/:recipientId`

Public but protected by webhook secret:

- `POST /api/marketing/events/webhook/:provider`
- `POST /api/marketing/events/ses-sns`

Public opaque-token endpoints:

- `GET /api/marketing/unsubscribe/:token`
- `POST /api/marketing/unsubscribe/:token`

## Configuration

```dotenv
MARKETING_EVENT_WEBHOOK_SECRET=
MARKETING_PUBLIC_APP_URL=https://app.example.com
MARKETING_PUBLIC_API_URL=https://api.example.com/api
MARKETING_SES_SEND_ENABLED=false
AWS_SES_REGION=eu-central-1
AWS_SES_FROM_EMAIL=newsletter@example.com
AWS_SES_CONFIGURATION_SET=mailpal-marketing
AWS_SES_SNS_TOPIC_ARNS=arn:aws:sns:eu-central-1:123456789012:mailpal-events
```

The generic webhook refuses every request while its secret is empty and rejects provider `ses`.
SES must use `/ses-sns`, which verifies the SNS signature, HTTPS certificate URL and exact topic ARN
allowlist before parsing any event. SNS subscription confirmations are verified but never followed
automatically. The application also refuses to start if `MARKETING_SES_SEND_ENABLED=true` during
this phase.

The implementation follows the official AWS guidance for
[SNS signature verification](https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html),
[SES event payloads](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html)
and [SES header restrictions](https://docs.aws.amazon.com/ses/latest/dg/header-fields.html).

## SES Event Normalization

- `Delivery` becomes a non-promoting delivery event;
- `Bounce/Permanent` becomes hard bounce;
- non-permanent bounce and `DeliveryDelay` become soft bounce;
- `Complaint` becomes terminal complaint;
- complaint payloads with ambiguous recipients are rejected;
- SNS message ID plus event type and recipient hash form a stable provider event ID;
- SES message ID is retained to resolve the original delivery attempt;
- unknown SES event types are verified and ignored without changing email state.

## Local Verification

```bash
npm run test:marketing-events-smoke
```

The smoke test is restricted to localhost. It creates a synthetic recipient, verifies delivery
idempotency, confirms that unsubscribe `GET` is read-only, repeats unsubscribe `POST`, applies a hard
bounce and checks the full before/after history. All synthetic records are removed at the end.
