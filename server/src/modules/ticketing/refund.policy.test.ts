import assert from 'node:assert/strict';
import test from 'node:test';
import { orderStatusAfterRefund, planRefund, type RefundableOrder } from './refund.policy';

const item = (id: number, overrides: object = {}) => ({ id, status: 'ACTIVE', priceCents: 2500, ticketStatus: 'VALID', ...overrides });

const order = (overrides: Partial<RefundableOrder> = {}): RefundableOrder => ({
    status: 'PAID', totalCents: 7650, refundedCents: 0, unsettledCents: 0, items: [item(1), item(2), item(3)], ...overrides,
});

test('the whole order returns everything that was paid, service fee included', () => {
    assert.deepEqual(planRefund(order(), []), { kind: 'ok', itemIds: [1, 2, 3], amountCents: 7650 });
    assert.deepEqual(planRefund(order(), [3, 1, 2, 2]), { kind: 'ok', itemIds: [3, 1, 2], amountCents: 7650 });
});

test('part of an order returns the prices of the chosen seats only', () => {
    assert.deepEqual(planRefund(order(), [2]), { kind: 'ok', itemIds: [2], amountCents: 2500 });
});

test('the last seats of a partly refunded order return the rest, never more than was paid', () => {
    const partly = order({ status: 'PARTIALLY_REFUNDED', refundedCents: 2500, items: [item(1, { status: 'REFUNDED' }), item(2), item(3)] });
    assert.deepEqual(planRefund(partly, []), { kind: 'ok', itemIds: [2, 3], amountCents: 5150 });
    assert.deepEqual(planRefund({ ...partly, unsettledCents: 2500, items: [item(1, { status: 'REFUNDED' }), item(2, { status: 'REFUNDED' }), item(3)] }, [3]),
        { kind: 'ok', itemIds: [3], amountCents: 2650 });
});

test('a used ticket is never refunded, alone or as part of the whole order', () => {
    const used = order({ items: [item(1, { ticketStatus: 'USED' }), item(2)] });
    assert.deepEqual(planRefund(used, [1]), { kind: 'rejected', reason: 'TICKET_USED' });
    assert.deepEqual(planRefund(used, []), { kind: 'rejected', reason: 'TICKET_USED' });
    assert.deepEqual(planRefund(used, [2]), { kind: 'ok', itemIds: [2], amountCents: 2500 });
});

test('only paid orders and their own, not yet refunded seats can be refunded', () => {
    assert.deepEqual(planRefund(order({ status: 'PENDING_PAYMENT' }), []), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    assert.deepEqual(planRefund(order({ status: 'REFUNDED' }), []), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    assert.deepEqual(planRefund(order(), [99]), { kind: 'rejected', reason: 'ITEM_NOT_REFUNDABLE' });
    assert.deepEqual(planRefund(order({ items: [item(1, { status: 'REFUNDED' }), item(2)] }), [1]), { kind: 'rejected', reason: 'ITEM_NOT_REFUNDABLE' });
    assert.deepEqual(planRefund(order({ items: [item(1, { status: 'REFUNDED' })] }), []), { kind: 'rejected', reason: 'NOTHING_TO_REFUND' });
});

test('an order with no seats left is refunded, otherwise partly refunded', () => {
    assert.equal(orderStatusAfterRefund(0), 'REFUNDED');
    assert.equal(orderStatusAfterRefund(2), 'PARTIALLY_REFUNDED');
});
