# Next Steps - Development Roadmap

## Security Backlog

### Secure Login Roadmap 🧭
**Status**: Documented, parked for later.

See [SECURE_LOGIN_ROADMAP.md](./SECURE_LOGIN_ROADMAP.md).

Recommended path:
- Google OpenID Connect login with exact email allowlist.
- Local password login kept as break-glass fallback.
- TOTP 2FA required for admin fallback accounts.
- No SMS-based 2FA.

## Current Sprint (In Progress)

### 0. Validation Intake Gate ✅
**Goal**: Centralize validation before automatic customer creation. Completed and operating in production.

See [VALIDATION_INTAKE_GATE.md](./VALIDATION_INTAKE_GATE.md).
See also [VALIDATION_PREP_PLAN.md](./VALIDATION_PREP_PLAN.md).
Production rollout checklist: [PRODUCTION_VALIDATION_ROLLOUT.md](./PRODUCTION_VALIDATION_ROLLOUT.md).
Marketing implementation plan: [MARKETING_IMPLEMENTATION_PLAN.md](./MARKETING_IMPLEMENTATION_PLAN.md).
Current marketing checkpoint: [MARKETING_CURRENT_STATE.md](./MARKETING_CURRENT_STATE.md).
SES clean-launch discussion: [SES_CLEAN_LAUNCH_DECISION_LOG.md](./SES_CLEAN_LAUNCH_DECISION_LOG.md).

Immediate focus:
- Documented intake rules for SuppliKit, Gmail, WooCommerce, Shopify, CSV and JSON.
- Build a shared validation gate service.
- Add explicit `sendEligibility` so campaigns do not infer sendability from `verificationStatus`.
- Connect SuppliKit automatic import/webhook to the gate.
- Keep typo, bounce, suppression and external provider flows separated but connected.

Local progress:
- Structured intake reason codes are implemented.
- Validation batch/event tracking is implemented locally.
- `sendEligibility`, `doNotSendReason`, `lastValidationSource` and `lastValidationAt` are implemented locally.
- Dashboard analytics for `sendEligibility` are implemented locally.
- Emails list filters for `sendEligibility` and `doNotSendReason` are implemented locally.
- Campaign CSV export is gated by `sendEligibility` and defaults to `safe_to_send` locally.
- Gmail historical job `43` finished and the validation rollout was completed.
- Validation closure is complete; provider-independent marketing development is now active.
- The later provider decision is documented in [EMAIL_MARKETING_DELIVERY_ARCHITECTURE.md](./EMAIL_MARKETING_DELIVERY_ARCHITECTURE.md): Amazon SES Standard Dedicated IP primary, SendGrid Pro fallback, Elastic Email Private IP secondary fallback.

Validation closure:

1. ✅ Audit and reconcile send-eligibility totals.
2. ✅ Finish bounce-recovery review; remaining typo review is a gated hygiene backlog.
3. ✅ Validate controlled batches with durable ZeroBounce submission/result history.
4. ✅ Verify daily Gmail and Elastic jobs preserve campaign protections.
5. ✅ Build the provider-independent marketing campaign foundation.
6. ✅ Add provider event contracts and unsubscribe handling.
7. ✅ Add a send-disabled SES adapter and native SNS signature validation.
8. ✅ Implement the mark-only central consent ledger backend and snapshot evidence locally.
9. ✅ Record and analyze legacy-email-to-real-customer recovery events without assuming campaign attribution.
10. ✅ Add the consent/recovered-customer audit UI.
11. ✅ Keep the signed shop integration available for future non-order forms.
12. ✅ Implement Woo order evidence, the SuppliKit consent feed and durable MailPal reconciliation.
13. **Next:** approve policy/checkbox wording, deploy all three layers disabled and run the domain-8 pilot.
14. After consent is verified end to end, prepare SES infrastructure and an internal-only sandbox sender.

### 0.1 Marketing Campaign Foundation ✅

Template-builder implementation is tracked in
[`TEMPLATE_BUILDER_ARCHITECTURE.md`](./TEMPLATE_BUILDER_ARCHITECTURE.md). The Phase 1 foundation now
includes template persistence, MJML compilation, immutable publishing and the Angular editor routes.
The local database migration and authenticated end-to-end smoke test passed on 2026-07-11. The
provider-independent marketing checkpoint was deployed to production later that day with sending
disabled.

Phase 2 content controls now include the approved merge-tag catalog, sample-data preview,
server-side content validation, publishing protection, conflict-safe autosave and a public HTTPS
asset registry. Object-storage upload, thumbnail generation and allowlisted internal test sends
through a real provider remain pending. Test-send rendering, allowlist enforcement and audit are
implemented with a noop provider that never delivers email.

Completed locally on 2026-07-11:

- campaign entities and draft lifecycle;
- immutable audience snapshots restricted to `safe_to_send`, default 1,000 and maximum 10,000;
- suppression checks at snapshot and dry-run time;
- idempotent campaign-recipient and delivery-attempt ledgers;
- dry-run using provider `noop`, with explicit zero-delivery reporting;
- Campaigns UI with audience filters, metrics and recipient audit;
- reusable local smoke test covering snapshot immutability and dry-run idempotency;
- production deployment completed with no real provider calls and no send endpoint.

Next implementation target:

- ✅ normalized delivery, bounce, complaint and unsubscribe event contracts;
- ✅ idempotent provider event persistence with before/after state;
- ✅ hashed unsubscribe tokens, confirmation page and suppression history;
- ✅ disabled Amazon SES adapter and native SNS verification;
- ✅ per-recipient List-Unsubscribe and one-click headers for future Raw MIME;
- ✅ append-only marketing consent ledger and current-state projection, without blocking ingestion;
- ✅ authenticated consent API with policy-version evidence;
- ✅ campaign preview markers, optional permission filter and snapshot evidence;
- ✅ append-only order-to-customer recovery history with shop and permission snapshots;
- ✅ signed form/account consent API with durable replay protection, parked for non-order surfaces;
- ✅ Woo order-meta consent capture and SuppliKit reconciliation feed;
- ✅ Marketing consent and recovered-customer audit workspace;
- future campaign attribution based only on campaign/click/UTM evidence;
- internal seed-list sandbox flow;
- no public `send` or `schedule` endpoint yet.

### Production incident: SuppliKit import #949
On 2026-07-10, webhook import job `#949` was accepted at `10:47 UTC`, then the API restarted at `11:17:58 UTC`. The in-memory import execution was lost while the database row remained `running` at `1300/1966`. The stale reconciler correctly marked it `failed` at `12:47:37 UTC`; the next webhook created job `#950`, which completed `1971/1971` at `12:48:49 UTC`.

The stale-job protection and durable SuppliKit queue are deployed. A dedicated BullMQ import worker is online; see [SUPPLIKIT_DURABLE_IMPORT.md](./SUPPLIKIT_DURABLE_IMPORT.md). The one-time restart of the general worker was completed with all Gmail, verification and typo queues idle.

Incremental validation smoke test `#960` completed in production on 2026-07-10. It processed `1975/1975` records, validated only the `2` newly created addresses and skipped verification for `1842` duplicate email rows.

Validation UI cleanup is in progress. The first pass separates Overview, Recoveries, ZeroBounce and Suppression; ZeroBounce queue/history are separate panes, historical batches are collapsed by default, and manual CSV remains an explicit fallback.

Validation frontend loading was isolated on 2026-07-10:

- `/verification` is now route-level lazy loaded instead of bundled into every application page
- the initial production bundle dropped from about `647 kB` to `558 kB` raw
- Validation is served as a separate `92 kB` lazy chunk
- Overview no longer loads suppression data
- ZeroBounce batch history loads only when its pane is opened
- Suppression data loads only when the Suppression workspace is opened

Application-wide lazy routing followed in the same pass:

- Dashboard, Emails, Customers and Import are standalone lazy routes
- the initial bundle dropped further to about `403 kB` raw, below the `500 kB` warning budget
- production serves independent chunks for all five operational pages
- Validation Overview, Recovery, ZeroBounce and Suppression are now independent standalone child components with their own state and responsive styles
- Recovery owns its filters, pagination, manual correction and decision API calls; accepting the original address still invalidates the external-validation queue
- ZeroBounce owns its queue, explicit selection, credits, API submission and CSV fallback; batch history is a separate collapsed audit component
- the Validation shell now owns only global totals, workflow navigation and cross-workspace refresh signals

Recovery production audit on 2026-07-11:

- `0` pending, `24` accepted and `31` marked do-not-send
- all `31` ignored candidates have persisted suppression rows and their original bounced rows are also do-not-send
- none of the `24` accepted recoveries is safe-to-send: `21` remain under internal review, `2` remain under ZeroBounce review and `1` is invalid/do-not-send
- manual correction is now a single `Save & use` decision; stale API responses can no longer be displayed as successful actions
- read-only verification can be repeated with `scripts/audit-production-recoveries.sh`

ZeroBounce production audit on 2026-07-11:

- current provider balance is `85` credits; the audit uses only `getcredits` and does not consume credits
- batch `#4` is complete and reconciled: `5/5` responses, `2` valid, `1` invalid and `2` review; no duplicate submissions, unresolved reservations or state mismatches
- historical batch `#3` records the response-loss incident: `8` known submitted addresses from the original `10`-credit run, but no provider response was persisted
- all `8` identified rows are quarantined in `review`; batch `#3` is marked failed and the UI labels it `Response unavailable`
- current unvalidated queues contain `925` typo recoveries, `18` internal SMTP failures and `1,344` external-review rows
- read-only verification can be repeated with `scripts/audit-production-zerobounce.sh`

Daily protection audit on 2026-07-11:

- Gmail daily jobs `49` through `53` completed; all current queues are idle
- the two failed Gmail jobs are historical manual backfills from May, not current cron runs
- protected unsubscribe and manual-test promotions to `safe_to_send`: `0`
- latest external do-not-send verdicts promoted to `safe_to_send`: `0`
- protection tests across Gmail, Elastic and send eligibility: `42/42` passed

---

### 1. Email Analytics Section ⏳
**Goal**: Add analytics dashboard to emails page

**Features to Implement**:
- [x] Email domain distribution (already have API endpoint)
- [ ] Stats cards at top of page:
  - Total emails
  - Total with customers
  - Average quality score
  - Verification status breakdown
- [ ] Top 10 domains chart (bar chart or table)
- [ ] Verification status pie chart
- [ ] Quality score distribution histogram
- [ ] Daily/weekly growth trend line chart

**Proposed Analytics**:
1. **Domain Analytics**
   - Emails per domain (top 20)
   - Percentage distribution
   - Customer linkage rate per domain

2. **Quality Metrics**
   - Quality score distribution (0-20, 21-40, 41-60, 61-80, 81-100)
   - Verification status breakdown
   - Disposable email percentage
   - Role-based email percentage

3. **Growth Metrics**
   - Emails added per day (last 30 days)
   - Emails added per week (last 12 weeks)
   - Trend line

4. **Customer Metrics**
   - Emails linked to customers
   - Emails without customers
   - Linkage rate by domain

5. **Risk Assessment**
   - Risky emails count
   - Invalid emails count
   - Disposable emails count
   - Unsubscribed emails count

**Backend Requirements**:
```typescript
// New endpoints needed:
GET /api/emails/analytics/overview
GET /api/emails/analytics/domains
GET /api/emails/analytics/quality-distribution
GET /api/emails/analytics/growth-trend
```

**Frontend Implementation**:
- Use Chart.js or ng2-charts for visualizations
- Create separate analytics component or section
- Make it collapsible/expandable
- Cache analytics data (refresh button)

---

### 2. Email Component Styling Improvements ⏳
**Goal**: Improve UI/UX of emails list

**Improvements to Make**:
- [ ] Better table design:
  - Striped rows
  - Hover effects
  - Better spacing
  - Sticky header
- [ ] Improved badge colors:
  - Green for valid
  - Red for invalid
  - Orange for risky
  - Yellow for disposable
  - Gray for pending
  - Dark gray for unsubscribed
- [ ] Loading states:
  - Skeleton loaders instead of spinner
  - Progressive loading
- [ ] Empty states:
  - Better empty state design
  - Suggestions when no results
- [ ] Responsive design:
  - Mobile-friendly table
  - Horizontal scroll on mobile
  - Compact view option
- [ ] Action improvements:
  - Dropdown menu instead of 2 buttons
  - More actions (View Details, Delete, etc.)
  - Confirmation modals instead of browser alerts
- [ ] Filters enhancement:
  - Clear filters button
  - Active filters indicator
  - Save filter presets

---

## Sprint 2: Customers Management

### 3. Customers List Component 📋
**Goal**: Create customers management interface

**Features**:
- [ ] Paginated customers table
- [ ] Search by:
  - Email
  - Name
  - Phone
  - Customer ID
- [ ] Filters:
  - Primary domain
  - Country
  - City
  - Preferred payment method
  - Has multiple domains
  - Total spent range
  - Order count range
- [ ] Sort by:
  - Name
  - Email
  - Total spent
  - Order count
  - Created date
- [ ] Columns:
  - Customer ID
  - Name
  - Email
  - Phone
  - Primary domain
  - Domains count
  - Total spent (sum across domains)
  - Total orders (sum across domains)
  - Created date
  - Actions

**Backend Requirements**:
```typescript
// Enhance existing endpoint:
GET /api/customers
  ?page=1
  &limit=100
  &search=john
  &domain=1
  &country=RO
  &sortBy=totalSpent
  &sortOrder=desc
  &minSpent=100
  &maxSpent=1000
  &minOrders=5
  &maxOrders=50
```

---

### 4. Customer Details Component 📋
**Goal**: View and edit customer details

**Features**:
- [ ] Customer information card:
  - Full name, email, phone
  - Address details
  - Payment preferences
  - Primary domain
- [ ] Domain associations table:
  - List all domains customer has ordered from
  - Per-domain stats (orders, spent)
  - WooCommerce customer ID per domain
- [ ] Email records:
  - All email records linked to customer
  - Email sources
  - Acquisition dates
- [ ] Edit functionality:
  - Edit customer information
  - Change primary domain
  - Merge duplicate customers
- [ ] Order history (if available):
  - Fetch from WooCommerce
  - Display order timeline
  - Total revenue per domain

**Backend Requirements**:
```typescript
GET /api/customers/:id                 // Get customer details
GET /api/customers/:id/domains         // Get domain associations
GET /api/customers/:id/emails          // Get linked emails
PATCH /api/customers/:id               // Update customer
POST /api/customers/:id/merge/:otherId // Merge customers
```

---

### 5. Customer Segmentation 📋
**Goal**: Create and manage customer segments

**Features**:
- [ ] Tags system:
  - VIP
  - Frequent Buyer
  - At Risk
  - New Customer
  - Dormant
  - Custom tags
- [ ] Automatic segment assignment:
  - Based on order count
  - Based on total spent
  - Based on last order date
  - Based on domains count
- [ ] Custom segments:
  - Create segment with filters
  - Save segment
  - Export segment to CSV
- [ ] Segment analytics:
  - Size of each segment
  - Growth over time
  - Conversion rates

**Backend Requirements**:
```typescript
GET /api/customers/segments            // List all segments
POST /api/customers/segments           // Create segment
GET /api/customers/segments/:id        // Get segment members
PUT /api/customers/segments/:id        // Update segment
DELETE /api/customers/segments/:id     // Delete segment
POST /api/customers/segments/:id/export // Export to CSV
```

---

## Sprint 3: Email Verification System

### 6. Automated Email Verification 📋
**Goal**: Implement automatic email validation

**Features**:
- [ ] Syntax validation:
  - RFC 5322 compliance
  - Common typo detection
  - Suggestion engine
- [ ] DNS validation:
  - MX record lookup
  - Domain existence check
  - SPF/DKIM verification
- [ ] SMTP validation:
  - SMTP server connection
  - RCPT TO verification
  - Rate limiting (100/hour per domain)
  - Retry logic
- [ ] Disposable detection:
  - Maintain disposable domain list
  - Regular updates
  - API integration (disposable.email)
- [ ] Role-based detection:
  - Common patterns (info@, admin@, etc.)
  - Configurable patterns

**Backend Implementation**:
```typescript
// New module: email-verification
src/modules/email-verification/
  ├── services/
  │   ├── syntax-validator.service.ts
  │   ├── dns-validator.service.ts
  │   ├── smtp-validator.service.ts
  │   └── verification-orchestrator.service.ts
  ├── processors/
  │   └── verification.processor.ts  // Bull queue processor
  └── controllers/
      └── verification.controller.ts

// New endpoints:
POST /api/verification/verify-single/:emailId  // Verify one email
POST /api/verification/verify-batch            // Verify multiple
POST /api/verification/verify-all              // Queue all pending
GET /api/verification/status/:jobId            // Get verification job status
```

---

### 7. Queue System (Bull) 📋
**Goal**: Background job processing for verification

**Features**:
- [ ] Install and configure Bull
- [ ] Create verification queue
- [ ] Batch processing (1000 emails per job)
- [ ] Progress tracking
- [ ] Retry logic (3 attempts)
- [ ] Failed job handling
- [ ] Queue dashboard (Bull Board)

**Configuration**:
```typescript
// verification.queue.ts
export const VERIFICATION_QUEUE = 'email-verification';

// Job types:
- verify-single
- verify-batch
- verify-domain
- verify-all-pending
```

---

## Sprint 4: Campaign Management

### 8. Campaign Creation 📋
**Goal**: Create and manage email campaigns

**Features**:
- [ ] Campaign wizard:
  - Step 1: Campaign details (name, subject, from)
  - Step 2: Select recipients (segments, filters)
  - Step 3: Email template/content
  - Step 4: Schedule
  - Step 5: Review and launch
- [ ] Template builder:
  - [x] Drag-and-drop MJML editor foundation
  - Pre-built templates
  - [x] Controlled variable insertion
  - [x] Server-compiled preview
  - [x] Immutable version publishing
  - [x] Required unsubscribe and unknown-tag publishing guard
  - [x] Revision-safe autosave
  - [x] Public HTTPS asset registry
  - [x] Audited test-send simulation with recipient allowlist
  - Object-storage upload and real internal test provider
- [ ] Recipient selection:
  - Choose segments
  - Apply filters
  - Exclude unsubscribed
  - Estimated reach
- [ ] Scheduling:
  - Send immediately
  - Schedule for later
  - Recurring campaigns

**Backend Implementation**:
```typescript
// New entities:
- Campaign
- CampaignTemplate
- CampaignSend
- CampaignRecipient

// New endpoints:
POST /api/campaigns                 // Create campaign
GET /api/campaigns                  // List campaigns
GET /api/campaigns/:id              // Get campaign
PATCH /api/campaigns/:id            // Update campaign
DELETE /api/campaigns/:id           // Delete campaign
POST /api/campaigns/:id/send        // Send campaign
POST /api/campaigns/:id/schedule    // Schedule campaign
GET /api/campaigns/:id/recipients   // Preview recipients
```

---

### 9. Email Sending Infrastructure 📋
**Goal**: Integrate with email service providers

**Features**:
- [ ] ESP Integration:
  - SendGrid
  - Amazon SES
  - Mailgun
  - SMTP fallback
- [ ] Sending queue:
  - Batch sending
  - Rate limiting
  - Retry logic
- [ ] Bounce handling:
  - Hard bounces (mark as invalid)
  - Soft bounces (retry)
  - Bounce tracking
- [ ] Unsubscribe management:
  - One-click unsubscribe
  - Unsubscribe page
  - Resubscribe option
- [ ] Tracking:
  - Open tracking (pixel)
  - Click tracking (link wrapping)
  - Conversion tracking

---

### 10. Campaign Analytics 📋
**Goal**: Track campaign performance

**Features**:
- [ ] Real-time metrics:
  - Sent count
  - Delivered count
  - Open rate
  - Click-through rate
  - Bounce rate
  - Unsubscribe rate
- [ ] Engagement timeline
- [ ] Link click heatmap
- [ ] Device/client breakdown
- [ ] Geographic distribution
- [ ] Revenue attribution (if e-commerce)
- [ ] A/B testing support

---

## Sprint 5: Advanced Features

### 11. Customer Lifetime Value 📋
- [ ] LTV calculation per customer
- [ ] LTV by acquisition source
- [ ] LTV by domain
- [ ] Predictive LTV modeling
- [ ] Cohort analysis

### 12. Engagement Scoring 📋
- [ ] Email engagement score
- [ ] Purchase frequency score
- [ ] Combined score
- [ ] Automatic segmentation

### 13. Bulk Operations 📋
- [ ] Multi-select emails
- [ ] Bulk status updates
- [ ] Bulk export
- [ ] Bulk delete
- [ ] Bulk assign to segment

### 14. Audit Log 📋
- [ ] Track all data changes
- [ ] User actions log
- [ ] GDPR compliance
- [ ] Export audit logs

### 15. Domain Management UI 📋
- [ ] CRUD for domains
- [ ] Test WooCommerce connection
- [ ] Manual import triggers
- [ ] Domain settings

### 16. Analytics Dashboard 📋
- [ ] System overview
- [ ] Per-domain analytics
- [ ] Conversion funnels
- [ ] Revenue tracking
- [ ] Custom reports

---

## Sprint 6: Performance & Scalability

### 17. Database Optimization 📋
- [ ] Index optimization
- [ ] Query performance tuning
- [ ] Partition large tables
- [ ] Archive old data

### 18. Caching Strategy 📋
- [ ] Redis caching for frequent queries
- [ ] Cache invalidation strategy
- [ ] CDN for static assets

### 19. API Rate Limiting 📋
- [ ] Implement rate limiting
- [ ] Fair usage policies
- [ ] API key system

---

## Testing & Quality Assurance

### Unit Tests 📋
- [ ] Backend services (80% coverage)
- [ ] Frontend components (70% coverage)
- [ ] Integration tests
- [ ] E2E tests

### Performance Testing 📋
- [ ] Load testing (10k concurrent users)
- [ ] Database query optimization
- [ ] Frontend bundle optimization

---

## Security

### Authentication & Authorization 📋
- [ ] JWT authentication
- [ ] Role-based access control
- [ ] API key management
- [ ] Session management

### Data Protection 📋
- [ ] Encrypt sensitive data
- [ ] GDPR compliance features
- [ ] Data export/deletion
- [ ] Privacy policy integration

---

## Deployment

### Production Readiness 📋
- [ ] Environment configuration
- [ ] Database migrations
- [ ] Logging and monitoring
- [ ] Error tracking (Sentry)
- [ ] Performance monitoring
- [ ] Backup strategy

---

**Priority Order**:
1. Marketing campaign foundation with sending disabled
2. Consent ledger, checkout integration and policy versioning
3. SES sandbox and event ingestion
4. Controlled dedicated-IP warm-up
5. Ongoing typo/external-review hygiene
6. Secure login backlog

---

**Last Updated**: 2026-07-12
