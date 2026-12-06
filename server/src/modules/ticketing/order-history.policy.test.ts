import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderHistory, parseOrderQuery, type OrderHistorySource } from './order-history.policy';

const at = (time: string) => new Date(`2026-12-01T${time}:00Z`);

const source = (overrides: Partial<OrderHistorySource> = {}): OrderHistorySource => ({
    createdAt: at('10:00'), paidAt: null, cancelledAt: null, payments: [], deliveries: [], refunds: [], tickets: [], undoneCheckIns: [], ...overrides,
});

const kinds = (history: ReturnType<typeof buildOrderHistory>) => history.map((event) => event.kind);

test('an order that was only placed has one event', () => {
    assert.deepEqual(buildOrderHistory(source()), [{ at: at('10:00'), kind: 'ORDER_CREATED' }]);
});

test('a paid order tells its story from placing to the door, oldest first', () => {
    const history = buildOrderHistory(source({
        paidAt: at('10:05'),
        payments: [{ createdAt: at('10:01'), molliePaymentId: 'tr_abc12345' }],
        deliveries: [{ type: 'TICKETS', status: 'SENT', createdAt: at('10:05'), sentAt: at('10:06'), lastError: null }],
        tickets: [{ shortCode: '1A0795DE', usedAt: at('19:40') }, { shortCode: '2B0795DE', usedAt: null }],
    }));

    assert.deepEqual(kinds(history), ['ORDER_CREATED', 'PAYMENT_STARTED', 'PAID', 'EMAIL_SENT', 'CHECKED_IN']);
    assert.equal(history[1].paymentId, 'tr_abc12345');
    assert.deepEqual([history[3].emailType, history[4].ticketCode], ['TICKETS', '1A0795DE']);
});

test('an email is shown in its present state: waiting, sent or failed with the error', () => {
    const delivery: OrderHistorySource['deliveries'][number] = { type: 'RESEND', status: 'PENDING', createdAt: at('11:00'), sentAt: null, lastError: null };
    const history = buildOrderHistory(source({
        deliveries: [delivery, { ...delivery, status: 'FAILED', lastError: 'Mailbox full' }],
    }));

    assert.deepEqual(kinds(history), ['ORDER_CREATED', 'EMAIL_QUEUED', 'EMAIL_FAILED']);
    assert.equal(history[2].error, 'Mailbox full');
});

test('a refund is requested and then completed; an unconfirmed one says the money was not returned', () => {
    const refund = { amountCents: 2500, reason: 'Guest cannot come', createdAt: at('12:00') };
    const history = buildOrderHistory(source({
        refunds: [{ ...refund, status: 'COMPLETED', completedAt: at('12:01') }, { ...refund, status: 'FAILED', createdAt: at('13:00'), completedAt: null }],
    }));

    assert.deepEqual(kinds(history), ['ORDER_CREATED', 'REFUND_REQUESTED', 'REFUND_COMPLETED', 'REFUND_FAILED']);
    assert.deepEqual([history[2].amountCents, history[2].reason], [2500, 'Guest cannot come']);
});

test('an undone check-in and a cancellation appear at their own time', () => {
    const history = buildOrderHistory(source({
        cancelledAt: at('09:00'), undoneCheckIns: [{ createdAt: at('19:45'), shortCode: '1A0795DE' }],
    }));

    assert.deepEqual(kinds(history), ['CANCELLED', 'ORDER_CREATED', 'CHECK_IN_UNDONE']);
});

test('events of the same moment keep the order of cause and effect', () => {
    const history = buildOrderHistory(source({
        paidAt: at('10:00'), payments: [{ createdAt: at('10:00'), molliePaymentId: null }],
    }));

    assert.deepEqual(kinds(history), ['ORDER_CREATED', 'PAID', 'PAYMENT_STARTED']);
});

test('a search needs at least three characters and ignores stray spaces', () => {
    assert.equal(parseOrderQuery('  anna   de vries '), 'anna de vries');
    assert.equal(parseOrderQuery('T-7'), 'T-7');
    assert.equal(parseOrderQuery('an'), null);
    assert.equal(parseOrderQuery('   '), null);
    assert.equal(parseOrderQuery(undefined), null);
    assert.equal(parseOrderQuery(['anna']), null);
    assert.equal(parseOrderQuery('x'.repeat(101)), null);
});
