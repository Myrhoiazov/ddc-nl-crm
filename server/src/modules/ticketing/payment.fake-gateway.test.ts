import assert from 'node:assert/strict';
import test from 'node:test';
import { renderFakeCheckoutPage } from './payment.fake-checkout';
import {
    fakeGateway, findFakePayment, isFakePaymentEnabled, readFakeOutcome, resetFakePayments, settleFakePayment,
} from './payment.fake-gateway';
import { getTicketPaymentGateway } from './payment.mollie-gateway';
import { isMolliePaymentId } from './payment.policy';
import { readPaymentConfig } from './ticketing.config';

const params = {
    mode: 'TEST' as const, orderId: 42, orderNumber: 'T-7K2M9QXA', amountCents: 9150, currency: 'EUR', description: 'Tickets',
    locale: 'nl', redirectUrl: 'http://localhost:18081/tickets/?step=order&order=T-7K2M9QXA',
    webhookUrl: 'http://localhost:18081/api/v1/ticketing/webhooks/mollie', idempotencyKey: 'key-1',
};

test('fake payments need development mode and an explicit flag', () => {
    assert.equal(isFakePaymentEnabled({ MODE: 'development', TICKETING_FAKE_PAYMENTS: 'true' }), true);
    assert.equal(isFakePaymentEnabled({ MODE: 'production', TICKETING_FAKE_PAYMENTS: 'true' }), false);
    assert.equal(isFakePaymentEnabled({ TICKETING_FAKE_PAYMENTS: 'true' }), false);
    assert.equal(isFakePaymentEnabled({ MODE: 'development' }), false);
    assert.equal(isFakePaymentEnabled({ MODE: 'development', TICKETING_FAKE_PAYMENTS: '1' }), false);
});

test('production keeps the real gateway even when the flag leaks into its environment', () => {
    const saved = { mode: process.env.MODE, flag: process.env.TICKETING_FAKE_PAYMENTS };
    Object.assign(process.env, { MODE: 'production', TICKETING_FAKE_PAYMENTS: 'true' });
    try {
        assert.notEqual(getTicketPaymentGateway(), fakeGateway);
        process.env.MODE = 'development';
        assert.equal(getTicketPaymentGateway(), fakeGateway);
    } finally {
        process.env.MODE = saved.mode;
        if (saved.flag === undefined) delete process.env.TICKETING_FAKE_PAYMENTS;
        else process.env.TICKETING_FAKE_PAYMENTS = saved.flag;
    }
});

test('with fake payments the config points at this server and needs no https addresses', () => {
    const env = { MODE: 'development', TICKETING_FAKE_PAYMENTS: 'true', PUBLIC_SITE_URL: 'http://localhost:18081/' };
    assert.deepEqual(readPaymentConfig(env), {
        mode: 'TEST',
        returnUrl: 'http://localhost:18081/tickets/?step=order',
        webhookUrl: 'http://localhost:18081/api/v1/ticketing/webhooks/mollie',
    });
    assert.equal(readPaymentConfig({ ...env, PUBLIC_SITE_URL: undefined }), null);
    assert.equal(readPaymentConfig({ PUBLIC_SITE_URL: 'http://localhost:18081', TICKETING_PAYMENT_RETURN_URL: 'http://localhost/x' }), null);
});

test('a fake payment opens the local checkout page and repeats for the same idempotency key', async () => {
    resetFakePayments();
    const created = await fakeGateway.createPayment(params);
    const repeated = await fakeGateway.createPayment(params);

    assert.equal(isMolliePaymentId(created.id), true);
    assert.equal(created.checkoutUrl, `http://localhost:18081/api/v1/ticketing/dev/fake-checkout?payment=${created.id}`);
    assert.deepEqual([created.status, created.amountCents, created.mode], ['open', 9150, 'TEST']);
    assert.equal(repeated.id, created.id);
    assert.deepEqual(created.metadata, { source: 'ticketing', orderId: 42 });
});

test('the buyer decision is final: a paid payment cannot turn cancelled', async () => {
    resetFakePayments();
    const { id } = await fakeGateway.createPayment(params);

    const paid = settleFakePayment(id, 'paid', new Date('2027-03-01T10:00:00.000Z'));
    assert.deepEqual([paid.remote.status, paid.remote.paidAt?.toISOString()], ['paid', '2027-03-01T10:00:00.000Z']);
    assert.equal(paid.returnUrl, params.redirectUrl);
    assert.equal(settleFakePayment(id, 'canceled').remote.status, 'paid');
    assert.equal((await fakeGateway.getPayment(id, 'TEST')).status, 'paid');
    assert.equal(findFakePayment('tr_unknown0000'), null);
    assert.throws(() => settleFakePayment('tr_unknown0000', 'paid'));
});

test('only known outcomes are accepted and the page escapes what it prints', () => {
    assert.deepEqual(['paid', 'failed', 'canceled', 'refunded', undefined].map(readFakeOutcome), ['paid', 'failed', 'canceled', null, null]);
    const html = renderFakeCheckoutPage({ id: 'tr_fake1x1', amountCents: 9150, currency: '<b>EUR' });
    assert.match(html, /&lt;b&gt;EUR 91\.50/);
    assert.match(html, /fake-checkout\/settle\?payment=tr_fake1x1&amp;outcome=paid/);
    assert.equal(html.includes('<b>EUR'), false);
});
