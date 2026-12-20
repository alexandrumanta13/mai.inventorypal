# Campaign flow: research notes and proposal

Date: 2026-12-18
Status on 2026-12-20: list, segments, the four steps and results are built in the Campaigns page. Scheduling a real send is not offered yet. See "State of the page" below.
Backend work: [BACKEND_FOR_GEMINI.md](./BACKEND_FOR_GEMINI.md).
Mock-up: [mockup.html](./mockup.html). Open it in a browser. All its contacts and results are invented, and it sends and saves nothing.

## Proposed flow

Four steps: **Audience, Content, Check, Schedule**. A summary stays on the right on wide screens and shows how many people will receive the campaign, how many are held back and why, the subject as it looks in the inbox, the send time and the number of problems to fix.

| Step | What it does |
| --- | --- |
| Audience | Include or exclude saved segments. Shows how many people each segment adds that no other one does. Draws the path from selected to recipients, with every reason for exclusion. Can leave out recently emailed contacts. |
| Content | Subject and preview text with live length warnings, a published template, desktop and phone preview. |
| Check | Problems that stop the campaign, things worth a look, and passed checks. Each problem has a button that fixes it. |
| Schedule | Day with the other campaigns visible, hour with opens by hour. A/B subject test, resend, batches and link tracking are optional. |

The campaign list compares campaigns by revenue per 1,000 emails sent. Opened and clicked are both shares of emails sent.

## What already has data and what needs backend work

| Part | State |
| --- | --- |
| Eligibility counts, frozen recipient list, dry-run | Exists |
| Template choice and preview | Exists, in the template screens |
| Saved segments, unique and shared counts | Needs backend |
| Pause between emails to the same person | Needs backend |
| Check step | Partly: eligibility exists, name, subject and timing checks do not |
| Scheduling, batches, A/B test, resend | Needs backend, and real sending is disabled |
| Orders and revenue per campaign | Needs backend |

Limits to respect, from `docs/MARKETING_IMPLEMENTATION_PLAN.md`: only `safe_to_send` enters a snapshot, snapshots are capped at 10,000 recipients, and there is no public send or schedule endpoint until the SES checks pass.

## What theMarketer does, as seen in the product

Worth taking:

- A summary that stays visible through all campaign steps.
- Campaign list with opens, clicks, orders and revenue, plus a calendar view.
- Segments by conditions, by chosen contacts, or by splitting another segment. A segment can be locked.
- A fatigue indicator on each segment, and a switch that skips recently messaged contacts (off by default).
- Automations with a stated objective (recover carts, assist conversions, retention) and results per journey: in progress, completed, orders, revenue.
- Cart recovery shown as abandoned, recovered and recovery rate.
- Customer groups by number of orders and average order value, each with advice on what to send.
- Account reputation on the dashboard: soft bounce, hard bounce, spam and unsubscribe rates, each with a rating.
- Newsletter and automation results side by side in one table.

Do better:

- Nine steps, three of them optional.
- Writing advice that stays the same when the subject breaks it.
- Segments added together with no view of overlap, and no warning about a suspicious segment name.
- "Unique click rate" is a share of opens, not of emails sent, and the label does not say so.
- Advice next to customer groups is generic text; on the parts seen it had no button that starts the campaign.

Not seen: the Done step, A/B and resend settings once enabled, the segment condition list, the journey editor, the template gallery, signup form editing, and anything behind the PRO plan (Launcher, Feedback). The account was only read; nothing was changed in it.

## Suggested order

1. Audience view, summary and the checks that existing data supports.
2. Saved segments and the pause between emails.
3. Scheduling, once real sending is approved.
4. Results with revenue per 1,000 emails.
5. Automations, starting with abandoned cart.

## State of the page, 2026-12-20

The page was rebuilt on top of the segments, batches, quota and results added to the API since part 1.

- **Home:** what can still be sent today per store, then the campaigns with opens, clicks and unsubscribes. Segments are a table; numbered batches sit inside the segment they came from, and the next unused batch has its own button.
- **Segment builder:** rules read as a sentence, joined by and/or, with a live count. Also takes a pasted or uploaded list. Segments can be edited, renamed, split and deleted.
- **Destinatari:** who receives, who does not, how many at most. Other filters are folded. Every change is counted and saved by itself.
- **Email, Verificare, Probă și rezultate:** template and preview, what stops the campaign, then the rehearsal or the results.

Decisions worth keeping:

- "Only some segments" with none picked never counts as everybody.
- A confirmation for a segment with a suspicious name is dropped when the choice of segments changes.
- The page does not save a future schedule as a rehearsal. See the first item in [BACKEND_FOR_GEMINI.md](./BACKEND_FOR_GEMINI.md).
- Opens and clicks are shares of delivered emails. Revenue counts orders after a click; orders after an open only are shown apart.

## theMarketer, second look, 2026-12-20

Read only. Nothing was saved or sent.

**Composing.** Type (email, push, SMS), then kind of email, then nine steps: Sender, Audience, Subject, Content, Schedule, A/B Testing, Resend, Tracking, Done. The summary stays on the right. Audience is either all subscribers or chosen segments shown as chips, with two switches below: exclude segments, skip recently messaged contacts.

**Segmenting.** By conditions, by contacts, or by splitting. Conditions are joined by all or any; each is category, operator, value, from about 45 conditions: campaign activity, on-site activity, subscriber data, e-commerce, retail, feedback, loyalty, RFM, funnels. A segment can be locked. The builder shows no count before saving; counts refresh every 24 hours.

**Showing.** Segments table with contacts per channel and fatigue as five dots. Campaign list with open rate, click rate, transactions and revenue, as a list or a calendar. Report with audience, click map, top links, unsubscribes and complaints.

**Conditions they have and we do not:** viewed or bought a product, category or brand; cart and wishlist activity; favourite category; activity on one named campaign. These need shop and site events in MailPal.
