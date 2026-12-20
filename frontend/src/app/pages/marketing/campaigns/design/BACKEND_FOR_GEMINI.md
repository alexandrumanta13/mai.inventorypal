# Backend work for the campaign flow

For: Gemini, working on `src/`.
Date: 2026-12-18, updated 2026-12-20
Context: [CAMPAIGN_FLOW.md](./CAMPAIGN_FLOW.md) and [mockup.html](./mockup.html).

The Campaigns page now uses the existing endpoints for the list, audience count, freeze, recipients and dry-run, plus `POST /api/marketing/templates/:id/compile` for the email preview and content checks. No backend file was changed. The endpoint names below are proposals; tell the frontend side if you choose others.

## Update, 2026-12-20: please do these first

1. **A rehearsal schedule can turn into a real send.** `scheduleCampaign()` with `rehearsal: true` and a future date saves the status `scheduled` and does not store that it was a rehearsal. `handleScheduledDeliveryTick()` picks every due `scheduled` campaign and calls `processNextBatch(..., { rehearsal: false })`. While `MARKETING_SES_SEND_ENABLED` is off nothing happens, but the first minute after it is turned on, those campaigns go out. Store the rehearsal flag and skip such campaigns in the tick, or refuse a future date for a rehearsal. Before turning sending on, check for campaigns left in `scheduled`. The page no longer offers this button and shows a warning with a stop button on campaigns already in that state.
2. **Creating a campaign with an audience.** `CreateMarketingCampaignDto` has no `audienceFilter`, and the global pipe rejects unknown fields, so "Campanie nouă" returned 400 each time. The page now creates first and saves the audience with `PATCH`. If `POST` accepts `audienceFilter`, the second request can go.
3. **Results in the campaign list.** The list has sent, delivered, opens, clicks and unsubscribes, but not orders or revenue. Add `lastClickOrders` and `lastClickRevenueRon` to each row, so the page can compare campaigns by lei per 1,000 emails without one request per campaign.
4. **Usage of a segment counts drafts too.** `getTraceability()` includes every campaign with an audience. Return sent campaigns and drafts as two numbers.
5. **Deleting a segment used by a draft.** The draft then fails with "Marketing segments not found". Refuse with 409 and the names of the drafts. The page only warns.
6. **Segment counts are not refreshed on their own.** Return `countedAt` with `cachedCount`, so the page can say how old the number is.

Field names the page reads from `GET /api/marketing/warmup`: `sentTodayCount`, `circuitTrippedAt`, `circuitTrippedReason`. The page used to read other names, so it never showed the quota used or a tripped protection. Do not rename them.

Already done since the first version of this note: recency order of limited lists, saved draft audience, reasons stored at freeze, segments, the pause between emails, opens by hour, results with attribution.

## Keep working as it is

- `GET /api/marketing/campaigns` and `GET /api/marketing/campaigns/:id` must keep `template` (`name`, `currentVersion`) and `templateVersion` (`version`, `subject`, `preheader`, `mjmlSource`). The page reads all of them from the list response.
- `audience/preview` must keep `total`, `eligible`, `snapshotSize`, `byEligibility`, `byPermission` and `filter.limit`. The chart needs the four eligibility counts to add up to `total`.
- The rules in `docs/MARKETING_IMPLEMENTATION_PLAN.md` stay: only `safe_to_send` enters a snapshot, suppression is checked again before delivery, and there is no public send or schedule endpoint until the SES checks pass.

## 1. Small changes to what exists

1. **Which people enter a limited list.** `snapshot()` uses `ORDER BY e.id LIMIT ?`, so a list of 1,000 always takes the lowest ids. Choose an order that makes sense for marketing, such as recent orders or recent engagement, and return its name so the page can show it. Needs a product decision from Alex.
2. **Save the audience of a draft.** Filters are stored only when the list is frozen, so a page reload loses them. Proposal: `PATCH /api/marketing/campaigns/:id` with `audienceFilter`, `name` and a `revision` check, refused once a snapshot exists.
3. **Keep the reasons at freeze time.** Only `snapshotExcludedCount` is stored, so a frozen campaign cannot show why people were left out. Store `byEligibility`, the count without permission and the count over the limit.
4. **Cost of the audience count.** The page now calls `audience/preview` when a draft opens and after each filter change. Run `EXPLAIN` and time it on production-sized data, then decide on an index or a short cache.
5. **Lighter campaign list.** The list loads whole templates and versions, including `compiledHtml` and `builderProject`. Leave those two out of the list response.

## 2. Saved segments

- Stored segment: name, conditions joined by all or any, locked or updated automatically, and a source (rules or uploaded file).
- Campaign audience: `includeSegmentIds`, `excludeSegmentIds`. Each person counts once. Exclusion wins.
- Preview adds, per segment, `total` and `unique`: the people no other included segment brings.
- Flag a segment whose name or source suggests opted-out people (for example "unsubscribe", "dezabonat", "bounce"). The page will stop the campaign until a person removes it or confirms it. Store who confirmed and when.
- Useful first conditions: bought in the last N days, number of orders, average order value, opened or clicked in the last N days, source, customer tag.

## 3. Pause between emails

- Filter `skipEmailedWithinDays` (1, 3 or 7), based on the last real marketing delivery to the address. Simulated attempts do not count.
- Preview returns the number left out for this reason. Check again just before delivery.

## 4. Schedule and options (only after real sending is approved)

- Send time with time zone, cancel, pause, and batches (size and interval).
- Eligibility checked again at send time. The page promises this to the user.
- Subject test: two subjects, share per version, winner by clicks after a set time.
- One resend to people who did not open, with the same suppression checks.
- Link tags for analytics.
- Opens by hour, so the page can suggest an hour.

## 5. Results

- Per campaign: sent, delivered, unique opens, unique clicks, unsubscribes, complaints, bounces, orders and revenue.
- Return counts, not only rates. The page divides opens and clicks by emails sent, and shows revenue per 1,000 emails sent.
- Orders need a written attribution rule. theMarketer uses the last click within 5 days by default. Needs a product decision from Alex.

## 6. Automations

Start with abandoned cart, then thank you, browse abandonment and second order. Per automation: objective, status, people in progress, completed, orders and revenue. For carts also: abandoned, recovered and recovery rate. The same consent, suppression and pause rules apply.

## 7. Templates and Studio (added 20 December 2026)

The Studio and the template library were rebuilt in the frontend. Needed in `src/`:

1. **Copy the new email compiler.** `frontend/.../template-editor/studio-compiler.model.ts` is now ahead of `marketing-studio-compiler.ts`: larger text, automatic contrast, optional fields `theme.headingFont`, `hero.surface`, `hero.imagePosition`, `text.surface`, and a picture beside text (`text.imageUrl`, `text.imageAlt`, `text.imageSide`: `left` or `right`). Until then a server compile drops that picture but keeps its text. The server compiles on clone, so a copied template keeps the old look until the Studio saves it. The Studio saves again before publishing or sending a test.
2. **Clone must keep `theme.headingFont`.** `retargetStudioDocToStore` replaces the whole theme.
3. **Create** now receives `builderProject`, `mjmlSource`, `subject` and `preheader` from the library. No server change needed; keep accepting them.
4. **Missing first name.** Delivery writes "Client" (`marketing-delivery.service.ts`), so "{{first_name}}, ..." becomes "Client, ...". Use an empty value and clean up the leftover comma and space, or add a fallback per template.
5. **Refuse to publish unfinished text.** Any `[completează: ...]` left in subject, preheader or content should be a blocking issue, as it is in the page.
6. **`builderProject: null` on PATCH** means code only. It must stay accepted.
7. **Missing:** delete or archive a template; check that a voucher exists in the shop; products by rule (best sellers, reduced now).

## Suggested order

Part 1, then segments and the pause, then results storage, then scheduling once sending is approved, then automations.
