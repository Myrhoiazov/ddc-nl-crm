import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildPublicEvent,
    buildPublicSession,
    HOLD_REJECTION_STATUS,
    isSessionPublic,
    ORDER_REJECTION_STATUS,
    toPublicOrder,
    type PublicEventSource,
    type PublicSessionSource,
} from './public.policy';
import type { OrderSummary } from './order.types';
import { checkoutSchema } from './order.schema';
import { createHoldSchema, eventSlugSchema } from './public.schema';
import { isPublicSalesReady, readTicketTokenConfig, readTicketingConfig } from './ticketing.config';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const SECRET = 's'.repeat(32);

const session = (overrides: Partial<PublicSessionSource> = {}): PublicSessionSource => ({
    id: 7,
    status: 'ON_SALE',
    startsAt: new Date('2027-03-20T18:00:00.000Z'),
    doorsAt: null,
    salesStartAt: null,
    salesEndAt: null,
    holdTtlSeconds: 600,
    maxSeatsPerOrder: 8,
    currency: 'EUR',
    event: { title: 'Spring Gala', description: null, refundPolicyUrl: null },
    prices: [{ categoryId: 1, priceCents: 4500 }],
    seats: [{ seatId: 10, status: 'AVAILABLE' }, { seatId: 11, status: 'HELD' }, { seatId: 12, status: 'BLOCKED' }],
    seatMap: {
        name: 'Main hall',
        canvas: { width: 200, height: 100, seatSize: 28 },
        venue: { name: 'Theater', address: null, city: 'Amsterdam' },
        categories: [{ id: 1, name: 'VIP', colorSlot: 1 }, { id: 2, name: 'Standard', colorSlot: 2 }],
        seats: [10, 11, 12, 13].map((id) => ({ id, categoryId: 1, sectionLabel: '', rowLabel: '1', seatLabel: String(id), x: id, y: 0 })),
    },
    ...overrides,
});

test('buildPublicSession hides why a seat is taken', () => {
    const view = buildPublicSession(session(), NOW);

    assert.deepEqual(view.seats.map((seat) => seat.status), ['AVAILABLE', 'TAKEN', 'TAKEN', 'TAKEN']);
    assert.deepEqual(view.categories.map((category) => category.priceCents), [4500, null]);
    assert.equal(view.salesOpen, true);
    assert.equal(JSON.stringify(view).includes('HELD'), false);
});

test('buildPublicSession passes the event refund policy link to the storefront', () => {
    const event = { title: 'Spring Gala', description: null as string | null, refundPolicyUrl: 'https://site.example/retour' };
    assert.equal(buildPublicSession(session({ event }), NOW).refundPolicyUrl, 'https://site.example/retour');
    assert.equal(buildPublicSession(session(), NOW).refundPolicyUrl, null);
});

test('buildPublicSession reports closed sales outside the window or when paused', () => {
    assert.equal(buildPublicSession(session({ status: 'PAUSED' }), NOW).salesOpen, false);
    assert.equal(buildPublicSession(session({ salesStartAt: new Date('2027-03-02T00:00:00.000Z') }), NOW).salesOpen, false);
    assert.equal(buildPublicSession(session({ salesEndAt: NOW }), NOW).salesOpen, false);
});

test('draft and cancelled sessions are not public', () => {
    assert.deepEqual(
        (['DRAFT', 'ON_SALE', 'PAUSED', 'CLOSED', 'CANCELLED'] as const).map(isSessionPublic),
        [false, true, true, true, false],
    );
});

test('the public order hides its checkout URL at the payment deadline', () => {
    const checkoutUrl = 'https://checkout.example.com/payment';
    const order: OrderSummary = {
        id: 99,
        number: 'T-ABCDEFGH',
        status: 'PENDING_PAYMENT',
        subtotalCents: 4500,
        feeCents: 0,
        totalCents: 4500,
        currency: 'EUR',
        paymentDeadlineAt: NOW,
        items: [],
        payment: { id: 5, idempotencyKey: 'secret-key', status: 'open', checkoutUrl },
    };
    const view = toPublicOrder(order, new Date(NOW.getTime() - 1));
    assert.equal(view.checkoutUrl, checkoutUrl);
    assert.equal(toPublicOrder(order, NOW).checkoutUrl, null);

    assert.equal(JSON.stringify(view).includes('secret-key'), false);
    assert.equal('id' in view, false);
});

test('the order tells the storefront whether tickets are also emailed, and promises nothing by default', () => {
    const order = { number: 'T-1', status: 'PAID', paymentDeadlineAt: NOW, items: [], payment: null } as unknown as OrderSummary;

    assert.equal(toPublicOrder(order, NOW).ticketsByEmail, false);
    assert.equal(toPublicOrder(order, NOW, true).ticketsByEmail, true);
});

test('rejections map to client errors, never to 5xx', () => {
    const statuses = [...Object.values(HOLD_REJECTION_STATUS), ...Object.values(ORDER_REJECTION_STATUS)];

    assert.equal(statuses.every((status) => status >= 400 && status < 500), true);
    assert.equal(ORDER_REJECTION_STATUS.HOLD_NOT_ACTIVE, 410);
    assert.equal(HOLD_REJECTION_STATUS.SESSION_NOT_FOUND, 404);
});

test('createHoldSchema bounds the seat list and refuses extra fields', () => {
    assert.equal(createHoldSchema.safeParse({ seatIds: [1, 2] }).success, true);
    assert.equal(createHoldSchema.safeParse({ seatIds: [] }).success, false);
    assert.equal(createHoldSchema.safeParse({ seatIds: Array.from({ length: 51 }, (_, index) => index + 1) }).success, false);
    assert.equal(createHoldSchema.safeParse({ seatIds: [1], sessionId: 3 }).success, false);
    assert.equal(createHoldSchema.safeParse({ seatIds: [1], requestKey: 'short' }).success, false);
});

test('public sales stay off until both the flag and a strong token secret are set', () => {
    assert.equal(isPublicSalesReady(readTicketingConfig({})), false);
    assert.equal(isPublicSalesReady(readTicketingConfig({ TICKETING_SALES_ENABLED: 'true' })), false);
    assert.equal(isPublicSalesReady(readTicketingConfig({ TICKETING_SALES_ENABLED: 'true', TICKETING_TOKEN_SECRET: 'short' })), false);
    assert.equal(isPublicSalesReady(readTicketingConfig({ TICKETING_SALES_ENABLED: '1', TICKETING_TOKEN_SECRET: SECRET })), false);
    assert.equal(isPublicSalesReady(readTicketingConfig({ TICKETING_SALES_ENABLED: 'true', TICKETING_TOKEN_SECRET: SECRET })), true);
});

test('readTicketingConfig takes the fee and terms version only when they are valid', () => {
    assert.deepEqual(readTicketingConfig({}).orderSettings, {});
    assert.deepEqual(readTicketingConfig({ TICKETING_FEE_CENTS: '150', TICKETING_TERMS_VERSION: ' 2027-01 ' }).orderSettings, {
        feeCents: 150,
        termsVersion: '2027-01',
    });
    assert.deepEqual(readTicketingConfig({ TICKETING_FEE_CENTS: '-5' }).orderSettings, {});
    assert.deepEqual(readTicketingConfig({ TICKETING_FEE_CENTS: '1.5' }).orderSettings, {});
});

test('ticket tokens use a dedicated secret, fall back to the order secret and carry a valid version', () => {
    assert.equal(readTicketTokenConfig({}), null);
    assert.equal(readTicketTokenConfig({ TICKETING_TOKEN_SECRET: 'short' }), null);
    assert.deepEqual(readTicketTokenConfig({ TICKETING_TOKEN_SECRET: SECRET }), { secret: SECRET, version: 1 });
    assert.deepEqual(readTicketTokenConfig({ TICKETING_TOKEN_SECRET: SECRET, TICKETING_TICKET_TOKEN_SECRET: 'x'.repeat(32), TICKETING_TICKET_TOKEN_VERSION: '3' }), {
        secret: 'x'.repeat(32), version: 3,
    });
    assert.equal(readTicketTokenConfig({ TICKETING_TOKEN_SECRET: SECRET, TICKETING_TICKET_TOKEN_VERSION: '0' }), null);
    assert.equal(readTicketTokenConfig({ TICKETING_TOKEN_SECRET: SECRET, TICKETING_TICKET_TOKEN_VERSION: 'two' }), null);
});

const eventSession = (overrides: Partial<PublicEventSource['sessions'][number]> = {}): PublicEventSource['sessions'][number] => ({
    id: 7,
    status: 'ON_SALE',
    startsAt: new Date('2027-03-20T18:00:00.000Z'),
    doorsAt: null,
    salesStartAt: null,
    salesEndAt: null,
    currency: 'EUR',
    prices: [{ priceCents: 4500 }, { priceCents: 2500 }],
    seatMap: { venue: { name: 'Theater', address: null, city: 'Amsterdam' } },
    ...overrides,
});

const event = (overrides: Partial<PublicEventSource> = {}): PublicEventSource => ({
    slug: 'spring-gala-1a2b3c4d',
    title: 'Spring Gala',
    description: null,
    posterUrl: null,
    status: 'PUBLISHED',
    sessions: [eventSession()],
    ...overrides,
});

test('a public event lists only public sessions with the lowest price and free seats', () => {
    const source = event({
        sessions: [eventSession(), eventSession({ id: 8, status: 'DRAFT' }), eventSession({ id: 9, status: 'PAUSED' })],
    });
    const result = buildPublicEvent(source, new Map([[7, 12]]), NOW);

    assert.deepEqual(result?.sessions.map((item) => item.id), [7, 9]);
    assert.deepEqual(
        [result?.sessions[0].minPriceCents, result?.sessions[0].availableSeats, result?.sessions[0].salesOpen],
        [2500, 12, true],
    );
    assert.deepEqual([result?.sessions[1].availableSeats, result?.sessions[1].salesOpen], [0, false]);
    assert.equal(JSON.stringify(result).includes('status'), false);
});

test('a draft, archived or session-less event is indistinguishable from a missing one', () => {
    assert.equal(buildPublicEvent(event({ status: 'DRAFT' }), new Map(), NOW), null);
    assert.equal(buildPublicEvent(event({ status: 'ARCHIVED' }), new Map(), NOW), null);
    assert.equal(buildPublicEvent(event({ sessions: [eventSession({ status: 'CANCELLED' })] }), new Map(), NOW), null);
    assert.equal(buildPublicEvent(event({ sessions: [] }), new Map(), NOW), null);
});

test('event slugs accept only the generated format', () => {
    assert.equal(eventSlugSchema.safeParse('spring-gala-1a2b3c4d').success, true);
    assert.equal(eventSlugSchema.safeParse('Spring Gala').success, false);
    assert.equal(eventSlugSchema.safeParse('../admin').success, false);
    assert.equal(eventSlugSchema.safeParse('a'.repeat(121)).success, false);
});

test('checkout accepts the four storefront languages and rejects others', () => {
    const body = (locale: string) => ({
        holdToken: 'h'.repeat(32), buyer: { name: 'Anna de Vries', email: 'anna@example.com', locale }, acceptTerms: true,
    });
    assert.deepEqual(['nl', 'en', 'ru', 'uk'].map((locale) => checkoutSchema.safeParse(body(locale)).success), [true, true, true, true]);
    assert.equal(checkoutSchema.safeParse(body('de')).success, false);
});
