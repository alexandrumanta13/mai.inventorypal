# MailPal Template Builder Architecture

## Implementation Status

Phase 1 was deployed to production on 2026-07-11.

- database migrations are applied locally;
- the authenticated CRUD, compile and publish API passed an end-to-end smoke test;
- `Master newsletter` is stored as an active versioned template;
- the Angular library and editor routes are available through the local API proxy;
- backend and frontend production builds pass;
- the production deployment is complete; no real email sending was performed.

Phase 2 content controls started locally on 2026-07-11.

- the backend owns a catalog of 10 allowed merge tags;
- subject, preheader and MJML are validated as one content unit;
- unknown tags and a missing `{{unsubscribe_url}}` block publishing;
- subject and preheader length checks remain non-blocking warnings;
- preview renders merge tags with safe sample data;
- the editor inserts approved tags into subject, preheader or selected text/button content;
- used variables are persisted in `variablesSchema`.
- edits autosave after a short idle window;
- every save carries a template revision and stale sessions receive HTTP `409`;
- a public HTTPS asset registry stores reusable image metadata;
- assets can be applied to a selected image block or inserted into a selected column.

Phase 4 campaign integration started locally on 2026-07-11.

- campaigns select an active immutable template version;
- audience preview and immutable `safe_to_send` snapshots are implemented;
- suppression is re-checked during the delivery dry-run;
- the noop delivery ledger is idempotent and reports zero real deliveries;
- the Angular Campaigns workspace exposes recipient-level audit data.

## Decision

MailPal owns the email template lifecycle. The builder does not depend on TheMarketer or on the future delivery provider.

The first implementation uses:

- GrapesJS as the visual editing engine;
- `grapesjs-mjml` as the email-safe component layer;
- MJML on the NestJS backend as the canonical HTML compiler;
- MySQL for editable projects, immutable versions and compiled output.

We use the open-source framework through its public APIs. We do not copy UI or source code from commercial editors. MailPal supplies the product-specific interface, commerce blocks, storage, validation and campaign integration.

## Ownership Boundaries

### GrapesJS

- visual canvas;
- component selection and drag-and-drop;
- undo and redo;
- device preview;
- project JSON serialization.

### MJML

- responsive email structure;
- email-client-oriented HTML generation;
- strict compile-time validation.

### MailPal

- template library and lifecycle;
- autosave and explicit publishing;
- immutable version history;
- image and asset ownership;
- merge tags and sample data;
- required legal footer and unsubscribe link;
- SuppliKit product blocks;
- test sends and campaign assignment;
- audit history.

## Canonical Data

Each editable template stores:

- `builderProject`: GrapesJS project JSON used to resume visual editing;
- `mjmlSource`: portable source used for validation and compilation;
- `compiledHtml`: last successfully compiled preview;
- subject, preheader and declared variables;
- draft status and current published version.

Publishing creates an immutable version containing the exact project JSON, MJML, HTML, subject, preheader and SHA-256 checksum. A campaign must reference a published version, never a mutable draft.

## Template Lifecycle

1. Create a draft from a MailPal master template.
2. Edit blocks visually and autosave project JSON plus MJML.
3. Compile MJML on the backend for preview.
4. Validate subject, preheader, links, images, merge tags and unsubscribe content.
5. Send an internal test.
6. Publish an immutable version.
7. Attach the published version to a campaign draft.
8. Freeze the campaign recipient snapshot independently of template editing.

## Initial Blocks

The first release exposes only reliable email components:

- section and columns;
- heading and text;
- image;
- button;
- divider and spacer;
- social links;
- brand header;
- legal footer with `{{unsubscribe_url}}`.

Commerce blocks follow after the editor foundation is stable:

- SuppliKit product lookup;
- product card and product grid;
- regular and discounted price;
- voucher;
- recommendation and last-order blocks.

## API Foundation

- `GET /api/marketing/templates`
- `POST /api/marketing/templates`
- `GET /api/marketing/templates/:id`
- `PATCH /api/marketing/templates/:id`
- `POST /api/marketing/templates/:id/compile`
- `POST /api/marketing/templates/:id/validate`
- `POST /api/marketing/templates/:id/publish`
- `GET /api/marketing/templates/merge-tags`
- `GET /api/marketing/assets`
- `POST /api/marketing/assets`
- `POST /api/marketing/templates/:id/test-send`
- `GET /api/marketing/templates/:id/test-sends`

Compilation is server-side. Browser-generated HTML is never trusted as the campaign artifact.

## Delivery Separation

Template creation and email delivery are separate adapters:

```text
Template builder -> published template version -> campaign snapshot -> provider adapter
```

This allows MailPal to move from a no-op provider to Amazon SES and a fallback provider without migrating templates.

## Rollout

### Phase 1: Editor Foundation

- [x] template entities and migrations;
- [x] CRUD, compile and publish API;
- [x] template library;
- [x] GrapesJS/MJML editor route;
- [x] desktop/mobile preview;
- [x] save and reload.

### Phase 2: Production Content Controls

- [x] autosave state and conflict protection;
- [x] public HTTPS asset registry and editor insertion;
- object-storage upload adapter and CDN ownership;
- [x] merge-tag catalog and sample data;
- [x] legal/content validation foundation;
- [x] allowlisted test-send simulation and persistent audit;
- real internal test provider adapter;
- thumbnail generation.

### Phase 3: Commerce

- secured SuppliKit catalog adapter;
- product and recommendation blocks;
- dynamic price and availability rendering;
- reusable brand blocks.

### Phase 4: Campaign Integration

- [x] published template selection;
- [x] immutable campaign content version;
- [x] audience snapshot and suppression recheck;
- [x] no-op delivery ledger and Campaigns UI;
- provider event contracts and disabled SES adapter;
- SES sandbox integration only after unsubscribe and complaint handling.

## Exit Criteria For Phase 1

- [x] a draft can be created, edited, saved and reopened;
- [x] valid MJML compiles to HTML on the backend;
- [x] invalid MJML is rejected with actionable errors;
- [x] publishing creates a new immutable, checksummed version;
- [x] production sending remains disabled.

## Dependency Baseline

The initial dependency audit found no advisory attributed directly to `mjml`, `grapesjs` or
`grapesjs-mjml`. The repository does have pre-existing advisories in its Angular 20.2 and NestJS
10/Fastify dependency lines. Framework security upgrades are a separate production-readiness task;
they must not be hidden inside the builder implementation or applied with forced major upgrades.

## Asset Boundary

The current asset library registers images that are already available through a public HTTPS URL.
It deliberately does not upload files to the application server because local server paths are not
valid email assets and would break in recipients' inboxes. A later storage adapter will upload to
S3-compatible object storage, return a stable CDN URL and then register the same asset record.

## Test-Send Boundary

The current test-send flow renders the saved draft, validates it, computes a content checksum and
persists every permitted or blocked attempt. Its provider is `noop`, so status is `simulated` and no
email is delivered. In development, an empty allowlist permits only the authenticated user's own
address. In production, `MARKETING_TEST_RECIPIENT_ALLOWLIST` is mandatory even for simulation.

A real internal test provider must replace the adapter explicitly. It must retain the allowlist,
audit ledger and idempotency key, and must not reuse the campaign audience or silently route through
the transactional Elastic Email stream.
