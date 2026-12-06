import assert from 'node:assert/strict';
import test from 'node:test';
import { isReviewRefundable, orderStatusAfterRefund, planRefund, type RefundableOrder } from './refund.policy';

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

// Заказ на разборе после поздней оплаты: деньги получены, мест и билетов у заказа нет.
const lateOrder = (overrides: Partial<RefundableOrder> = {}): RefundableOrder => order({
    status: 'NEEDS_REVIEW', reviewReason: 'LATE_PAYMENT', items: [item(1, { ticketStatus: null }), item(2, { ticketStatus: null })], ...overrides,
});

test('a late payment for seats that were taken meanwhile is returned in full', () => {
    assert.deepEqual(planRefund(lateOrder(), []), { kind: 'ok', itemIds: [1, 2], amountCents: 7650 });
    assert.equal(isReviewRefundable('LATE_PAYMENT'), true);
});

test('a late payment already returned outside the CRM is not returned again', () => {
    assert.deepEqual(planRefund(lateOrder({ paymentRefundedCents: 7650 }), []), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    assert.deepEqual(planRefund(lateOrder({ paymentRefundedCents: 1 }), []), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
});

test('a late payment is never returned in part', () => {
    assert.deepEqual(planRefund(lateOrder(), [1]), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
});

test('other orders under review are not refunded from the CRM: the money is disputed or was never verified', () => {
    for (const reviewReason of ['CHARGEBACK', 'AMOUNT_MISMATCH', 'METADATA_MISMATCH', 'CURRENCY_MISMATCH', 'MODE_MISMATCH', 'TICKET_CONFIG_MISSING', null]) {
        assert.deepEqual(planRefund(lateOrder({ reviewReason }), []), { kind: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
        assert.equal(isReviewRefundable(reviewReason), false);
    }
});
