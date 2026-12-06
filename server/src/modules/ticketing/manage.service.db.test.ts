import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { deleteEvent, deleteSession, setEventHidden, updateEvent, updateSession } from './event-manage.service';
import { createEvent, createSession, publishSession } from './event.service';
import { createPrismaHoldRepository } from './hold.repository';
import { createHold } from './hold.service';
import { listSessionOrders, sortSessionOrders } from './order-admin.service';
import { createOrder } from './order.service';
import { getPublicEvent, getPublicSession } from './public.service';
import type { HoldServiceDeps } from './ticketing.types';
import { deleteSeatMap, deleteVenue, renameSeatMap, updateVenue } from './venue-manage.service';
import { createSeatMap, createVenue, getSeatMap, publishSeatMap } from './venue.service';

// Правка, скрытие и удаление на реальной MySQL: внешние ключи и защита проданного.

const databaseUrl = process.env.TICKETING_TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TICKETING_TEST_DATABASE_URL is not set';
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl ?? 'mysql://unused' } } });
const TOKEN_SECRET = 'db-test-secret';
const holdDeps: HoldServiceDeps = { repository: createPrismaHoldRepository(prisma), tokenSecret: TOKEN_SECRET };
const DAY_MS = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

const createHall = async () => {
    const venue = await createVenue(prisma, { name: `Venue ${randomUUID()}`, city: 'Amsterdam' });
    const created = await createSeatMap(prisma, venue.id, { name: 'Hall', blocks: [{ categoryName: 'Standard', rows: 1, seatsPerRow: 4 }] });
    const seatMapId = created.kind === 'created' ? created.seatMapId : 0;
    await publishSeatMap(prisma, seatMapId);
    const seatMap = await getSeatMap(prisma, seatMapId);
    return { venueId: venue.id, seatMapId, categoryId: seatMap?.categories[0].id ?? 0, seatIds: seatMap?.seats.map((seat) => seat.id) ?? [] };
};

const createDraftSession = async () => {
    const hall = await createHall();
    const event = await createEvent(prisma, { title: 'Managed Gala', description: 'Before' });
    const session = await createSession(prisma, event.id, {
        seatMapId: hall.seatMapId, startsAt: inDays(30), prices: [{ categoryId: hall.categoryId, priceCents: 2500 }],
    });
    return { ...hall, eventId: event.id, slug: event.slug, sessionId: session.kind === 'created' ? session.sessionId : 0 };
};

const createOnSaleSession = async () => {
    const draft = await createDraftSession();
    assert.equal((await publishSession(prisma, draft.sessionId)).kind, 'published');
    return draft;
};

const holdSeat = (sessionId: number, seatId: number) => createHold(holdDeps, { sessionId, seatIds: [seatId] });

const placeOrder = async (sessionId: number, seatId: number) => {
    const hold = await holdSeat(sessionId, seatId);
    assert.equal(hold.kind, 'held');
    const order = await createOrder({ prisma, tokenSecret: TOKEN_SECRET }, {
        holdToken: hold.kind === 'held' ? hold.holdToken : '', buyer: { name: 'Anna de Vries', email: 'anna@example.com', locale: 'nl' },
    });
    assert.equal(order.kind, 'created');
};

test.after(async () => { await prisma.$disconnect(); });

test('an event is renamed without changing its slug', { skip }, async () => {
    const { eventId, slug } = await createOnSaleSession();

    assert.deepEqual(await updateEvent(prisma, eventId, { title: 'Renamed Gala', description: '' }), { kind: 'ok' });

    const event = await prisma.ticketEvent.findUniqueOrThrow({ where: { id: eventId } });
    assert.deepEqual([event.title, event.description, event.slug], ['Renamed Gala', null, slug]);
    assert.deepEqual(await updateEvent(prisma, 999_999_999, { title: 'Nothing' }), { kind: 'rejected', reason: 'NOT_FOUND' });
});

test('an event refund policy link is attached and removed', { skip }, async () => {
    const { eventId } = await createOnSaleSession();
    const readLink = async () => (await prisma.ticketEvent.findUniqueOrThrow({ where: { id: eventId } })).refundPolicyUrl;

    await updateEvent(prisma, eventId, { refundPolicyUrl: 'https://site.example/retour' });
    assert.equal(await readLink(), 'https://site.example/retour');
    await updateEvent(prisma, eventId, { refundPolicyUrl: '' });
    assert.equal(await readLink(), null);
});

test('a hidden event disappears for buyers and comes back when shown', { skip }, async () => {
    const { eventId, slug, sessionId, seatIds } = await createOnSaleSession();
    const now = new Date();

    assert.deepEqual(await setEventHidden(prisma, eventId, true), { kind: 'ok' });
    assert.equal(await getPublicEvent(prisma, slug, now), null);
    assert.equal(await getPublicSession(prisma, sessionId, now), null);
    assert.deepEqual(await holdSeat(sessionId, seatIds[0]), { kind: 'rejected', reason: 'SESSION_NOT_FOUND' });
    assert.deepEqual(await setEventHidden(prisma, eventId, true), { kind: 'ok' });

    assert.deepEqual(await setEventHidden(prisma, eventId, false), { kind: 'ok' });
    assert.equal((await getPublicEvent(prisma, slug, now))?.sessions.length, 1);
    assert.equal((await holdSeat(sessionId, seatIds[0])).kind, 'held');
});

test('showing an event without a published session returns it to draft, not to buyers', { skip }, async () => {
    const { eventId, slug } = await createDraftSession();
    await setEventHidden(prisma, eventId, true);

    await setEventHidden(prisma, eventId, false);

    assert.equal((await prisma.ticketEvent.findUniqueOrThrow({ where: { id: eventId } })).status, 'DRAFT');
    assert.equal(await getPublicEvent(prisma, slug, new Date()), null);
    assert.deepEqual(await setEventHidden(prisma, 999_999_999, true), { kind: 'rejected', reason: 'NOT_FOUND' });
});

test('an event without orders is deleted with its sessions, seats and holds', { skip }, async () => {
    const { eventId, sessionId, seatIds } = await createOnSaleSession();
    await holdSeat(sessionId, seatIds[0]);

    assert.deepEqual(await deleteEvent(prisma, eventId), { kind: 'ok' });

    assert.equal(await prisma.ticketEvent.count({ where: { id: eventId } }), 0);
    assert.equal(await prisma.ticketSession.count({ where: { id: sessionId } }), 0);
    assert.equal(await prisma.ticketSessionSeat.count({ where: { sessionId } }), 0);
    assert.equal(await prisma.ticketHold.count({ where: { sessionId } }), 0);
    assert.deepEqual(await deleteEvent(prisma, eventId), { kind: 'rejected', reason: 'NOT_FOUND' });
});

test('an event or session with an order cannot be deleted', { skip }, async () => {
    const { eventId, sessionId, seatIds } = await createOnSaleSession();
    await placeOrder(sessionId, seatIds[0]);

    assert.deepEqual(await deleteSession(prisma, sessionId), { kind: 'rejected', reason: 'HAS_ORDERS' });
    assert.deepEqual(await deleteEvent(prisma, eventId), { kind: 'rejected', reason: 'HAS_ORDERS' });
    assert.equal(await prisma.ticketSession.count({ where: { id: sessionId } }), 1);
    assert.equal(await prisma.ticketOrder.count({ where: { sessionId } }), 1);
});

test('one session is deleted and the event keeps the other', { skip }, async () => {
    const first = await createOnSaleSession();
    const second = await createSession(prisma, first.eventId, {
        seatMapId: first.seatMapId, startsAt: inDays(31), prices: [{ categoryId: first.categoryId, priceCents: 2500 }],
    });
    const secondId = second.kind === 'created' ? second.sessionId : 0;

    assert.deepEqual(await deleteSession(prisma, first.sessionId), { kind: 'ok' });

    const left = await prisma.ticketSession.findMany({ where: { eventId: first.eventId }, select: { id: true } });
    assert.deepEqual(left.map((session) => session.id), [secondId]);
});

test('a draft session takes a new time, window, limits and prices', { skip }, async () => {
    const { sessionId, categoryId } = await createDraftSession();
    const startsAt = inDays(40);

    const result = await updateSession(prisma, sessionId, {
        startsAt, doorsAt: inDays(39.97), salesEndAt: inDays(39), maxSeatsPerOrder: 6, holdTtlSeconds: 900,
        prices: [{ categoryId, priceCents: 3000 }],
    });

    assert.deepEqual(result, { kind: 'ok' });
    const session = await prisma.ticketSession.findUniqueOrThrow({ where: { id: sessionId }, include: { prices: true } });
    assert.deepEqual([session.startsAt.toISOString(), session.maxSeatsPerOrder, session.holdTtlSeconds], [startsAt, 6, 900]);
    assert.deepEqual(session.prices.map((price) => price.priceCents), [3000]);
    assert.ok(session.doorsAt && session.salesEndAt);
});

test('session edits respect the sales window, locked prices and price coverage', { skip }, async () => {
    const draft = await createDraftSession();
    assert.deepEqual(
        await updateSession(prisma, draft.sessionId, { salesStartAt: inDays(20), salesEndAt: inDays(10) }),
        { kind: 'rejected', reason: 'INVALID_SALES_WINDOW' },
    );
    assert.deepEqual(
        await updateSession(prisma, draft.sessionId, { prices: [{ categoryId: 999_999_999, priceCents: 100 }] }),
        { kind: 'rejected', reason: 'PRICE_MISMATCH' },
    );

    const onSale = await createOnSaleSession();
    assert.deepEqual(
        await updateSession(prisma, onSale.sessionId, { prices: [{ categoryId: onSale.categoryId, priceCents: 100 }] }),
        { kind: 'rejected', reason: 'PRICES_LOCKED' },
    );
    assert.deepEqual(await updateSession(prisma, 999_999_999, { maxSeatsPerOrder: 2 }), { kind: 'rejected', reason: 'NOT_FOUND' });
});

test('a session with an order keeps its time but its limits can still change', { skip }, async () => {
    const { sessionId, seatIds } = await createOnSaleSession();
    await placeOrder(sessionId, seatIds[0]);
    const before = await prisma.ticketSession.findUniqueOrThrow({ where: { id: sessionId } });

    assert.deepEqual(await updateSession(prisma, sessionId, { startsAt: inDays(50) }), { kind: 'rejected', reason: 'HAS_ORDERS' });
    assert.deepEqual(await updateSession(prisma, sessionId, { startsAt: before.startsAt.toISOString(), maxSeatsPerOrder: 2 }), { kind: 'ok' });

    const after = await prisma.ticketSession.findUniqueOrThrow({ where: { id: sessionId } });
    assert.deepEqual([after.startsAt.getTime(), after.maxSeatsPerOrder], [before.startsAt.getTime(), 2]);
});

test('a venue and a seat map are renamed', { skip }, async () => {
    const { venueId, seatMapId } = await createHall();

    assert.deepEqual(await updateVenue(prisma, venueId, { name: 'New name', address: 'Street 1', city: '' }), { kind: 'ok' });
    assert.deepEqual(await renameSeatMap(prisma, seatMapId, 'Main hall'), { kind: 'ok' });

    const venue = await prisma.ticketVenue.findUniqueOrThrow({ where: { id: venueId } });
    assert.deepEqual([venue.name, venue.address, venue.city], ['New name', 'Street 1', null]);
    assert.equal((await prisma.ticketSeatMap.findUniqueOrThrow({ where: { id: seatMapId } })).name, 'Main hall');
    assert.deepEqual(await renameSeatMap(prisma, 999_999_999, 'x'), { kind: 'rejected', reason: 'NOT_FOUND' });
});

test('an unused seat map and venue are deleted; a seat map with a session is not', { skip }, async () => {
    const unused = await createHall();
    assert.deepEqual(await deleteSeatMap(prisma, unused.seatMapId), { kind: 'ok' });
    assert.equal(await prisma.ticketSeat.count({ where: { seatMapId: unused.seatMapId } }), 0);
    assert.deepEqual(await deleteVenue(prisma, unused.venueId), { kind: 'ok' });
    assert.equal(await prisma.ticketVenue.count({ where: { id: unused.venueId } }), 0);

    const used = await createDraftSession();
    assert.deepEqual(await deleteSeatMap(prisma, used.seatMapId), { kind: 'rejected', reason: 'IN_USE' });
    assert.deepEqual(await deleteVenue(prisma, used.venueId), { kind: 'rejected', reason: 'IN_USE' });
    assert.equal(await prisma.ticketSeatMap.count({ where: { id: used.seatMapId } }), 1);

    assert.deepEqual(await deleteSession(prisma, used.sessionId), { kind: 'ok' });
    assert.deepEqual(await deleteVenue(prisma, used.venueId), { kind: 'ok' });
});

test('staff see the buyers of a session with their seats and no ticket secrets', { skip }, async () => {
    const { sessionId, seatIds } = await createOnSaleSession();
    await placeOrder(sessionId, seatIds[1]);

    const orders = await listSessionOrders(prisma, sessionId);

    assert.equal(orders?.length, 1);
    const [order] = orders ?? [];
    assert.deepEqual([order.buyerName, order.buyerEmail, order.status, order.totalCents], ['Anna de Vries', 'anna@example.com', 'PENDING_PAYMENT', 2500]);
    assert.deepEqual(order.items.map((item) => [item.rowLabel, item.seatLabel, item.categoryName, item.ticket]), [['1', '2', 'Standard', null]]);
    assert.equal(/accessTokenHash|codeHash|tokenNonce/.test(JSON.stringify(orders)), false);
    assert.deepEqual(await listSessionOrders(prisma, (await createDraftSession()).sessionId), []);
    assert.equal(await listSessionOrders(prisma, 999_999_999), null);
});

test('paid orders come first, then newest first', () => {
    const order = (status: string, minute: number) => ({ status, createdAt: new Date(Date.UTC(2027, 0, 1, 10, minute)) });
    const sorted = sortSessionOrders([order('EXPIRED', 5), order('PENDING_PAYMENT', 4), order('PAID', 1), order('PAID', 3), order('NEEDS_REVIEW', 2)]);
    assert.deepEqual(sorted.map((item) => [item.status, item.createdAt.getUTCMinutes()]), [
        ['PAID', 3], ['PAID', 1], ['NEEDS_REVIEW', 2], ['PENDING_PAYMENT', 4], ['EXPIRED', 5],
    ]);
});

test('hiding an event stops checkout from a hold taken before, but an existing order still answers', { skip }, async () => {
    const { eventId, sessionId, seatIds } = await createOnSaleSession();
    const orderDeps = { prisma, tokenSecret: TOKEN_SECRET };
    const buyer = { name: 'Anna de Vries', email: 'anna@example.com', locale: 'nl' as const };
    const early = await holdSeat(sessionId, seatIds[0]);
    const late = await holdSeat(sessionId, seatIds[1]);
    const earlyToken = early.kind === 'held' ? early.holdToken : '';
    assert.equal((await createOrder(orderDeps, { holdToken: earlyToken, buyer })).kind, 'created');

    await setEventHidden(prisma, eventId, true);

    const afterHiding = await createOrder(orderDeps, { holdToken: late.kind === 'held' ? late.holdToken : '', buyer });
    assert.deepEqual(afterHiding, { kind: 'rejected', reason: 'SALES_CLOSED' });
    assert.equal((await createOrder(orderDeps, { holdToken: earlyToken, buyer })).kind, 'existing');
    assert.equal(await prisma.ticketOrder.count({ where: { sessionId } }), 1);
});

test('prices sent for a session that was published meanwhile are refused and nothing changes', { skip }, async () => {
    const { sessionId, categoryId } = await createDraftSession();
    assert.equal((await publishSession(prisma, sessionId)).kind, 'published');

    const result = await updateSession(prisma, sessionId, { maxSeatsPerOrder: 3, prices: [{ categoryId, priceCents: 9900 }] });

    assert.deepEqual(result, { kind: 'rejected', reason: 'PRICES_LOCKED' });
    const session = await prisma.ticketSession.findUniqueOrThrow({ where: { id: sessionId }, include: { prices: true } });
    assert.deepEqual([session.maxSeatsPerOrder === 3, session.prices.map((price) => price.priceCents)], [false, [2500]]);
});
