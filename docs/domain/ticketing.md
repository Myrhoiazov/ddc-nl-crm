# Ticketing Domain

## Purpose

Sell concert tickets with assigned seats: venues and versioned seat maps, events and sessions,
per-session seat inventory, temporary seat holds, orders awaiting payment, Mollie checkout with
background expiry and reconciliation, and one opaque ticket per paid seat with a delivery outbox.
The buyer can list tickets and download a PDF with QR codes using the order token. A separate
SMTP-backed worker delivers the PDF from the outbox with retries, strictly behind a flag; recovery,
staff resend and check-in are still planned — see `docs/ticketing/IMPLEMENTATION_PLAN.md`.

## Scope

- `TicketVenue`, `TicketSeatMap`, `TicketSeatCategory`, `TicketSeat` — a venue and its versioned
  seating plan.
- `TicketEvent`, `TicketSession`, `TicketSessionPrice` — what is sold, when, and at what price.
- `TicketSessionSeat` — the inventory: one row per seat per session.
- `TicketHold` — a buyer's temporary claim on a set of seats.
- `TicketOrder`, `TicketOrderItem` — a buyer's order and its seats.
- `TicketPayment`, `TicketPaymentEvent` — the Mollie payment of an order and the log of webhook,
  return and reconciliation signals about it.
- `Ticket`, `TicketDelivery`, `TicketAuditLog` — the issued ticket, its delivery outbox row and the
  staff action log.

## Out of Scope

- School clients and Mollie payers (`Client`, `Customer`) — a ticket buyer is a guest and is never
  written to those tables.
- Subscriptions, mandates, invoices — Ticketing shares only the Mollie client with Payments.

## Entities

### TicketSeatMap

- **Purpose**: one version of a venue's seating plan.
- **Identity**: `id`; unique on `(venueId, version)`.
- **States**: `DRAFT` → `PUBLISHED` → `ARCHIVED`.
- **Invariants**: a `PUBLISHED` version is immutable. A change means a new `DRAFT` version, so a
  session already on sale never sees its seating plan change underneath it.

### TicketSession

- **Purpose**: one performance of an event, bound to one published seat-map version.
- **States**: `DRAFT`, `ON_SALE`, `PAUSED`, `CLOSED`, `CANCELLED`.
- **Invariants**: seats can be held only while the status is `ON_SALE` and the current time is
  inside the sales window (`hold.policy.ts` → `isSalesOpen`).

### TicketSessionSeat

- **Purpose**: the allocation state of one seat in one session.
- **Identity**: composite primary key `(sessionId, seatId)`.
- **States**: `AVAILABLE` ⇄ `HELD` → `SOLD`; `AVAILABLE` ⇄ `BLOCKED`.
- **Invariants**: the primary key is what guarantees one active allocation per seat per session.
  The database also rejects inconsistent rows through `CHECK` constraints (a `HELD` seat must
  reference a hold, an `AVAILABLE` seat must reference nothing). There is deliberately no expiry
  time on the seat row — a seat stays taken until a transaction explicitly frees it.

### TicketHold

- **Purpose**: a temporary claim on one or more seats.
- **Identity**: `id`; `tokenHash` unique. Only the SHA-256 of the buyer's opaque token is stored.
- **States**: `ACTIVE` → `CONVERTED` (became an order) / `RELEASED` (buyer gave up) / `EXPIRED`.
- **Invariants**: a hold takes every requested seat or none of them, in one transaction
  (`hold.repository.ts` → `holdSeatsInTransaction`). Only `ACTIVE` holds expire.

### TicketOrder

- **Purpose**: what a buyer is paying for — the seats of one hold, with the buyer's contact data.
- **Identity**: `id`; `number` (random, `T-XXXXXXXX`, so it reveals nothing about sales volume);
  `accessTokenHash` — only the SHA-256 of the buyer's access token is stored. The token is derived
  from the hold token, so the order number alone opens nothing.
- **States**: `PENDING_PAYMENT` → `PAID` / `EXPIRED` / `CANCELLED`; `EXPIRED` → `PAID` (late
  payment reclaimed every seat) or `NEEDS_REVIEW` (any seat already taken); `CANCELLED` → `NEEDS_REVIEW`
  on a late payment. `REFUNDED` / `PARTIALLY_REFUNDED` are planned.
- **Invariants**:
  - One order per hold (`holdId` unique). Checkout is the conditional transition
    `ACTIVE → CONVERTED` of the hold, so a repeated or parallel checkout returns the same order,
    payment row and access token (`order.repository.ts` → `convertHoldToOrder`).
  - Seats, prices and totals come from the hold and the inventory; nothing the client sends about
    amounts or seats is accepted. The database checks `total = subtotal + fee`.
  - While the order awaits payment its seats stay `HELD` by the converted hold: the hold TTL no
    longer applies and the expiry job does not release them.
  - The event, venue and seat labels are snapshotted into the order, so later edits do not change
    what was bought.
  - The buyer is stored on the order and never written to `Client` or `Customer`.
  - A payment confirms the order only when the Mollie object matches our `metadata.orderId`, saved
    amount, currency and environment mode; any mismatch or chargeback sends the order to
    `NEEDS_REVIEW` without selling seats (`payment.policy.ts` → `findPaymentMismatch`).
  - Expiry and payment signals serialize on a `FOR UPDATE` row lock on the order. A due order is
    released only after a terminal provider failure or the 60-minute hard limit; before that its
    seats stay `HELD` (`payment.repository.ts` → `expirePendingOrder`).
  - A valid paid payment is not confirmed without a ticket-signing secret. Missing
    `TICKETING_TICKET_TOKEN_SECRET` and `TICKETING_TOKEN_SECRET` sends the order to `NEEDS_REVIEW`
    with reason `TICKET_CONFIG_MISSING`; seats are not sold and no ticket is issued.

### Ticket

- **Purpose**: the right of one buyer to one assigned seat of one session.
- **Identity**: `id`; `orderItemId` unique, so every paid seat gets exactly one ticket. `codeHash`
  and `shortCode` are unique: the database rejects a repeated issue.
- **States**: `VALID` → `USED` (check-in) → `VALID` (undone by staff, audited); `VOID` is planned for refunds.
- **Invariants**:
  - The opaque token is `v<version>.<base64url HMAC>` over the order-item id and a random 128-bit
    nonce. Only its SHA-256 hash, nonce and key version are stored; the token carries no buyer or
    seat data (`ticket.policy.ts`).
  - The whole order's tickets and one `TICKETS` delivery row are written in the same transaction
    that marks the order `PAID` and sells its seats (`payment.repository.ts` → `issueTickets`).
    A repeated webhook sees a non-pending order and issues nothing.
  - `GET /orders/current/tickets` and `/tickets.pdf` work only for a `PAID` order addressed by its
    opaque access token. Tokens are rebuilt from the stored nonce/version and accepted only when
    their hash matches `codeHash` (`ticket.service.ts`). The JSON omits hashes, short codes and
    internal ids; the QR in the PDF encodes the opaque token alone (`ticket.pdf.service.ts`).

### Check-in

- **Purpose**: let staff at the door admit each ticket exactly once.
- **Invariants**:
  - Admission is one conditional update `VALID → USED` scoped to the code and the session
    (`checkin.service.ts` → `checkInTicket`), so any number of simultaneous scans of one ticket
    admit exactly one. The code is the QR token or the 8-character short code typed by hand.
  - Every scan writes a `TicketCheckInAttempt` row with its result: `OK`, `ALREADY_USED`, `VOID`,
    `WRONG_SESSION`, `NOT_FOUND`. A ticket of another session is refused without showing its data.
  - Undoing an admission is `USED → VALID` only, by staff, with a `CHECK_IN_UNDONE` audit record.
- **API** (staff): `POST /admin/check-in/scan {sessionId, code}` (a refusal is a normal `200`
  answer with its result), `POST /admin/check-in/tickets/:id/undo`,
  `GET /admin/check-in/sessions/:id/stats` (`{total, used}`, void tickets excluded).
- **CRM page**: `client/src/pages/TicketingCheckInPage/` (`/ticketing/check-in`, «Билеты → Вход»):
  session choice, entrance counter, camera scanner on the browser's `BarcodeDetector`, manual code
  entry and undo. Where the browser has no QR detector the page works with manual entry only.

### Refunds

- **Purpose**: staff return money for a whole order or for some of its seats. There are no
  automatic refunds: cancelling a session (`CANCELLED`, from any selling state, irreversible) only
  stops sales and entry, and each order is then refunded by a manager.
- **Invariants** (`refund.policy.ts`, `refund.service.ts`):
  - Only a `PAID` or `PARTIALLY_REFUNDED` order is refundable, only its own `ACTIVE` items, and
    never an item whose ticket is `USED`.
  - Refunding all remaining items returns the rest of what was paid, service fee included;
    refunding some returns the prices of those seats. Refunds never exceed the order total.
  - Step 1, one transaction: a `TicketRefund` row (`PENDING`) is created, the items become
    `REFUNDED` and their tickets `VOID`. Conditional updates make two simultaneous requests for
    the same seat produce one refund. Step 2: Mollie is asked to refund, with the refund key in
    metadata so a repeat finds the existing refund. Step 3, one transaction: the refund becomes
    `COMPLETED`, the order's `refundedCents` and status are updated, the seats return to sale and
    an audit record is written.
  - If Mollie fails, the refund is `FAILED`: the ticket is already void, the money is not counted
    as returned, the seat stays out of sale, and staff retry the same refund.
  - A partially refunded order keeps its remaining tickets: they are served to the buyer and
    admitted at the door; void tickets are left out of the bundle and the PDF.
- **API** (staff): `POST /admin/orders/:id/refunds {itemIds?, reason}` (no `itemIds` — the whole
  order; `201` completed, `502` not confirmed by the provider, `409` with a reason),
  `POST /admin/refunds/:id/retry`.

### TicketDelivery

- **Purpose**: durable email outbox for tickets, resends, recovery links and refund notices.
- **States**: `PENDING` → `SENDING` → `SENT` / `FAILED`.
- **Invariants**: the outbox row is created with the tickets, before any network call. A worker
  claims rows with a conditional `PENDING → SENDING` update so two runs never send the same email.
  Failed sends return to `PENDING` with exponential backoff (60s, 2m, 4m); after four attempts the
  row becomes `FAILED` but is never deleted. Without `TICKETING_EMAIL_ENABLED` or SMTP settings the
  worker leaves the row untouched. Delivery uses SMTP directly and never writes an `EmailMessage`.
- **Language**: the tickets email, the recovery email and the PDF are written in the order's
  language (`nl`, `en`, `ru`, `uk`; anything else falls back to English) with the session time on
  the venue's clock (`ticket.messages.ts`). The PDF also prints each ticket's short code, derived
  from its token, for manual entry at the door.
- **Recovery** (`POST /public/orders/recover`, order number + email + Turnstile, 5 requests a
  minute per IP): always answers `202`, whether or not the order exists. On a match it rotates
  the order's `accessTokenHash` to `HMAC(TICKETING_TOKEN_SECRET, "recovery:" + orderId)` and queues
  one `RECOVERY_LINK` row addressed to the email stored on the order; the previous access token
  stops working. The worker rebuilds the token from the order id and puts it in the URL fragment
  of `TICKETING_ORDER_URL` (fallback `TICKETING_PAYMENT_RETURN_URL`), so the outbox never stores
  it. Without that URL or the token secret, `RECOVERY_LINK` rows stay `PENDING`. The token is
  deterministic per order: it has no expiry and a repeated recovery yields the same link.
- **Staff resend** (`POST /admin/orders/:orderId/resend`, `ADMIN`/`MANAGER`): for a `PAID` order
  only, queues a `RESEND` row with the PDF to the buyer email and writes a `TicketAuditLog` entry
  (`TICKET_ORDER` / `TICKETS_RESEND`) in the same transaction. The recipient cannot be changed.

## Domain Concepts

- **All-or-nothing hold**: one conditional `UPDATE` moves the requested seats from `AVAILABLE` to
  `HELD`; if fewer rows change than were requested, the transaction rolls back. Seat ids are
  sorted first so overlapping requests lock rows in the same order.
- **Idempotent retry**: when the client sends a `requestKey`, the hold token is derived from it
  with a server secret, so a repeated request returns the same hold instead of a seat conflict.
  Knowing the key is equivalent to knowing the token, so it must be a random string of at least
  128 bits (a UUID qualifies); shorter keys are rejected. A key whose hold is no longer live, or
  that arrives with a different set of seats, is refused.
- **Inventory generation**: publishing a session creates one inventory row per seat of its seat
  map, priced by category. Seats marked blocked on the map start as `BLOCKED`. Running it again
  changes nothing.

- **Layout creation**: staff can generate a map from blocks or enter rows in their physical order,
  with each chair's real number. An empty position keeps its spacing and has no seat record or
  inventory. Use empty positions for aisles and technical areas. A numbered chair or a whole row
  can be blocked in the draft and starts unavailable when a session opens. Staff can release a
  blocked chair for a specific session using the existing session controls.
- **Stage position**: the selected edge is stored in the versioned map's `canvas`. Staff see it in
  the session preview before opening sales. Buyers see it on the seat map for the same version.
  For example, the OBA Theater plan fits 260 chairs across rows 12 through 0, with five central
  gaps in each of rows 7 and 8 and the stage below row 0.

In **Билеты → Залы → Новая схема зала → По рядам**, enter rows from the top of the drawing
to the bottom. Enter chair labels from left to right, separated by commas. For example,
`2, 4, -, -, 3, 1` keeps two empty positions between the wings. Choose **Снизу** for a stage
below the last row. After creating the draft, click a row number to select its chairs and use
**Заблокировать** to exclude them from sales while keeping their numbers. Publish the layout,
then create a session in **Билеты → События**, set category prices, review the diagram and open
sales. Existing layouts without an explicit stage edge retain their earlier display behavior.
- **Draft editing**: on a `DRAFT` seat map a set of seats can be moved to another category of the
  same map and/or marked blocked by default. The change is all-or-nothing — a seat or category of
  another map rejects it — and runs under a row lock on the seat map, so it cannot land after a
  concurrent publish (`seat-map-edit.service.ts`).
- **Version clone**: any version can be cloned into the next `DRAFT` version of the same venue,
  with its own categories, seats and blocked marks. This is the only way to change a published
  map; sessions keep pointing at the version they were created on.

## API

Staff-only, under `/api/v1/ticketing/admin`, session + CSRF, roles `ADMIN` and `MANAGER`
(`ticketing.routes.ts`): list and create venues, create a seat map for a venue, read a seat map,
publish a draft, change seats of a draft (`POST /seat-maps/:id/seats`), clone a version
(`POST /seat-maps/:id/clone`). Publishing is a conditional `DRAFT → PUBLISHED` transition, so a repeated call
changes nothing. CRM pages: `client/src/pages/TicketingVenuesPage/`, `TicketingEventsPage/`.

Managing what already exists (`manage.controller.ts`, `event-manage.service.ts`, `venue-manage.service.ts`):

- Events: `PATCH /events/:id` (title, description; the slug never changes — site pages link to it),
  `POST /events/:id/visibility {hidden}`, `DELETE /events/:id`. A hidden event is `ARCHIVED`: the
  public event, its sessions and holds answer as missing, orders and tickets stay. Showing it
  returns it to `PUBLISHED`, or to `DRAFT` when it has no published session.
- Sessions: `PATCH /sessions/:id` (start, doors, sales window, seat limit, hold time; prices only
  while `DRAFT`), `DELETE /sessions/:id`.
- Venues and seat maps: `PATCH` / `DELETE /venues/:id`, `PATCH` (name) / `DELETE /seat-maps/:id`.
- Buyers: `GET /sessions/:id/orders` lists the session's orders, paid first — buyer name and
  contact, order number and total, seats, and each ticket's short code and status. Ticket tokens
  and hashes never leave the server (`order-admin.service.ts`). The Events page shows this list in
  the session panel and can queue the tickets email again (`POST /orders/:id/resend`).
- Invariants: nothing with orders is deleted (`HAS_ORDERS`); a session with orders keeps its start
  time, because tickets already carry it; a seat map or venue used by any session is not deleted
  (`IN_USE`). Refusals answer `409` with a `reason` code the CRM page turns into text.

Public (buyer), under `/api/v1/ticketing/public` (`public.routes.ts`): storefront settings
(`GET /config` — Turnstile site key or `null`, terms version and page, order fee, embed origins, languages), an event by slug with
its public sessions (`GET /events/:slug`), seat map of a session
(`GET /sessions/:id` — a seat is only `AVAILABLE` or `TAKEN`), hold seats
(`POST /sessions/:id/holds`), give a hold up (`POST /holds/release`), checkout (`POST /orders`),
order status (`GET /orders/current` with the `X-Ticketing-Order-Token` header).

- No staff session and no CSRF token: the buyer has no account, so the path is CSRF-exempt and is
  protected by opaque hold / order tokens, per-IP rate limits and Turnstile on checkout (required
  whenever Turnstile is configured).
- Tokens travel in the body or a header, never in the URL, because URLs end up in access logs.
- `GET /events/:slug` answers `404` for a draft or archived event and for an event without a
  public session, exactly as for a missing one. Each session carries the lowest price and the
  number of free seats, never internal seat statuses (`public.policy.ts` → `buildPublicEvent`).
- Buyer languages are `nl`, `en`, `ru`, `uk` (`ORDER_LOCALES`). Mollie has no Ukrainian checkout,
  so `uk` is sent as `en_US`; `ru` is not sent and Mollie follows the browser
  (`payment.policy.ts` → `toMollieLocale`).
- The whole public API answers `503` until `TICKETING_SALES_ENABLED=true` and a
  `TICKETING_TOKEN_SECRET` of at least 32 characters are set. Tickets are signed with
  `TICKETING_TICKET_TOKEN_SECRET` when present, otherwise with the order secret
  (`ticketing.config.ts`).
- It is same-origin only: no extra CORS origins are opened. The storefront is a separate bundle
  (`client/ticket-storefront/`, plain TypeScript, no admin code) served at `/tickets/` on the CRM
  front-end host. Only that path may be framed by other sites: frontend-nginx (production) and
  `storefront-static.ts` (development) send `frame-ancestors` from `TICKETING_FRAME_ANCESTORS`,
  which defaults to `'self'`.
- Checkout creates the Mollie payment with a saved idempotency key and returns the checkout URL;
  a repeated checkout returns the same order, payment and URL. The URL is hidden again after the
  payment deadline (`public.policy.ts` → `toPublicOrder`).
- Development only: with `MODE=development` and `TICKETING_FAKE_PAYMENTS=true` Mollie is replaced
  by `payment.fake-gateway.ts`. Checkout leads to a local test page (`/api/v1/ticketing/dev/fake-checkout`)
  with pay / fail / cancel; the decision goes through the same `syncPayment` path as a real webhook,
  so tickets are issued as usual. Return and webhook addresses default to `PUBLIC_SITE_URL`. The
  flag is passed only by `docker-compose.dev.yml` and has no effect outside development mode.
- Mollie posts to the separate `POST /api/v1/ticketing/webhooks/mollie` route. The webhook is
  CSRF-exempt, re-reads the payment from Mollie and returns `200` only after the order transaction
  is committed. The CRM webhook and sync skip payments marked `metadata.source='ticketing'`.
- Three opt-in cron jobs (all off by default, independent of the sales flag): hold expiry every
  minute, order closure every minute, payment reconciliation every five minutes
  (`ticketing.cron.service.ts`).

## Relationships

```mermaid
graph TD
    TicketVenue --> TicketSeatMap --> TicketSeat
    TicketSeatMap --> TicketSeatCategory --> TicketSeat
    TicketEvent --> TicketSession
    TicketSeatMap --> TicketSession
    TicketSession --> TicketSessionPrice
    TicketSession --> TicketSessionSeat
    TicketSeat --> TicketSessionSeat
    TicketHold --> TicketSessionSeat
    TicketOrder --> TicketOrderItem --> Ticket
    TicketSession --> Ticket
    TicketOrder --> TicketDelivery
```
