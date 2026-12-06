import assert from 'node:assert/strict';
import test from 'node:test';
import { TicketDeliveryStatus } from '@prisma/client';
import {
    MAX_TICKET_DELIVERY_ATTEMPTS,
    recoveryUrl,
    ticketDeliveryEmail,
    ticketDeliveryRetry,
    ticketDeliveryRetryDelayMs,
    ticketRecoveryEmail,
} from './ticket-delivery.policy';
import { deriveRecoveryToken, hashTicketingToken } from './hold-token';
import type { TicketBundle } from './ticket.types';

const bundle: TicketBundle = {
    buyerName: 'Anna de Vries',
    buyerEmail: 'anna@example.com',
    orderNumber: 'T-ABCDEF12',
    event: {
        title: 'Jazz <Night>',
        startsAt: '2027-03-01T20:00:00.000Z',
        doorsAt: '2027-03-01T19:00:00.000Z',
        venueName: 'Club <Amsterdam>',
        venueAddress: 'Damrak 1',
        venueCity: 'Amsterdam',
        seatMapName: 'Main hall',
    },
    tickets: [{
        token: 'v1.AbcDef123',
        status: 'VALID',
        issuedAt: new Date('2027-02-01T10:00:00.000Z'),
        seat: { sectionLabel: '', rowLabel: '1', seatLabel: '2', categoryName: 'Standard', priceCents: 2500 },
    }],
};

test('a delivery gets three retries after the first attempt with growing delays', () => {
    assert.equal(MAX_TICKET_DELIVERY_ATTEMPTS, 4);
    assert.deepEqual([1, 2, 3, 4].map(ticketDeliveryRetryDelayMs), [60_000, 120_000, 240_000, 480_000]);
    assert.equal(ticketDeliveryRetryDelayMs(20), 24 * 60 * 60 * 1000);

    const now = new Date('2027-02-01T10:00:00.000Z');
    for (const attempts of [1, 2, 3]) {
        const retry = ticketDeliveryRetry(attempts, now, 'SMTP down');
        assert.equal(retry.status, TicketDeliveryStatus.PENDING);
        assert.equal(retry.nextAttemptAt.getTime(), now.getTime() + ticketDeliveryRetryDelayMs(attempts));
        assert.equal(retry.lastError, 'SMTP down');
    }

    const exhausted = ticketDeliveryRetry(MAX_TICKET_DELIVERY_ATTEMPTS, now, 'SMTP down');
    assert.equal(exhausted.status, TicketDeliveryStatus.FAILED);
    assert.equal(exhausted.nextAttemptAt.getTime(), now.getTime());
});

test('ticket email contains event details but never exposes the opaque token in its body', () => {
    const email = ticketDeliveryEmail(bundle);

    assert.match(email.subject, /Jazz <Night>/);
    assert.match(email.text, /T-ABCDEF12/);
    assert.match(email.text, /Club <Amsterdam>/);
    assert.equal(email.text.includes(bundle.tickets[0].token), false);
    assert.equal(email.html.includes(bundle.tickets[0].token), false);
    assert.equal(email.html.includes('&lt;Night&gt;'), true);
    assert.equal(email.html.includes('&lt;Amsterdam&gt;'), true);
    assert.equal(email.html.includes('<script'), false);
    assert.equal(email.attachmentName, 'tickets-T-ABCDEF12.pdf');
});

test('a recovery link puts the opaque token in the URL fragment, never in the path', () => {
    const token = deriveRecoveryToken('s'.repeat(32), 42);
    const url = recoveryUrl('https://tickets.example.test/order?from=email', token);
    const parsed = new URL(url);

    assert.equal(parsed.origin, 'https://tickets.example.test');
    assert.equal(parsed.pathname, '/order');
    assert.equal(parsed.search, '?from=email');
    assert.equal(parsed.hash, `#order=${token}`);
    assert.equal(parsed.href.includes(token), true);
    assert.notEqual(deriveRecoveryToken('s'.repeat(32), 43), token);
    assert.match(hashTicketingToken(token), /^[a-f0-9]{64}$/);
});

test('a recovery email names the order but carries no attachment or extra ticket secrets', () => {
    const token = deriveRecoveryToken('s'.repeat(32), 42);
    const email = ticketRecoveryEmail({
        orderNumber: 'T-ABCDEF12',
        recoveryUrl: recoveryUrl('https://tickets.example.test/order?from=email&ref=mail', token),
    });

    assert.match(email.subject, /T-ABCDEF12/);
    assert.match(email.text, /T-ABCDEF12/);
    assert.equal(email.text.split(token).length - 1, 1);
    assert.match(email.html, /&amp;ref=mail/);
    assert.doesNotMatch(email.html, /<script/);
    assert.equal(email.attachmentName, undefined);
});

test('the tickets email is written in the order language with the venue-local time', () => {
    const at = { ...bundle, event: { ...bundle.event, startsAt: '2027-01-20T18:30:00.000Z' } };

    const dutch = ticketDeliveryEmail({ ...at, locale: 'nl' });
    assert.match(dutch.subject, /^Je tickets voor /);
    assert.match(dutch.text, /woensdag 20 januari 2027/);
    assert.match(dutch.text, /19:30/);
    assert.match(dutch.text, /Rij .* · Stoel /);
    assert.match(dutch.text, /Laat de QR-code uit de pdf zien bij de ingang\./);

    const russian = ticketDeliveryEmail({ ...at, locale: 'ru' });
    assert.match(russian.subject, /^Ваши билеты: /);
    assert.match(russian.text, /Ряд .* · Место /);
    assert.match(russian.html, /Покажите QR-код из PDF на входе\./);

    assert.match(ticketDeliveryEmail({ ...at, locale: 'uk' }).subject, /^Ваші квитки: /);
});

test('an unknown or missing order language falls back to English', () => {
    assert.match(ticketDeliveryEmail({ ...bundle, locale: 'de' }).subject, /^Your tickets for /);
    assert.match(ticketDeliveryEmail({ ...bundle, locale: 'constructor' }).subject, /^Your tickets for /);
    assert.match(ticketDeliveryEmail(bundle).subject, /^Your tickets for /);
});

test('the recovery email follows the order language', () => {
    const input = { orderNumber: 'T-ABCDEF12', recoveryUrl: 'https://tickets.example.test/#order=abc' };
    assert.match(ticketRecoveryEmail({ ...input, locale: 'nl' }).subject, /^Je ticketbestelling T-ABCDEF12$/);
    assert.match(ticketRecoveryEmail({ ...input, locale: 'uk' }).text, /Відкрити замовлення: https:\/\/tickets\.example\.test\/#order=abc/);
    assert.match(ticketRecoveryEmail(input).subject, /^Your ticket order T-ABCDEF12$/);
});
