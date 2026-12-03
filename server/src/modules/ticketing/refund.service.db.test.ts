import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { Jimp } from 'jimp';
import { collectAlertCounts } from './alerts.service';
import { countAttention, listAttention } from './attention.service';
import { checkInTicket } from './checkin.service';
import { deleteEvent } from './event-manage.service';
import { createEvent, createSession, listEvents, publishSession } from './event.service';
import { createPrismaHoldRepository } from './hold.repository';
import { createHold } from './hold.service';
import { getOrderCard, searchOrders } from './order-admin.service';
import { createOrder } from './order.service';
import { fakeGateway, settleFakePayment } from './payment.fake-gateway';
import { expirePendingOrder } from './payment.repository';
import { startPayment, syncPayment } from './payment.service';
import type { PaymentConfig, TicketPaymentGateway } from './payment.types';
import { requestRefund, retryRefund } from './refund.service';
import { setSeatsBlocked } from './seat-block.service';
import { buildTicketPreview } from './ticket-design.service';
import { removeEventTicketImage, saveEventTicketImage, TICKET_IMAGES_DIR } from './ticket-image.service';
import { exportSessionBuyers, getSessionSalesReport } from './sales-report.service';
import { getPaidTicketBundle } from './ticket.service';
import { createSeatMap, createVenue, getSeatMap, publishSeatMap } from './venue.service';

// Возвраты на реальной MySQL: деньги, места и билеты меняются согласованно, повтор безопасен.

const databaseUrl = process.env.TICKETING_TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TICKETING_TEST_DATABASE_URL is not set';
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl ?? 'mysql://unused' } } });
const TOKEN_SECRET = 'r'.repeat(32);
const ticketTokens = { secret: 't'.repeat(32), version: 1 };
const config: PaymentConfig = { mode: 'TEST', returnUrl: 'https://tickets.example.test/return', webhookUrl: 'https://tickets.example.test/webhook' };
const MANAGER = 5;
const deps = { prisma, gateway: fakeGateway };

const paymentDeps = { prisma, gateway: fakeGateway, config, ticketTokens };

// Заказ на три места из четырёх с начатым, но ещё не оплаченным платежом.
const placeOrder = async () => {
    const venue = await createVenue(prisma, { name: `Refund venue ${randomUUID()}` });
    const created = await createSeatMap(prisma, venue.id, { name: 'Hall', blocks: [{ categoryName: 'Standard', rows: 1, seatsPerRow: 4 }] });
    const seatMapId = created.kind === 'created' ? created.seatMapId : 0;
    await publishSeatMap(prisma, seatMapId);
    const seatMap = await getSeatMap(prisma, seatMapId);
    const event = await createEvent(prisma, { title: 'Refund concert' });
    const session = await createSession(prisma, event.id, {
        seatMapId, startsAt: new Date(Date.now() + 86_400_000).toISOString(), prices: [{ categoryId: seatMap?.categories[0].id ?? 0, priceCents: 2500 }],
    });
    const sessionId = session.kind === 'created' ? session.sessionId : 0;
    await publishSession(prisma, sessionId);
    const seatIds = (seatMap?.seats ?? []).slice(0, 3).map((seat) => seat.id);
    const hold = await createHold({ repository: createPrismaHoldRepository(prisma), tokenSecret: TOKEN_SECRET }, { sessionId, seatIds });
    const order = await createOrder({ prisma, tokenSecret: TOKEN_SECRET, settings: { feeCents: 150 } }, {
        holdToken: hold.kind === 'held' ? hold.holdToken : '', buyer: { name: 'Anna de Vries', email: 'anna@example.com', locale: 'nl' },
    });
    if (!('order' in order)) throw new Error('order was rejected');
    await startPayment(paymentDeps, order.order.id);
    const payment = await prisma.ticketPayment.findFirstOrThrow({ where: { orderId: order.order.id } });
    return { orderId: order.order.id, sessionId, seatIds, accessToken: order.accessToken, molliePaymentId: payment.molliePaymentId ?? '' };
};

const payOrder = async (molliePaymentId: string) => {
    settleFakePayment(molliePaymentId, 'paid');
    await syncPayment(paymentDeps, molliePaymentId, 'WEBHOOK');
};

const buyThreeSeats = async () => {
    const { orderId, sessionId, accessToken, molliePaymentId } = await placeOrder();
    await payOrder(molliePaymentId);
    const items = await prisma.ticketOrderItem.findMany({ where: { orderId }, orderBy: { seatId: 'asc' }, include: { ticket: true } });
    return { orderId, sessionId, accessToken, items };
};

// Заказ истёк, одно из его мест занял другой покупатель, и только потом пришла оплата.
const payAfterSeatWasTaken = async () => {
    const { orderId, sessionId, seatIds, molliePaymentId } = await placeOrder();
    const later = new Date(Date.now() + 2 * 3_600_000);
    assert.equal(await expirePendingOrder(prisma, { orderId, now: later, hardDeadlineAt: later }), true);
    const taken = await createHold({ repository: createPrismaHoldRepository(prisma), tokenSecret: TOKEN_SECRET }, { sessionId, seatIds: [seatIds[0]] });
    assert.equal(taken.kind, 'held');
    await payOrder(molliePaymentId);
    return { orderId, sessionId };
};

const orderState = async (orderId: number) => {
    const order = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { orderBy: { seatId: 'asc' }, include: { ticket: true } } } });
    return {
        status: order.status,
        refundedCents: order.refundedCents,
        items: order.items.map((item) => item.status),
        tickets: order.items.map((item) => item.ticket?.status),
    };
};

const seatStatuses = async (sessionId: number) => (
    (await prisma.ticketSessionSeat.findMany({ where: { sessionId }, orderBy: { seatId: 'asc' } })).map((seat) => seat.status)
);

test.after(async () => { await prisma.$disconnect(); });

test('refunding one seat returns its price, voids its ticket and frees the seat', { skip }, async () => {
    const { orderId, sessionId, accessToken, items } = await buyThreeSeats();

    const outcome = await requestRefund(deps, { orderId, itemIds: [items[1].id], reason: 'Guest cannot come', actorId: MANAGER });

    assert.equal(outcome.kind, 'completed');
    assert.equal('amountCents' in outcome && outcome.amountCents, 2500);
    assert.deepEqual(await orderState(orderId), {
        status: 'PARTIALLY_REFUNDED', refundedCents: 2500, items: ['ACTIVE', 'REFUNDED', 'ACTIVE'], tickets: ['VALID', 'VOID', 'VALID'],
    });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'AVAILABLE', 'SOLD', 'AVAILABLE']);
    const refund = await prisma.ticketRefund.findFirstOrThrow({ where: { orderId } });
    assert.deepEqual([refund.status, refund.createdById, refund.reason, Boolean(refund.mollieRefundId)], ['COMPLETED', MANAGER, 'Guest cannot come', true]);
    assert.equal(await prisma.ticketAuditLog.count({ where: { entityType: 'order', entityId: orderId, action: 'REFUNDED' } }), 1);

    // Оставшиеся билеты по-прежнему доступны покупателю и действуют на входе; возвращённый — нет.
    const bundle = await getPaidTicketBundle({ prisma, tokens: ticketTokens }, accessToken);
    assert.equal(bundle?.tickets.length, 2);
    assert.equal((await checkInTicket({ prisma }, { sessionId, code: items[1].ticket?.shortCode ?? '', actorId: 1 })).result, 'VOID');
    assert.equal((await checkInTicket({ prisma }, { sessionId, code: items[0].ticket?.shortCode ?? '', actorId: 1 })).result, 'OK');
});

test('refunding the rest returns everything that was paid, fee included, and never more', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    await requestRefund(deps, { orderId, itemIds: [items[0].id], reason: 'First part', actorId: MANAGER });

    const rest = await requestRefund(deps, { orderId, itemIds: [], reason: 'Session cancelled', actorId: MANAGER });

    assert.equal('amountCents' in rest && rest.amountCents, 5150);
    assert.deepEqual(await orderState(orderId), {
        status: 'REFUNDED', refundedCents: 7650, items: ['REFUNDED', 'REFUNDED', 'REFUNDED'], tickets: ['VOID', 'VOID', 'VOID'],
    });
    assert.deepEqual(await seatStatuses(sessionId), ['AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE']);
    assert.deepEqual(await requestRefund(deps, { orderId, itemIds: [], reason: 'Again', actorId: MANAGER }), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
});

test('a ticket that was used at the door cannot be refunded', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    await checkInTicket({ prisma }, { sessionId, code: items[0].ticket?.shortCode ?? '', actorId: 1 });

    assert.deepEqual(await requestRefund(deps, { orderId, itemIds: [items[0].id], reason: 'Wants money back', actorId: MANAGER }), { kind: 'rejected', reason: 'TICKET_USED' });
    assert.deepEqual(await requestRefund(deps, { orderId, itemIds: [], reason: 'Whole order', actorId: MANAGER }), { kind: 'rejected', reason: 'TICKET_USED' });

    assert.deepEqual(await orderState(orderId), { status: 'PAID', refundedCents: 0, items: ['ACTIVE', 'ACTIVE', 'ACTIVE'], tickets: ['USED', 'VALID', 'VALID'] });
    assert.equal(await prisma.ticketRefund.count({ where: { orderId } }), 0);
    assert.equal((await requestRefund(deps, { orderId, itemIds: [items[1].id, items[2].id], reason: 'The other two', actorId: MANAGER })).kind, 'completed');
});

test('when the provider fails the ticket is already void, money is not counted, and a retry completes once', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    let calls = 0;
    const keys: string[] = [];
    const flaky: TicketPaymentGateway = {
        ...fakeGateway,
        async refundPayment(params) {
            calls += 1;
            keys.push(params.refundKey);
            if (calls === 1) throw new Error('Mollie is unreachable');
            if (!fakeGateway.refundPayment) throw new Error('fake gateway has no refunds');
            return fakeGateway.refundPayment(params);
        },
    };

    const failed = await requestRefund({ prisma, gateway: flaky }, { orderId, itemIds: [items[2].id], reason: 'Double booking', actorId: MANAGER });
    assert.equal(failed.kind, 'failed');
    const refundId = 'refundId' in failed ? failed.refundId : 0;
    assert.deepEqual(await orderState(orderId), { status: 'PAID', refundedCents: 0, items: ['ACTIVE', 'ACTIVE', 'REFUNDED'], tickets: ['VALID', 'VALID', 'VOID'] });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'SOLD', 'SOLD', 'AVAILABLE']);
    const stored = await prisma.ticketRefund.findUniqueOrThrow({ where: { id: refundId } });
    assert.deepEqual([stored.status, stored.lastError], ['FAILED', 'Mollie is unreachable']);

    assert.equal((await retryRefund({ prisma, gateway: flaky }, refundId)).kind, 'completed');
    assert.equal((await retryRefund({ prisma, gateway: flaky }, refundId)).kind, 'completed');

    assert.equal(calls, 2);
    assert.equal(keys[0], keys[1]);
    assert.deepEqual(await orderState(orderId), { status: 'PARTIALLY_REFUNDED', refundedCents: 2500, items: ['ACTIVE', 'ACTIVE', 'REFUNDED'], tickets: ['VALID', 'VALID', 'VOID'] });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'SOLD', 'AVAILABLE', 'AVAILABLE']);
});

test('two managers refunding the same seat at once return the money once', { skip }, async () => {
    const { orderId, items } = await buyThreeSeats();
    const input = { orderId, itemIds: [items[0].id], reason: 'Same request', actorId: MANAGER };

    const outcomes = await Promise.all([requestRefund(deps, input), requestRefund(deps, input)]);

    assert.deepEqual(outcomes.map((outcome) => outcome.kind).sort(), ['completed', 'rejected']);
    assert.equal((await orderState(orderId)).refundedCents, 2500);
    assert.equal(await prisma.ticketRefund.count({ where: { orderId, status: 'COMPLETED' } }), 1);
});

test('unknown orders and refunds are reported as such', { skip }, async () => {
    assert.deepEqual(await requestRefund(deps, { orderId: 999_999_999, itemIds: [], reason: 'Nothing', actorId: MANAGER }), { kind: 'rejected', reason: 'ORDER_NOT_FOUND' });
    assert.deepEqual(await retryRefund(deps, 999_999_999), { kind: 'rejected', reason: 'REFUND_NOT_FOUND' });
});

test('a ticket used between the refund request and its write is not refunded', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    // Проход и возврат одновременно: какой бы запрос ни успел первым, билет не может оказаться
    // и использованным, и возвращённым.
    const [admission, refund] = await Promise.all([
        checkInTicket({ prisma }, { sessionId, code: items[0].ticket?.shortCode ?? '', actorId: 1 }),
        requestRefund(deps, { orderId, itemIds: [items[0].id], reason: 'Race with the door', actorId: MANAGER }),
    ]);

    const state = await orderState(orderId);
    const admitted = admission.result === 'OK';
    const refunded = refund.kind === 'completed';
    assert.notEqual(admitted, refunded);
    assert.deepEqual([state.tickets[0], state.items[0], state.refundedCents], admitted ? ['USED', 'ACTIVE', 0] : ['VOID', 'REFUNDED', 2500]);
});

test('a late payment for seats taken meanwhile is listed for attention and returned in full', { skip }, async () => {
    const { orderId, sessionId } = await payAfterSeatWasTaken();
    const seatsBefore = await seatStatuses(sessionId);
    assert.deepEqual(seatsBefore, ['HELD', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE']);
    const listed = (await listAttention(prisma, new Date())).orders.find((order) => order.id === orderId);
    assert.deepEqual([listed?.reviewReason, listed?.refundable, listed?.payments[0].status], ['LATE_PAYMENT', true, 'paid']);
    const countBefore = await countAttention(prisma, new Date());

    const items = await prisma.ticketOrderItem.findMany({ where: { orderId } });
    assert.deepEqual(await requestRefund(deps, { orderId, itemIds: [items[0].id], reason: 'Part only', actorId: MANAGER }),
        { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    const outcome = await requestRefund(deps, { orderId, itemIds: [], reason: 'Seats were sold to someone else', actorId: MANAGER });

    assert.equal(outcome.kind, 'completed');
    assert.equal('amountCents' in outcome && outcome.amountCents, 7650);
    assert.deepEqual(await orderState(orderId), {
        status: 'REFUNDED', refundedCents: 7650, items: ['REFUNDED', 'REFUNDED', 'REFUNDED'], tickets: [undefined, undefined, undefined],
    });
    // Места этому заказу не принадлежали: чужое удержание и свободные места не тронуты.
    assert.deepEqual(await seatStatuses(sessionId), seatsBefore);
    assert.equal((await listAttention(prisma, new Date())).orders.some((order) => order.id === orderId), false);
    assert.equal(await countAttention(prisma, new Date()), countBefore - 1);
});

test('a refund the provider did not confirm stays listed for attention until it is retried', { skip }, async () => {
    const { orderId } = await buyThreeSeats();
    const failing: TicketPaymentGateway = { ...fakeGateway, refundPayment: async () => { throw new Error('Mollie is unavailable'); } };

    const failed = await requestRefund({ prisma, gateway: failing }, { orderId, itemIds: [], reason: 'Session cancelled', actorId: MANAGER });

    assert.equal(failed.kind, 'failed');
    const stuck = (await listAttention(prisma, new Date())).refunds.find((refund) => refund.order.id === orderId);
    assert.deepEqual([stuck?.status, stuck?.amountCents, stuck?.lastError], ['FAILED', 7650, 'Mollie is unavailable']);

    await retryRefund(deps, stuck?.id ?? 0);
    assert.equal((await listAttention(prisma, new Date())).refunds.some((refund) => refund.order.id === orderId), false);
});

// Поиск и карточка заказа проверяются здесь же: им нужен оплаченный заказ с возвратом и проходом.

test('staff find an order by its number, buyer or ticket code', { skip }, async () => {
    const { orderId, items } = await buyThreeSeats();
    const order = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId } });
    const found = async (query: string) => (await searchOrders(prisma, query)).some((candidate) => candidate.id === orderId);

    assert.equal(await found(order.number.toLowerCase()), true);
    assert.equal(await found(order.number.slice(2, 8)), true);
    assert.equal(await found('ANNA@example'), true);
    assert.equal(await found('de vries'), true);
    assert.equal(await found((items[0].ticket?.shortCode ?? '').toLowerCase()), true);
    assert.equal(await found(`no-such-order-${randomUUID()}`), false);

    const [listed] = (await searchOrders(prisma, order.number));
    assert.equal(listed.session.event.title, 'Refund concert');
    assert.equal(listed.items.length, 3);
});

test('an order card tells the whole story of the order without ticket secrets', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    await requestRefund(deps, { orderId, itemIds: [items[1].id], reason: 'Guest cannot come', actorId: MANAGER });
    await checkInTicket({ prisma }, { sessionId, code: items[0].ticket?.shortCode ?? '', actorId: 1 });

    const card = await getOrderCard(prisma, orderId);

    assert.deepEqual([card?.order.status, card?.order.subtotalCents, card?.order.feeCents, card?.order.payments[0].status],
        ['PARTIALLY_REFUNDED', 7500, 150, 'paid']);
    const kinds = (card?.history ?? []).map((event) => event.kind);
    for (const kind of ['ORDER_CREATED', 'PAYMENT_STARTED', 'PAID', 'REFUND_REQUESTED', 'REFUND_COMPLETED', 'CHECKED_IN']) {
        assert.equal(kinds.includes(kind as typeof kinds[number]), true, kind);
    }
    assert.equal(kinds[0], 'ORDER_CREATED');
    assert.equal(kinds.some((kind) => kind.startsWith('EMAIL_')), true);
    const serialized = JSON.stringify(card);
    for (const secret of ['accessTokenHash', 'codeHash', 'tokenNonce', 'refundKey']) assert.equal(serialized.includes(secret), false, secret);
    assert.equal(await getOrderCard(prisma, 2_000_000_000), null);
});

test('the sales report of a session counts seats, revenue and refunds; the buyers file lists every seat', { skip }, async () => {
    const { orderId, sessionId, items } = await buyThreeSeats();
    await requestRefund(deps, { orderId, itemIds: [items[2].id], reason: 'Guest cannot come', actorId: MANAGER });

    const report = await getSessionSalesReport(prisma, sessionId);

    assert.deepEqual(report?.seats, { AVAILABLE: 2, HELD: 0, SOLD: 2, BLOCKED: 0 });
    assert.deepEqual(report?.categories, [{ name: 'Standard', tickets: 2, revenueCents: 5000, refundedTickets: 1, refundedCents: 2500 }]);
    assert.deepEqual(report?.totals, { orders: 1, tickets: 2, refundedTickets: 1, paidCents: 7650, feeCents: 150, refundedCents: 2500, netCents: 5150 });
    assert.equal(report?.session.event.title, 'Refund concert');

    const exported = await exportSessionBuyers(prisma, sessionId);
    assert.match(exported?.fileName ?? '', /^buyers-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.csv$/);
    const rows = (exported?.csv ?? '').split('\r\n');
    assert.equal(rows.length, 4);
    assert.equal(rows[1].includes('"Anna de Vries","anna@example.com"'), true);
    assert.equal(rows[3].includes('"REFUNDED"') && rows[3].includes('"VOID"'), true);
    assert.equal(await getSessionSalesReport(prisma, 2_000_000_000), null);
    assert.equal(await exportSessionBuyers(prisma, 2_000_000_000), null);
});

test('a manager blocks free seats with a reason and puts them back on sale; sold seats are never touched', { skip }, async () => {
    const { sessionId, items } = await buyThreeSeats();
    const seats = await prisma.ticketSessionSeat.findMany({ where: { sessionId }, orderBy: { seatId: 'asc' } });
    const freeSeatId = seats[3].seatId;
    const block = (seatIds: number[], blocked: boolean) => setSeatsBlocked(prisma, { sessionId, seatIds, blocked, reason: 'Guests of the organiser', actorId: MANAGER });

    assert.deepEqual(await block([freeSeatId, freeSeatId], true), { kind: 'done', seats: 1 });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'SOLD', 'SOLD', 'BLOCKED']);
    const blockedSeat = await prisma.ticketSessionSeat.findUniqueOrThrow({ where: { sessionId_seatId: { sessionId, seatId: freeSeatId } } });
    assert.deepEqual([blockedSeat.blockReason, blockedSeat.version], ['Guests of the organiser', seats[3].version + 1]);
    // Заблокированное место нельзя удержать с витрины.
    const held = await createHold({ repository: createPrismaHoldRepository(prisma), tokenSecret: TOKEN_SECRET }, { sessionId, seatIds: [freeSeatId] });
    assert.notEqual(held.kind, 'held');

    // Проданное место вместе со свободным: не меняется ничего.
    assert.deepEqual(await block([freeSeatId], true), { kind: 'rejected', reason: 'SEAT_NOT_FREE' });
    assert.deepEqual(await block([seats[0].seatId], true), { kind: 'rejected', reason: 'SEAT_NOT_FREE' });
    assert.deepEqual(await block([freeSeatId, seats[0].seatId], false), { kind: 'rejected', reason: 'SEAT_NOT_BLOCKED' });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'SOLD', 'SOLD', 'BLOCKED']);

    assert.deepEqual(await block([freeSeatId], false), { kind: 'done', seats: 1 });
    assert.deepEqual(await seatStatuses(sessionId), ['SOLD', 'SOLD', 'SOLD', 'AVAILABLE']);
    const audit = await prisma.ticketAuditLog.findMany({ where: { entityType: 'session', entityId: sessionId }, orderBy: { id: 'asc' } });
    assert.deepEqual(audit.map((entry) => [entry.action, entry.actorId]), [['SEATS_BLOCKED', MANAGER], ['SEATS_UNBLOCKED', MANAGER]]);
    assert.deepEqual(await setSeatsBlocked(prisma, { sessionId: 2_000_000_000, seatIds: [1], blocked: true, reason: 'No session', actorId: MANAGER }),
        { kind: 'rejected', reason: 'SESSION_NOT_FOUND' });
    assert.equal(items.length, 3);
});

test('a late payment already returned in the Mollie dashboard is not returned again from the CRM', { skip }, async () => {
    const { orderId } = await payAfterSeatWasTaken();
    await prisma.ticketPayment.updateMany({ where: { orderId }, data: { refundedCents: 7650 } });

    const listed = (await listAttention(prisma, new Date())).orders.find((order) => order.id === orderId);
    assert.deepEqual([listed?.refundable, listed?.payments[0].refundedCents], [false, 7650]);
    assert.deepEqual(await requestRefund(deps, { orderId, itemIds: [], reason: 'Seats were sold to someone else', actorId: MANAGER }),
        { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    assert.equal(await prisma.ticketRefund.count({ where: { orderId } }), 0);
    assert.deepEqual((await orderState(orderId)).items, ['ACTIVE', 'ACTIVE', 'ACTIVE']);
});

test('the staff alert counts what needs a human: orders under review, unconfirmed refunds, paid orders without tickets', { skip }, async () => {
    // Оба среза считаются на один и тот же момент: иначе заказы последних двух минут из
    // соседних тестов и прошлых запусков попадают только в один из них.
    const later = new Date(Date.now() + 10 * 60_000);
    const before = await collectAlertCounts(prisma, later);
    await payAfterSeatWasTaken();
    const { orderId, items } = await buyThreeSeats();
    const failing: TicketPaymentGateway = { ...fakeGateway, refundPayment: async () => { throw new Error('Mollie is unavailable'); } };
    await requestRefund({ prisma, gateway: failing }, { orderId, itemIds: [items[0].id], reason: 'Guest cannot come', actorId: MANAGER });
    // Билет пропал у оплаченного места — так выглядит сбой выпуска билетов.
    const { orderId: brokenOrderId, items: brokenItems } = await buyThreeSeats();
    await prisma.ticket.delete({ where: { orderItemId: brokenItems[0].id } });

    const after = await collectAlertCounts(prisma, later);

    assert.equal(after.needsReview, before.needsReview + 1);
    assert.equal(after.stuckRefunds >= before.stuckRefunds + 1, true);
    assert.equal(after.paidWithoutTickets, before.paidWithoutTickets + 1);
    assert.equal(after.orphanHeldSeats, before.orphanHeldSeats);
    // Только что оплаченный заказ без билетов ещё не сигнал: билеты могут выпускаться прямо сейчас.
    assert.equal((await collectAlertCounts(prisma, new Date())).paidWithoutTickets < after.paidWithoutTickets, true);
    assert.equal(brokenOrderId > 0, true);
});

// Дизайн билета события: картинка привязана к событию и попадает в уже купленные билеты.

const squarePicture = () => new Jimp({ width: 800, height: 800, color: 0xd6336cff }).getBuffer('image/png');

const eventIdOfOrder = async (orderId: number) => (
    (await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId }, select: { session: { select: { eventId: true } } } })).session.eventId
);

test('an event picture is stored once, reaches tickets already sold and is replaced or removed cleanly', { skip }, async () => {
    const { orderId, accessToken } = await buyThreeSeats();
    const eventId = await eventIdOfOrder(orderId);
    const bundle = () => getPaidTicketBundle({ prisma, tokens: ticketTokens }, accessToken);
    const hasPicture = async () => (await listEvents(prisma)).find((event) => event.id === eventId)?.hasTicketImage;

    assert.deepEqual([(await bundle())?.buyerName, (await bundle())?.ticketImagePath, await hasPicture()], ['Anna de Vries', null, false]);
    assert.deepEqual(await saveEventTicketImage(prisma, eventId, Buffer.from('not a picture')), { kind: 'rejected', reason: 'NOT_AN_IMAGE' });
    assert.deepEqual(await saveEventTicketImage(prisma, eventId, await squarePicture()), { kind: 'saved' });

    const first = (await bundle())?.ticketImagePath ?? '';
    assert.equal(first.startsWith(TICKET_IMAGES_DIR) && fs.existsSync(first), true);
    assert.equal(await hasPicture(), true);
    assert.equal(JSON.stringify(await listEvents(prisma)).includes('ticketImageFile'), false);
    assert.equal((await buildTicketPreview(prisma, eventId))?.ticketImagePath, first);

    // Замена: событие смотрит на новый файл, старый удалён.
    await saveEventTicketImage(prisma, eventId, await squarePicture());
    const second = (await bundle())?.ticketImagePath ?? '';
    assert.deepEqual([second !== first, fs.existsSync(first), fs.existsSync(second)], [true, false, true]);

    assert.equal(await removeEventTicketImage(prisma, eventId), true);
    assert.deepEqual([(await bundle())?.ticketImagePath, fs.existsSync(second), await hasPicture()], [null, false, false]);
    assert.equal(await removeEventTicketImage(prisma, 2_000_000_000), false);
    assert.deepEqual(await saveEventTicketImage(prisma, 2_000_000_000, await squarePicture()), { kind: 'rejected', reason: 'EVENT_NOT_FOUND' });
});

test('deleting an event removes its ticket picture; an event that cannot be deleted keeps it', { skip }, async () => {
    const empty = await createEvent(prisma, { title: 'Picture only' });
    await saveEventTicketImage(prisma, empty.id, await squarePicture());
    const emptyPicture = (await buildTicketPreview(prisma, empty.id))?.ticketImagePath ?? '';
    assert.equal(fs.existsSync(emptyPicture), true);

    assert.deepEqual(await deleteEvent(prisma, empty.id), { kind: 'ok' });
    assert.equal(fs.existsSync(emptyPicture), false);

    const { orderId } = await buyThreeSeats();
    const soldEventId = await eventIdOfOrder(orderId);
    await saveEventTicketImage(prisma, soldEventId, await squarePicture());
    const soldPicture = (await buildTicketPreview(prisma, soldEventId))?.ticketImagePath ?? '';

    assert.deepEqual(await deleteEvent(prisma, soldEventId), { kind: 'rejected', reason: 'HAS_ORDERS' });
    assert.equal(fs.existsSync(soldPicture), true);
    await removeEventTicketImage(prisma, soldEventId);
});
