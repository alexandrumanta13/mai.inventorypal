# Marketing Email Delivery Architecture

Last updated: 2026-07-10

The current clean-launch discussion and its unresolved decisions are recorded in
[`SES_CLEAN_LAUNCH_DECISION_LOG.md`](./SES_CLEAN_LAUNCH_DECISION_LOG.md). That checkpoint supersedes
the older assumption that the initial IP mode is already fixed.

## Scope Decision

The project has two separate stages:

1. **List cleaning and validation** (current stage)
2. **Marketing email delivery** (later stage)

No marketing campaign sender should be enabled until the first stage has produced a controlled list with explicit send eligibility, suppression history, and auditable validation results.

The existing Elastic Email transactional flow remains separate from future marketing campaigns.

## What The Cleaning Stage Must Produce

Every address must have an explicit, traceable state:

- `safe_to_send`
- `pending`
- `review`
- `do_not_send`

The decision must preserve:

- original address
- corrected address, if any
- source (`SuppliKit`, Gmail, mail daemon, Elastic Email, import, manual)
- customer and domain linkage
- validation provider and batch ID
- provider status/sub-status and evidence
- timestamps and decision history

`verificationStatus` alone must never be used as campaign permission.

## Marketing Delivery Principles

- Transactional and marketing traffic use different subdomains, IPs and suppression policies.
- Marketing traffic must use a dedicated sending domain/subdomain, for example `news.example.ro`.
- SPF, DKIM, DMARC, Return-Path and unsubscribe handling must be configured and tested for every provider.
- A fallback provider must be configured and warmed before it is needed.
- Failover must not silently route through a shared IP.
- Provider events must be stored in our own audit history, including provider, IP/pool, message ID, recipient, event, reason and timestamp.

## Provider Shortlist

### Primary: Amazon SES

SES is the preferred cost-efficient primary provider if we build the campaign layer ourselves.

Published price anchors:

- outbound email: `$0.10 / 1,000`
- standard dedicated IP: `$24.95 / IP / month`
- managed dedicated IP: `$15 / account / month` plus usage pricing
- optional deliverability features and data transfer are billed separately

If the final requirement forbids shared-IP delivery, **standard dedicated IPs** remain the relevant
SES option. The initial shared-versus-dedicated decision is currently open and depends on the
auditable eligible volume and the warm-up strategy. SES managed dedicated IPs automate warm-up, but
the adaptive warm-up process can use the SES shared pool before the dedicated pool is fully
established.

Source: [Amazon SES pricing](https://aws.amazon.com/ses/pricing/) and [SES dedicated IP documentation](https://docs.aws.amazon.com/ses/latest/dg/dedicated-ip.html).

### Fallback 1: Twilio SendGrid

SendGrid is a serious fallback candidate and should remain on the shortlist.

Published price anchors:

- Email API Essentials: from `$19.95 / month`, shared IP
- Email API Pro: from `$89.95 / month`, dedicated IP included
- Pro 100K includes one dedicated IP
- additional dedicated IP: `$30 / month`
- API and Marketing Campaigns are billed as separate products

Use Pro or higher for the fallback. Essentials is not acceptable for the no-shared-IP requirement.

Source: [SendGrid Email API pricing](https://www.twilio.com/en-us/products/email-api/pricing) and [SendGrid dedicated IP documentation](https://support.sendgrid.com/hc/en-us/articles/9237413560219-Dedicated-IP-Addresses).

### Fallback 2: Elastic Email

Elastic Email is a practical secondary fallback because the project already uses it for transactional delivery.

Published price anchors:

- Email API: from `$19 / 50,000 emails`
- Email Marketing: from `$29 / month` for the entry plan
- private IPs are available as paid add-ons
- private IP pools can be assigned to selected campaigns or subaccounts

Before using it for marketing failover, confirm in writing that the selected private pool is exclusive and that the API cannot spill over to a shared pool.

Source: [Elastic Email pricing](https://help.elasticemail.com/en/articles/3331811-elastic-email-pricing-plans) and [private IP documentation](https://help.elasticemail.com/en/articles/4804547-private-ip-settings).

### Other Serious Option: Mailgun

Mailgun is technically strong, but more expensive at higher volume.

Published price anchors:

- Basic: from `$15 / month`
- Foundation: from `$35 / month` for 50,000 emails
- Scale: from `$90 / month` for 100,000 emails
- dedicated IP included at 100,000-email volume tiers
- additional dedicated IP: `$59 / IP / month`

Source: [Mailgun pricing](https://www.mailgun.com/pricing/).

### Policy-Flexibility Candidate: Brevo

Brevo is the most explicit reviewed platform about treating an existing B2C business relationship
as a potentially legitimate import category, in addition to contacts with affirmative opt-in. This
makes it worth evaluating for documented first-party customer cohorts.

This is not approval to route unverified legacy contacts through Brevo. Brevo can inspect or decline
imports, requires proof of legitimate collection and states that local law may impose stricter
requirements. Technical requirements such as API control, dedicated IP isolation, event fidelity,
immutable recipient audit and failover behavior must be evaluated before it can enter the routing
shortlist.

Source: [Brevo legitimate contact database guidance](https://help.brevo.com/hc/en-us/articles/213405965-Build-a-legitimate-contacts-database-for-optimal-deliverability-and-compliance) and [Brevo import guidance](https://help.brevo.com/hc/en-us/articles/115000719584-Import-your-contacts-to-Brevo).

### Provider Policy Boundary

The reviewed providers do not offer a legitimate bypass for unknown list provenance:

- SendGrid requires affirmative consent for non-transactional email;
- Mailgun requires explicit, provable consent and per-address acquisition evidence;
- Elastic Email requires explicit consent and double opt-in for commercial bulk contacts;
- Amazon SES may manually review list acquisition;
- Postmark broadcast streams isolate bulk traffic but do not change recipient eligibility.

Provider failover must always reuse the exact same immutable eligible audience snapshot. A provider
adapter must never broaden campaign eligibility.

Brevo remains an option for a ready-made marketing suite. Its default traffic is shared; dedicated IPs are available on Professional/Enterprise and are listed at `$251 / year`, so it is not the first choice for automatic infrastructure failover.

Source: [Brevo pricing and dedicated IPs](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans).

## Recommended Topology

```text
InventoryPal validation gate
        |
        v
Marketing campaign queue
        |
        +--> Amazon SES / standard dedicated IP pool (primary)
        |
        +--> SendGrid Pro / dedicated IP (fallback)
        |
        +--> Elastic Email private IP pool (secondary fallback)
```

The provider router must:

- retry transient failures without duplicating messages
- fail over only on provider outage or explicit provider rejection
- never fail over a `do_not_send` or `review` address
- keep an idempotency key per campaign and recipient
- record the selected provider, IP/pool, provider message ID and final event
- expose the exact provider route in the UI and export logs

The fallback providers must be warmed with controlled test traffic. A cold fallback is not a reliable fallback: sudden bulk traffic from a new IP can perform worse than the primary outage.

## Inbox Placement Reality

Dedicated IP isolates our reputation from other customers, but it does not guarantee inbox placement. Gmail explicitly states that providers cannot guarantee that messages pass its spam filters. Our own controls therefore remain mandatory:

- validated and consented recipients only
- hard bounce and complaint suppression
- one-click unsubscribe
- stable sending cadence and gradual warm-up
- domain and IP reputation monitoring
- Gmail Postmaster Tools and equivalent monitoring for Yahoo/Microsoft

The project may guarantee that it never intentionally uses a shared fallback after configuration is locked, but it cannot guarantee the mailbox provider's final placement decision.

## Decision

For the later marketing stage:

1. Use Amazon SES as primary; choose shared or Standard Dedicated only after the eligible-volume audit.
2. Prepare SendGrid Pro as the first fallback.
3. Keep Elastic Email Private IP as a secondary fallback because it is already integrated.
4. Keep marketing on a separate subdomain and separate from the current transactional flow.
5. Validation history and suppression prerequisites were closed operationally on 2026-07-11. Provider routing may now be designed behind a send-disabled adapter.

## Current Status And Next Step

The provider-independent campaign foundation was deployed to production on 2026-07-11:

1. campaign, immutable audience snapshot, recipient and delivery-attempt models exist;
2. snapshots include only `safe_to_send` recipients and dry-run re-checks current suppression;
3. recipient and noop-attempt idempotency is enforced by database keys;
4. the Campaigns UI and local smoke test verify the flow without sending email;
5. the production schema and UI are live, but no real provider call was performed.

The next boundary is provider event safety:

1. ✅ add unsubscribe, bounce, complaint and delivery contracts;
2. ✅ persist provider event IDs, raw payloads and before/after state idempotently;
3. ✅ implement hashed unsubscribe tokens and a read-only GET confirmation flow;
4. ✅ add an Amazon SES adapter in disabled mode with native SNS signature validation;
5. ✅ generate per-recipient one-click unsubscribe headers for future Raw MIME;
6. configure SES identity, DNS authentication, configuration set and SNS topics;
7. persist prepared Raw MIME audit metadata and test only with an internal seed list in SES sandbox;
8. add real `send` and `schedule` operations only after these protections are verified.

The old ZeroBounce batch `#3` is a closed audit exception: its eight identified rows are quarantined in `review` with reason `zerobounce_response_not_persisted`; two rows could not be identified from the original provider response. They must not be resubmitted automatically. New batches reserve every row before the provider request so this situation cannot repeat.
