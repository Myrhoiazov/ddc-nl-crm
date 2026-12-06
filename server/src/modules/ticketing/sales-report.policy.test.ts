import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBuyersCsv, buildSalesReport, toCsv, type ReportItem, type ReportOrder } from './sales-report.policy';

const item = (overrides: Partial<ReportItem> = {}): ReportItem => ({
    status: 'ACTIVE', sectionLabel: 'Balcony', rowLabel: '2', seatLabel: '9', categoryName: 'Standard', priceCents: 2500,
    ticket: { shortCode: '1A0795DE', status: 'VALID' }, refund: null, ...overrides,
});

const order = (overrides: Partial<ReportOrder> = {}): ReportOrder => ({
    number: 'T-7K2M9QXA', status: 'PAID', reviewReason: null, buyerName: 'Anna de Vries', buyerEmail: 'anna@example.com', buyerPhone: null,
    totalCents: 5150, feeCents: 150, refundedCents: 0, paidAt: new Date('2026-12-01T10:05:00Z'), items: [item(), item({ seatLabel: '10' })], ...overrides,
});

test('a session without sales reports its seats and zero money', () => {
    assert.deepEqual(buildSalesReport({ AVAILABLE: 40, BLOCKED: 2 }, []), {
        seats: { AVAILABLE: 40, HELD: 0, SOLD: 0, BLOCKED: 2 },
        categories: [],
        totals: { orders: 0, tickets: 0, refundedTickets: 0, paidCents: 0, feeCents: 0, refundedCents: 0, netCents: 0 },
    });
});

test('revenue is counted per category and the fee is shown inside what was paid', () => {
    const vip = order({ totalCents: 9150, items: [item({ categoryName: 'VIP', priceCents: 4500 }), item({ categoryName: 'VIP', priceCents: 4500 })] });
    const report = buildSalesReport({ SOLD: 4 }, [order(), vip]);

    assert.deepEqual(report.categories, [
        { name: 'Standard', tickets: 2, revenueCents: 5000, refundedTickets: 0, refundedCents: 0 },
        { name: 'VIP', tickets: 2, revenueCents: 9000, refundedTickets: 0, refundedCents: 0 },
    ]);
    assert.deepEqual(report.totals, { orders: 2, tickets: 4, refundedTickets: 0, paidCents: 14300, feeCents: 300, refundedCents: 0, netCents: 14300 });
});

test('a refund leaves the order in the report and takes its money out of the net', () => {
    const returned = item({ status: 'REFUNDED', refund: { status: 'COMPLETED' } });
    const partly = order({ status: 'PARTIALLY_REFUNDED', refundedCents: 2500, items: [item(), returned] });
    const whole = order({ status: 'REFUNDED', refundedCents: 5150, items: [returned, returned] });
    const report = buildSalesReport({}, [partly, whole]);

    assert.deepEqual(report.categories, [{ name: 'Standard', tickets: 1, revenueCents: 2500, refundedTickets: 3, refundedCents: 7500 }]);
    assert.deepEqual(report.totals, { orders: 2, tickets: 1, refundedTickets: 3, paidCents: 10300, feeCents: 300, refundedCents: 7650, netCents: 2650 });
});

test('a refund the provider has not confirmed voids the ticket but returns no money yet', () => {
    const waiting = order({ items: [item(), item({ status: 'REFUNDED', refund: { status: 'FAILED' } })] });
    const report = buildSalesReport({}, [waiting]);

    assert.deepEqual(report.categories, [{ name: 'Standard', tickets: 1, revenueCents: 2500, refundedTickets: 1, refundedCents: 0 }]);
    assert.equal(report.totals.refundedCents, 0);
});

test('a late payment for seats sold to someone else is not a sale, even after its money is returned', () => {
    const late = order({ status: 'REFUNDED', reviewReason: 'LATE_PAYMENT', refundedCents: 5150, items: [
        item({ status: 'REFUNDED', ticket: null, refund: { status: 'COMPLETED' } }),
    ] });
    const report = buildSalesReport({}, [order(), late]);

    assert.deepEqual([report.totals.orders, report.totals.paidCents, report.totals.refundedCents, report.totals.refundedTickets], [1, 5150, 0, 0]);
    assert.equal(buildBuyersCsv([order(), late]).split('\r\n').length, 3);
});

test('a guest whose order is under review but whose ticket still admits stays in the buyers file', () => {
    const chargeback = order({ status: 'NEEDS_REVIEW', reviewReason: 'CHARGEBACK' });
    const rows = buildBuyersCsv([chargeback]).split('\r\n');

    assert.equal(rows.length, 3);
    assert.equal(rows[1].includes('"NEEDS_REVIEW"'), true);
    assert.equal(buildSalesReport({}, [chargeback]).totals.orders, 0);
});

test('orders that were never paid or wait for a manual decision are not sales', () => {
    const unissued = [item({ ticket: null })];
    const others = ['PENDING_PAYMENT', 'EXPIRED', 'CANCELLED', 'NEEDS_REVIEW'].map((status) => order({ status, items: unissued }));
    const report = buildSalesReport({}, others);

    assert.deepEqual([report.totals.orders, report.totals.paidCents, report.categories.length], [0, 0, 0]);
    assert.equal(buildBuyersCsv(others).split('\r\n').length, 1);
});

test('the buyers file has one row per seat of every paid order', () => {
    const csv = buildBuyersCsv([order({ buyerPhone: '+31612345678', items: [item(), item({ status: 'REFUNDED', seatLabel: '10', ticket: { shortCode: '2B0795DE', status: 'VOID' }, refund: { status: 'COMPLETED' } })] })]);
    const [header, first, second] = csv.replace('﻿', '').split('\r\n');

    assert.equal(header.startsWith('"Order","Order status","Paid at","Buyer","Email","Phone"'), true);
    assert.equal(first, '"T-7K2M9QXA","PAID","2026-12-01T10:05:00.000Z","Anna de Vries","anna@example.com","\'+31612345678","Balcony","2","9","Standard","25.00","ACTIVE","1A0795DE","VALID"');
    assert.equal(second.endsWith('"10","Standard","25.00","REFUNDED","2B0795DE","VOID"'), true);
});

test('a cell that a spreadsheet would run as a formula is written as text, quotes are doubled', () => {
    assert.equal(toCsv([['=HYPERLINK("http://evil.test")', '+1', '-2', '@x', 'plain', 7, null]]),
        '﻿"\'=HYPERLINK(""http://evil.test"")","\'+1","\'-2","\'@x","plain","7",""');
});
