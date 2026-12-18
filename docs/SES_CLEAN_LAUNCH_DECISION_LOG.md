# Amazon SES Clean Launch - Decision Log

Checkpoint: 2026-07-11

Last updated: 2026-07-12

Status: discussion only. No AWS account, DNS record, SES identity or real sender is created by this
checkpoint. Marketing delivery remains disabled in MailPal.

## Objective

Build a commercial email system that is transparent, auditable and operated conservatively. The
SES account must grow over several months from controlled customer cohorts. The objective is to
process the complete customer database, not to send automatically to every stored address.

## Confirmed Context

- Previous SES sending capability was suspended. AWS did not provide a specific reason, but asked
  for the origin of the addresses and the answer could not be documented concretely.
- The new AWS account is intended to belong to the company, which was not used for the previous AWS
  accounts. The account will use the real company identity; no attempt will be made to hide or evade
  the previous history.
- AWS publicly states that it collects account, payment, IP, device/browser and usage information
  and may use it for fraud and abuse prevention. AWS does not publicly state that reuse of a device
  alone automatically suspends a new SES account.
- The customer database consists of historical customers from the shops, acquired before MailPal
  could manage validation, provenance, suppression and delivery events continuously.
- The email store contains more than one million addresses, while only approximately 90,000 still
  have a current customer record. Historical customer records may have been deleted, archived or
  lost during shop migrations. Presence in the email store alone is therefore not customer proof.
- Orders from all shops are invoiced by the same company. This supports a common commercial
  relationship, but every customer must retain the exact shop/domain source in MailPal.
- `fabricadeasternuturi.ro` is registered at the registrar to an individual; the other domains are
  registered using the company details. The seller, invoice issuer and privacy controller remain
  more important than registrar ownership, but the right of the company to use the primary domain
  should be documented or transferred.
- The current checkout does not provide the marketing choice discussed in this plan. Site policies
  and checkout wording require revision before SES production sending.
- The legacy marketing platform is explicitly out of scope and is not a source of truth for
  subscription, engagement, suppression or delivery decisions.

## Authoritative Data Sources

MailPal will rely only on data that it owns or can audit:

- SuppliKit, WooCommerce and Shopify orders for customer and shop provenance;
- MailPal validation, typo recovery, send eligibility and suppression history;
- Gmail scans for direct replies, unsubscribe requests, abuse signals and mail-daemon evidence;
- Elastic Email transactional delivery evidence;
- ZeroBounce for external mailbox validation;
- future Amazon SES delivery, bounce, complaint, delay and unsubscribe events;
- the future MailPal consent and customer-marketing-basis ledger.

ZeroBounce answers a technical deliverability question. It does not prove consent, customer
provenance or the absence of an older unsubscribe decision.

## Provenance Recovery And Provider-Neutral Eligibility

MailPal must distinguish evidence of a commercial relationship from permission to send marketing.
An address can pass ZeroBounce and still have neither documented customer provenance nor marketing
eligibility.

Customer provenance can be reconstructed from records owned by the operating company, including:

- orders from SuppliKit, WooCommerce or Shopify;
- invoices issued by the operating company;
- payment, courier and fulfilment records linked to an order;
- transactional order, invoice or dispatch messages in Gmail;
- auditable transactional delivery logs;
- historical database, CSV or JSON backups.

This recovery is not limited to buyers that requested an invoice in a company name. An invoice or
order issued by the operating company to an individual can also prove the commercial relationship.
The evidence must identify the shop of origin, evidence type, evidence reference and evidence date.

The recovered population must be classified as:

1. `current_verified_customer` - current shop customer with auditable order evidence;
2. `recovered_proven_customer` - historical customer reconstructed from an auditable commercial
   record;
3. `probable_customer_review` - suggestive evidence exists but is not sufficient for automatic
   classification;
4. `unverified_legacy_email` - no customer evidence is currently available.

The first two classifications establish customer provenance only. Campaign eligibility still
requires a separate marketing-basis decision, current technical validation and a clean suppression
state. `probable_customer_review` and `unverified_legacy_email` are quarantined from all marketing
sends. This quarantine is a marketing-permission marker only: ingestion, customer linkage,
validation, search, audit and transactional processing continue normally, and the address is not
deleted or automatically assigned a technical `Do Not Send` reason.

Changing the delivery provider does not bypass this rule. SendGrid is a technical fallback for the
same eligible campaign snapshot, not a channel for addresses that cannot be justified to Amazon
SES. SendGrid requires affirmative consent for non-transactional email and states that unsolicited
bulk sending or lack of consent can jeopardize the account. Therefore, no unverified legacy cohort
may be routed through SES, SendGrid or another provider.

If a provider asks for list origin, MailPal must report exact auditable cohort counts rather than
claim that the complete email store is a customer list. The intended answer is: current verified
customers, recovered customers with evidence, and a quarantined population that is never sent.

## Legacy Address Re-entry Strategy

An address does not need an order to become campaign-eligible. It must, however, enter through one
of two auditable paths:

1. **Customer path** - MailPal links it to an owned order, invoice or equivalent commercial record,
   then applies the separately approved existing-customer marketing rule.
2. **Consent path** - the person provides fresh, affirmative marketing consent through a shop form,
   checkout, account area or another controlled first-party interaction. MailPal stores the exact
   consent evidence.

Existing addresses with neither customer evidence nor consent remain `unverified_legacy_email`.
They are not deleted, but they cannot be used for an outbound re-permission campaign. They can be
promoted automatically if a later order, evidence match or fresh opt-in supplies one of the two
required paths.

Confirmed decision on 2026-07-12: MailPal continues ingesting, validating, linking and retaining
these addresses. The system marks marketing permission independently. `unknown`, `not_consented`
and `legacy_unverified` do not automatically become technical `Do Not Send`; only the campaign
permission gate excludes them from automatic marketing selection. Explicit objection,
unsubscribe, complaint and hard bounce remain suppressing events.

Confirmed reconciliation rule: when any stored legacy address later appears in a real order,
MailPal reuses the existing email record, links it to the real customer and appends the order and
shop provenance while preserving all prior history. This order changes customer provenance only;
it does not manufacture marketing consent. Previous campaign inclusion is not evidence, and an
unchecked checkbox on a later order does not revoke an earlier affirmative consent.

MailPal also keeps this transition in an immutable recovered-customer history. Analytics can report
how many legacy addresses became real customers, when and through which shop. Every such event is
initially `unattributed`; it becomes campaign-attributed only when a campaign recipient, tracked
click, signed campaign identifier or controlled UTM journey provides direct evidence. A later order
by itself is not proof that marketing won the customer back.

For the consent path, MailPal must retain at least:

- normalized email and shop/brand context;
- timestamp and collection surface;
- exact checkbox/form wording and immutable policy version;
- affirmative state, never a preselected checkbox;
- IP/user-agent or equivalent request evidence where appropriate;
- double-opt-in confirmation event if enabled;
- withdrawal, unsubscribe and suppression history.

Re-entry is a state transition, not a copy into another list:

```text
unverified_legacy_email
    -> evidence recovered -> recovered_proven_customer -> marketing-basis decision
    OR
    -> fresh opt-in -> consented_contact
    -> technical validation and suppression check
    -> eligible campaign cohort
```

## Pre-Send Policy Gate

No production marketing send may begin before the public notices and collection surfaces match the
actual MailPal processing model. At minimum:

- identify the legal controller and the brands/shops covered by the notice;
- describe marketing purposes, legal bases, processors/providers, transfers, retention and rights;
- add an optional, unselected marketing checkbox separate from mandatory terms/privacy acceptance;
- state what messages will be received and on whose behalf;
- provide a simple unsubscribe path in every marketing message;
- version the notice and checkbox wording and persist the accepted version with each consent event;
- test that consent, unsubscribe, bounce and complaint events change campaign eligibility before
  any provider send.

Publishing a new privacy policy does not retroactively create consent for legacy addresses.

## AWS Review Evidence

Amazon SES does not publish a standard requirement to upload the complete recipient list, invoices
or one consent document per address. The standard production-access request asks for the mail type,
website URL and acknowledgement that recipients explicitly requested the mail and that bounce and
complaint notifications are processed.

During an unsolicited-mail review, AWS explicitly asks the sender to explain:

- whether every message was specifically requested by the recipient;
- whether addresses were obtained through a method other than a customer interacting directly with
  the business or website and requesting the mail;
- how the mailing list was acquired;
- how subscribe and unsubscribe work;
- the opt-in and opt-out links;
- after an incident, the corrective actions and how recurrence is prevented.

AWS does not publish a fixed volume, bounce rate or campaign age below which this review cannot
happen. A review may be triggered by direct recipient complaints, unusual sending-pattern changes
or message characteristics associated with unsolicited or low-quality mail.

MailPal should maintain the following internal evidence pack. This is an engineering recommendation
for answering a review consistently, not a published AWS checklist:

- live URLs and screenshots for every first-party signup surface;
- the exact unchecked checkbox wording and linked policy version;
- an anonymized sample of the append-only consent event containing source, shop and timestamp;
- double-opt-in request and confirmation evidence where applicable;
- working opt-out, preference-center and one-click-unsubscribe URLs;
- proof that unsubscribe, complaint and hard bounce become effective suppression decisions;
- cohort counts grouped by acquisition source and current eligibility state;
- provider event and campaign-audience audit samples;
- a concise incident response and prevention procedure.

The review response must distinguish current verified customers, recovered proven customers,
consented contacts and quarantined legacy addresses. It must not represent the complete email store
as an audited customer or subscriber list.

## Provider Policy Flexibility

Provider flexibility must be evaluated only for auditable first-party cohorts. It must not be used
to route `unverified_legacy_email` around another provider's review.

Current official-policy comparison:

- **Brevo** is the most explicit of the reviewed campaign platforms about accepting B2C contacts
  with an existing business relationship, in addition to opt-in contacts. Brevo still requires a
  legitimate database, may inspect imports, requires compliance with local law and recommends not
  importing contacts without proof of collection.
- **Amazon SES** offers the strongest infrastructure control and remains the intended primary
  provider, but production access and manual reviews explicitly ask how recipients requested the
  mail and how the list was acquired.
- **SendGrid** requires affirmative consent for non-transactional email and requires retained proof
  of that consent.
- **Mailgun** requires clear, explicit and provable consent for non-transactional mail and states
  that the sender must be able to provide collection and permission evidence for every address.
- **Elastic Email** requires explicit consent and states that commercial bulk contacts must be
  obtained using double opt-in measures.
- **Postmark** supports broadcast streams, but this changes traffic isolation rather than recipient
  eligibility.

Working conclusion: Brevo may be evaluated as the most policy-compatible platform for a documented
existing-customer cohort. It is not approved for unverified legacy addresses, and local Romanian
marketing rules remain controlling regardless of provider.

## Customer Onboarding Model

Historical customers are not discarded. They are introduced gradually after processing:

```text
historical customer
    -> order and shop linkage
    -> deduplication
    -> internal quality and typo checks
    -> MailPal suppression check
    -> ZeroBounce when required
    -> validated customer candidate
    -> controlled campaign batch
    -> SES events and continuous state management
```

The desired result is:

> Process 100% of the customer database and send only to the portion that is eligible at that time.

Each accepted address remains managed continuously. Before every campaign, current suppression and
eligibility must be checked again.

## Batch And Audit Requirements

Every historical-customer batch must preserve:

- immutable batch ID and selection criteria;
- customer, order and source-domain references;
- original and corrected address;
- internal and ZeroBounce results;
- decision and decision reason;
- campaign and recipient snapshot IDs;
- recovered-customer event and attribution evidence, when applicable;
- SES provider message ID and delivery attempt;
- delivery, hard/soft bounce, delay, complaint and unsubscribe events;
- email state before and after every event;
- timestamps and operator actions.

Hard bounce, complaint and unsubscribe are terminal do-not-send signals. Soft bounces require review
and repeated soft bounces may become terminal. A delivery event records evidence but never weakens a
pre-existing suppression.

## Multi-Site Campaigns

Because all orders are invoiced by the same company, a common customer campaign is technically
possible after the legal notices and customer-marketing basis are aligned. MailPal must still keep
the shop of origin and allow brand/domain segmentation. A customer should not be made to believe
that an unrelated company obtained the address.

The exact historical-customer legal basis remains open for specialist review. Romanian Law
506/2004 Article 12(2) contains a customer exception for similar products only when the required
clear, simple and free opposition mechanism is offered both when the address is collected and in
each message.

## Domain Reuse

Confirmed domain history:

- `fabricadeasternuturi.ro` - previously used with AWS;
- `depozituldeasternuturi.ro` - previously used with AWS;
- `fabricapucioasa.ro` - previously used with AWS;
- `asternuturi-pucioasa.ro` - not previously used with AWS;
- `fabrica-pucioasa.ro` - not previously used with AWS.

AWS allows the same domain to be verified in different AWS accounts and Regions by publishing the
new identity's DNS/DKIM records. Verification only proves DNS control; it does not erase mailbox
provider domain reputation.

Working proposal, not a final decision:

```text
From: newsletter@news.fabricadeasternuturi.ro
Custom MAIL FROM: bounce.news.fabricadeasternuturi.ro
```

The primary brand is proposed because recipient recognition can reduce complaints. It would use a
new marketing subdomain, new SES DKIM keys, isolated SPF, DMARC reporting and a dedicated
configuration set. `depozituldeasternuturi.ro` would be considered only after the first identity is
stable. Domains must not be rotated to bypass reputation problems.

## DNS Audit Snapshot

Observed on 2026-07-11:

- `fabricadeasternuturi.ro` has an SPF record containing several providers and DMARC
  `p=none; pct=0` without aggregate reporting;
- `depozituldeasternuturi.ro` has DMARC `p=none`;
- `fabricapucioasa.ro` has no DMARC record;
- `asternuturi-pucioasa.ro` publishes two SPF records and must be corrected before sending;
- `fabrica-pucioasa.ro` has DMARC `p=quarantine` with aggregate reporting.

No DNS change was made during this discussion.

## Site Policy Audit Snapshot

The existing public documents need consolidation and legal review:

- the privacy policy combines order fulfilment, invoicing and marketing under broad language;
- terms describe an optional newsletter agreement at account creation but do not document the
  current checkout behavior;
- the GDPR policy is dated 2021 and contains unfinished placeholder text;
- the legal controller, purposes, legal bases, retention, processors, international transfers,
  profiling and objection mechanism must be stated consistently;
- the checkout marketing choice must be separate, clear and not preselected;
- the exact notice and its version must be stored with future customer evidence.

This document records engineering and compliance requirements; final legal wording requires review
by a Romanian privacy specialist.

## Launch Direction

- Amazon SES remains the intended primary provider.
- The account and domain reputation will be grown gradually over several months.
- Initial traffic starts with recent, high-quality customer cohorts and an internal seed list.
- Historical customers are added in controlled batches only after the preceding batch is evaluated.
- Daily campaign availability does not imply daily delivery to the same recipient; frequency caps
  are required.
- Real sending remains blocked until identity, DNS, event ingestion, suppression, alarms, policies
  and the customer eligibility model are verified end to end.

## Decisions Still Open

The following items are deliberately not decided yet:

1. exact AWS account creation timing and production-access request text;
2. exact sending Region;
3. shared versus Standard Dedicated IP and the transition point;
4. final marketing subdomain and sender identity;
5. exact historical-customer legal-basis rules;
6. consent/objection fields and checkout wording;
7. batch sizes, mixing ratios and warm-up schedule;
8. per-recipient frequency caps;
9. automatic pause and resume thresholds;
10. the exact MailPal UI for batch approval, reputation and audit.

## Reference Sources

- [AWS SES production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
- [AWS SES sending review process](https://docs.aws.amazon.com/ses/latest/dg/faqs-enforcement.html)
- [AWS SES domain verification](https://docs.aws.amazon.com/ses/latest/dg/troubleshoot-verification.html)
- [AWS Privacy Notice](https://aws.amazon.com/privacy/)
- [AWS Acceptable Use Policy](https://aws.amazon.com/aup/)
- [AWS SES reputation thresholds](https://docs.aws.amazon.com/ses/latest/dg/reputationdashboardmessages.html)
- [AWS SES account suppression](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html)
- [SendGrid opt-in and opt-out requirements](https://support.sendgrid.com/hc/en-us/articles/4404315959835-Email-Opt-in-and-Opt-out-Requirements)
- [SendGrid deliverability guidance](https://www.twilio.com/docs/sendgrid/ui/sending-email/deliverability)
- [Mailgun acceptable use policy](https://www.mailgun.com/legal/aup/)
- [Brevo legitimate contact database guidance](https://help.brevo.com/hc/en-us/articles/213405965-Build-a-legitimate-contacts-database-for-optimal-deliverability-and-compliance)
- [Brevo spam-trap guidance](https://help.brevo.com/hc/en-us/articles/8042033563410-What-are-spam-traps-and-how-to-avoid-them)
- [Elastic Email acceptable use policy](https://elasticemail.com/resources/usage-policies/acceptable-use-policy)
- [Postmark broadcast message streams](https://postmarkapp.com/support/article/can-i-send-bulk-emails)
- [Gmail sender guidelines](https://support.google.com/mail/answer/81126)
- [Gmail Postmaster Tools dashboards](https://support.google.com/mail/answer/14668346)
- [Yahoo Complaint Feedback Loop](https://senders.yahooinc.com/complaint-feedback-loop/)
- [Romanian Law 506/2004, Article 12](https://legislatie.just.ro/Public/DetaliiDocumentAfis/257056)
- [Current privacy policy](https://fabricadeasternuturi.ro/politica-de-confidentialitate/)
- [Current terms and conditions](https://fabricadeasternuturi.ro/termeni-si-conditii/)
- [Current GDPR policy](https://fabricadeasternuturi.ro/politica-gdpr/)
