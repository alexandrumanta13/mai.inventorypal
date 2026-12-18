# Marketing Shop Consent Integration

Status: deployed on SuppliKit (`inventorypal-marketing-consent v0.2.0`), live on D1 (`fabricadeasternuturi.ro`), rolling out next to D8 (`asternuturi-pucioasa.ro`) and D4 (`fabrica-pucioasa.ro`).

## Decision

WooCommerce does not call MailPal directly for order consent. The checkout remains responsible only
for collecting the optional choice and saving its evidence on the order. The existing order path
then transports the evidence:

```text
WooCommerce checkout
  -> immutable order meta
  -> existing InventoryPal Woo order sync
  -> SuppliKit order.rawData
  -> authenticated SuppliKit consent-events feed
  -> durable MailPal import worker
  -> append-only consent ledger
```

This keeps checkout independent of MailPal availability, avoids another WordPress secret and uses
the existing reconciliation and retry path. The first pilot remains domain `8`,
`asternuturi-pucioasa.ro`; primary is untouched.

## WooCommerce Evidence

The existing SuppliKit plugin now supports classic checkout and WooCommerce Checkout Block. The
field is optional and unchecked by default. Both choices are persisted:

```text
_mailpal_marketing_consent       yes | no
_mailpal_consent_policy_version  immutable published version
_mailpal_consent_notice_text     exact text shown to the customer
_mailpal_consent_recorded_at     UTC timestamp
```

The normal order payload already includes customer email, order number, IP address and user agent.
The plugin makes no network call for consent and never blocks checkout.

The capture in `inventorypal-marketing-consent v0.2.0` uses a built-in compliant default notice text
(with optional WP filter/constant override) and requires two `wp-config.php` constants to activate:

```php
define( 'INVENTORY_PAL_MARKETING_CONSENT_ENABLED', true );
define( 'INVENTORY_PAL_MARKETING_CONSENT_POLICY_VERSION', 'privacy-2026-07-28-v1' );
// Optional custom checkbox label override:
// define( 'INVENTORY_PAL_MARKETING_CONSENT_NOTICE_TEXT', 'APPROVED_OPTIONAL_CHECKBOX_TEXT' );
```

There is no MailPal endpoint or shared secret in WordPress.

## SuppliKit Feed

The authenticated integration API exposes:

```text
GET /integrations/inventorypal/consent-events
GET /api/integrations/inventorypal/consent-events
```

Supported query parameters are `daysBack`, `limit`, `offset` and optional `domainId`. The feed
returns every explicit checked or unchecked order decision, rather than the latest value aggregated
per customer. Its stable source event ID is:

```text
supplikit-order-{SUPPLIKIT_ORDER_ID}-marketing-consent
```

Pagination and the stable ID make overlapping daily reconciliation safe and idempotent.

## MailPal Reconciliation

Consent reconciliation runs after the corresponding customer/order ingestion, because the consent
ledger must reference an existing email record. It is non-blocking: a feed or row error is logged
and does not fail the customer import. Checked becomes `consented`; unchecked becomes
`not_consented`. An unchecked choice is a permission marker, not a technical `Do Not Send` action.

Activation is feature-gated:

```dotenv
INVENTORYPAL_CONSENT_IMPORT_ENABLED=false
```

Keep it false until the SuppliKit feed and pilot plugin are deployed and verified together.

## Parked HMAC Endpoint

`POST /api/marketing/consent/shop-events` remains implemented for future first-party forms or
account surfaces that do not create a SuppliKit order. It has raw-body HMAC verification, timestamp
checks, durable nonce replay protection and scoped actions. It is not the WooCommerce order path.

## Activation Order

1. approve and publish privacy wording and the optional checkbox text;
2. deploy the SuppliKit backend feed and plugin version `2.1.2` with capture still disabled;
3. deploy MailPal with `INVENTORYPAL_CONSENT_IMPORT_ENABLED=false`;
4. enable the three WordPress constants only on domain `8`;
5. place one unchecked and one checked test order;
6. verify the four Woo order meta fields and the SuppliKit order payload;
7. verify the authenticated SuppliKit feed for domain `8`;
8. enable MailPal consent import and run reconciliation;
9. verify two append-only events, projections, evidence timeline and duplicate replay;
10. observe the pilot before considering another shop.

## Local Verification

- all modified PHP files pass `php -l`;
- the SuppliKit backend production build passes;
- SuppliKit service tests cover checked, unchecked and domain pagination behavior;
- MailPal import tests cover enabled reconciliation and the disabled feature gate;
- no production deployment, shop activation or real order was performed.
