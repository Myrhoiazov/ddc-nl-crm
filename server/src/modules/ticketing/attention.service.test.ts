import assert from 'node:assert/strict';
import test from 'node:test';
import { toReviewOrder } from './attention.service';

type Row = Parameters<typeof toReviewOrder>[0];

const payment = (overrides: Partial<Row['payments'][number]> = {}): Row['payments'][number] => ({
    molliePaymentId: 'tr_late12345', status: 'paid', amountCents: 5150, method: 'ideal', paidAt: new Date('2026-12-01T10:00:00Z'),
    refundedCents: 0, chargedBackCents: 0, mollieMode: 'TEST', ...overrides,
});

const row = (overrides: Partial<Row> = {}): Row => ({
    id: 7, number: 'DDC-7', buyerName: 'Anna de Vries', buyerEmail: 'anna@example.com', buyerPhone: null,
    totalCents: 5150, currency: 'EUR', reviewReason: 'LATE_PAYMENT',
    createdAt: new Date('2026-12-01T09:00:00Z'), updatedAt: new Date('2026-12-01T10:00:00Z'),
    session: { id: 3, startsAt: new Date('2026-12-20T19:00:00Z'), event: { title: 'Winter show' } },
    payments: [payment()], refunds: [], ...overrides,
});

test('a verified late payment can be returned from the CRM', () => {
    const order = toReviewOrder(row());
    assert.equal(order.refundable, true);
    assert.equal(order.refundStarted, false);
    assert.equal('refunds' in order, false);
});

test('a chargeback or an unverified payment is left to the Mollie dashboard', () => {
    assert.equal(toReviewOrder(row({ reviewReason: 'CHARGEBACK' })).refundable, false);
    assert.equal(toReviewOrder(row({ reviewReason: 'AMOUNT_MISMATCH' })).refundable, false);
    assert.equal(toReviewOrder(row({ payments: [payment({ status: 'open' })] })).refundable, false);
    assert.equal(toReviewOrder(row({ payments: [payment({ molliePaymentId: null })] })).refundable, false);
    assert.equal(toReviewOrder(row({ payments: [] })).refundable, false);
});

test('a late payment already returned in the Mollie dashboard is not offered a second refund', () => {
    assert.equal(toReviewOrder(row({ payments: [payment({ refundedCents: 5150 })] })).refundable, false);
    assert.equal(toReviewOrder(row({ payments: [payment({ refundedCents: 100 })] })).refundable, false);
});

test('an order whose refund has started is not offered a second one', () => {
    const order = toReviewOrder(row({ refunds: [{ id: 1, status: 'FAILED' }] }));
    assert.equal(order.refundable, false);
    assert.equal(order.refundStarted, true);
});
