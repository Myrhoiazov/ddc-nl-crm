import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { checkInTicket, classifyRefusal, getCheckInStats, toTicketLookup, undoCheckIn } from './checkin.service';
import { deleteSession } from './event-manage.service';
import { changeSessionStatus, createEvent, createSession, publishSession } from './event.service';
import { createPrismaHoldRepository } from './hold.repository';
import { createHold } from './hold.service';
import { createOrder } from './order.service';
import { fakeGateway, settleFakePayment } from './payment.fake-gateway';
import { startPayment, syncPayment } from './payment.service';
import type { PaymentConfig } from './payment.types';
import { hashTicketToken } from './ticket.policy';
import { getPaidTicketBundle } from './ticket.service';
import { createSeatMap, createVenue, getSeatMap, publishSeatMap } from './venue.service';

// Проверка билетов на реальной MySQL: один проход на билет при любом числе одновременных сканирований.

const databaseUrl = process.env.TICKETING_TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TICKETING_TEST_DATABASE_URL is not set';
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl ?? 'mysql://unused' } } });
const TOKEN_SECRET = 'c'.repeat(32);
const ticketTokens = { secret: 't'.repeat(32), version: 1 };
const config: PaymentConfig = { mode: 'TEST', returnUrl: 'https://tickets.example.test/return', webhookUrl: 'https://tickets.example.test/webhook' };
const SCANNER = 7;
const deps = { prisma };

const createSessionWithSeats = async () => {
    const venue = await createVenue(prisma, { name: `Check-in venue ${randomUUID()}` });
    const created = await createSeatMap(prisma, venue.id, { name: 'Hall', blocks: [{ categoryName: 'Standard', rows: 1, seatsPerRow: 4 }] });
    const seatMapId = created.kind === 'created' ? created.seatMapId : 0;
    await publishSeatMap(prisma, seatMapId);
    const seatMap = await getSeatMap(prisma, seatMapId);
    const event = await createEvent(prisma, { title: 'Check-in concert' });
    const session = await createSession(prisma, event.id, {
        seatMapId, startsAt: new Date(Date.now() + 86_400_000).toISOString(), prices: [{ categoryId: seatMap?.categories[0].id ?? 0, priceCents: 2500 }],
    });
    const sessionId = session.kind === 'created' ? session.sessionId : 0;
    await publishSession(prisma, sessionId);
    return { sessionId, seatIds: seatMap?.seats.map((seat) => seat.id) ?? [] };
};

// Оплаченный заказ на два места: билеты выпускает та же обработка платежа, что и в продаже.
const buyTickets = async (sessionId: number, seatIds: number[]) => {
    const hold = await createHold({ repository: createPrismaHoldRepository(prisma), tokenSecret: TOKEN_SECRET }, { sessionId, seatIds });
    assert.equal(hold.kind, 'held');
    const order = await createOrder({ prisma, tokenSecret: TOKEN_SECRET }, {
        holdToken: hold.kind === 'held' ? hold.holdToken : '', buyer: { name: 'Anna de Vries', email: 'anna@example.com', locale: 'nl' },
    });
    if (!('order' in order)) throw new Error('order was rejected');
    const paymentDeps = { prisma, gateway: fakeGateway, config, ticketTokens };
    await startPayment(paymentDeps, order.order.id);
    const payment = await prisma.ticketPayment.findFirstOrThrow({ where: { orderId: order.order.id } });
    settleFakePayment(payment.molliePaymentId ?? '', 'paid');
    await syncPayment(paymentDeps, payment.molliePaymentId ?? '', 'WEBHOOK');
    const bundle = await getPaidTicketBundle({ prisma, tokens: ticketTokens }, order.accessToken);
    assert.equal(bundle?.tickets.length, seatIds.length);
    return { orderNumber: order.order.number, tokens: bundle?.tickets.map((ticket) => ticket.token) ?? [] };
};

const scan = (sessionId: number, code: string) => checkInTicket(deps, { sessionId, code, actorId: SCANNER });

test.after(async () => { await prisma.$disconnect(); });

test('a short code is looked up as typed by hand, anything else as a QR token', () => {
    assert.deepEqual(toTicketLookup(' 1a0795de '), { shortCode: '1A0795DE' });
    assert.deepEqual(toTicketLookup('v1.abcDEF_-123'), { codeHash: hashTicketToken('v1.abcDEF_-123') });
    assert.deepEqual(toTicketLookup('1A0795DG'), { codeHash: hashTicketToken('1A0795DG') });
});

test('a refusal names its reason', () => {
    const ticket = (overrides: object) => ({ sessionId: 1, status: 'VALID', orderStatus: 'PAID', sessionStatus: 'ON_SALE', ...overrides });
    assert.equal(classifyRefusal(null, 1), 'NOT_FOUND');
    assert.equal(classifyRefusal(ticket({ sessionId: 2 }), 1), 'WRONG_SESSION');
    assert.equal(classifyRefusal(ticket({ status: 'VOID' }), 1), 'VOID');
    assert.equal(classifyRefusal(ticket({ status: 'USED' }), 1), 'ALREADY_USED');
    assert.equal(classifyRefusal(ticket({ orderStatus: 'NEEDS_REVIEW' }), 1), 'VOID');
    assert.equal(classifyRefusal(ticket({ status: 'USED', orderStatus: 'REFUNDED' }), 1), 'VOID');
    assert.equal(classifyRefusal(ticket({ sessionStatus: 'CANCELLED' }), 1), 'VOID');
    assert.equal(classifyRefusal(ticket({ orderStatus: 'PARTIALLY_REFUNDED', status: 'USED' }), 1), 'ALREADY_USED');
});

test('a valid ticket is admitted once and shows the seat and buyer', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    const { orderNumber, tokens } = await buyTickets(sessionId, [seatIds[0], seatIds[1]]);

    const first = await scan(sessionId, tokens[0]);
    assert.equal(first.result, 'OK');
    assert.deepEqual([first.ticket?.orderNumber, first.ticket?.buyerName, first.ticket?.seat.rowLabel, first.ticket?.seat.seatLabel], [orderNumber, 'Anna de Vries', '1', '1']);
    assert.ok(first.ticket?.usedAt);

    const second = await scan(sessionId, tokens[0]);
    assert.equal(second.result, 'ALREADY_USED');
    assert.equal(second.ticket?.usedAt?.getTime(), first.ticket?.usedAt?.getTime());
    assert.deepEqual(await getCheckInStats(prisma, sessionId), { total: 2, used: 1 });
});

test('twenty simultaneous scans of one ticket admit exactly one', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    const { tokens } = await buyTickets(sessionId, [seatIds[0]]);

    const outcomes = await Promise.all(Array.from({ length: 20 }, () => scan(sessionId, tokens[0])));

    const results = outcomes.map((outcome) => outcome.result);
    assert.equal(results.filter((result) => result === 'OK').length, 1);
    assert.equal(results.filter((result) => result === 'ALREADY_USED').length, 19);
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { sessionId } });
    assert.equal(await prisma.ticketCheckInAttempt.count({ where: { ticketId: ticket.id } }), 20);
    assert.equal(await prisma.ticketCheckInAttempt.count({ where: { ticketId: ticket.id, result: 'OK' } }), 1);
});

test('a ticket is admitted by its short code typed by hand', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    await buyTickets(sessionId, [seatIds[0]]);
    const { shortCode } = await prisma.ticket.findFirstOrThrow({ where: { sessionId } });

    assert.equal((await scan(sessionId, ` ${shortCode.toLowerCase()} `)).result, 'OK');
});

test('a ticket for another session, a void ticket and an unknown code are refused without leaking data', { skip }, async () => {
    const mine = await createSessionWithSeats();
    const other = await createSessionWithSeats();
    const { tokens } = await buyTickets(other.sessionId, [other.seatIds[0], other.seatIds[1]]);

    const wrongSession = await scan(mine.sessionId, tokens[0]);
    assert.deepEqual(wrongSession, { result: 'WRONG_SESSION', ticket: null });
    assert.equal((await prisma.ticket.findFirstOrThrow({ where: { codeHash: hashTicketToken(tokens[0]) } })).status, 'VALID');

    await prisma.ticket.updateMany({ where: { codeHash: hashTicketToken(tokens[1]) }, data: { status: 'VOID', voidedAt: new Date() } });
    assert.equal((await scan(other.sessionId, tokens[1])).result, 'VOID');
    assert.deepEqual(await scan(mine.sessionId, 'v1.not-a-real-ticket-token'), { result: 'NOT_FOUND', ticket: null });

    const attempts = await prisma.ticketCheckInAttempt.findMany({ where: { sessionId: mine.sessionId }, orderBy: { id: 'asc' } });
    assert.deepEqual(attempts.map((attempt) => [attempt.result, attempt.ticketId === null, attempt.scannedById]), [
        ['WRONG_SESSION', false, SCANNER], ['NOT_FOUND', true, SCANNER],
    ]);
    assert.deepEqual(await getCheckInStats(prisma, other.sessionId), { total: 1, used: 0 });
});

test('an admission is undone once, with an audit record, and the ticket works again', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    const { tokens } = await buyTickets(sessionId, [seatIds[0]]);
    const admitted = await scan(sessionId, tokens[0]);
    const ticketId = admitted.ticket?.id ?? 0;

    assert.equal(await undoCheckIn(deps, { ticketId, actorId: 3 }), true);
    assert.equal(await undoCheckIn(deps, { ticketId, actorId: 3 }), false);

    const audit = await prisma.ticketAuditLog.findMany({ where: { entityType: 'ticket', entityId: ticketId } });
    assert.deepEqual(audit.map((entry) => [entry.action, entry.actorId]), [['CHECK_IN_UNDONE', 3]]);
    assert.equal((await scan(sessionId, tokens[0])).result, 'OK');
    assert.equal(await undoCheckIn(deps, { ticketId: 999_999_999, actorId: 3 }), false);
});

test('stats are empty for a session without tickets, missing for an unknown one; failed scans do not block deleting a session', { skip }, async () => {
    const { sessionId } = await createSessionWithSeats();
    assert.deepEqual(await getCheckInStats(prisma, sessionId), { total: 0, used: 0 });
    assert.equal(await getCheckInStats(prisma, 999_999_999), null);

    await scan(sessionId, 'v1.nothing');
    assert.deepEqual(await deleteSession(prisma, sessionId), { kind: 'ok' });
    assert.equal(await prisma.ticketCheckInAttempt.count({ where: { sessionId } }), 0);
});

test('a ticket of an order that is no longer paid is refused at the door', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    const { orderNumber, tokens } = await buyTickets(sessionId, [seatIds[0]]);
    await prisma.ticketOrder.update({ where: { number: orderNumber }, data: { status: 'NEEDS_REVIEW', reviewReason: 'CHARGEBACK' } });

    const outcome = await scan(sessionId, tokens[0]);

    assert.equal(outcome.result, 'VOID');
    assert.equal((await prisma.ticket.findFirstOrThrow({ where: { sessionId } })).status, 'VALID');
    assert.equal(await prisma.ticketCheckInAttempt.count({ where: { sessionId, result: 'VOID' } }), 1);
});

test('a scan for a session that does not exist is an error, not a logged refusal', { skip }, async () => {
    const before = await prisma.ticketCheckInAttempt.count();
    assert.deepEqual(await scan(999_999_999, 'v1.anything-at-all'), { result: 'SESSION_NOT_FOUND', ticket: null });
    assert.equal(await prisma.ticketCheckInAttempt.count(), before);
});

test('nobody is admitted to a cancelled session, even with a valid paid ticket', { skip }, async () => {
    const { sessionId, seatIds } = await createSessionWithSeats();
    const { tokens } = await buyTickets(sessionId, [seatIds[0]]);
    assert.equal(await changeSessionStatus(prisma, sessionId, 'CANCELLED'), true);

    assert.equal((await scan(sessionId, tokens[0])).result, 'VOID');

    assert.equal((await prisma.ticket.findFirstOrThrow({ where: { sessionId } })).status, 'VALID');
    assert.equal(await changeSessionStatus(prisma, sessionId, 'ON_SALE'), false);
});
