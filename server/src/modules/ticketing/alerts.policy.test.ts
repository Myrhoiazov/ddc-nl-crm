import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAlertRows, hasWorsened, NO_ALERTS, type AlertCounts } from './alerts.policy';
import { buildAlertMessage, runTicketingAlerts, type AlertDeps } from './alerts.service';

const counts = (overrides: Partial<AlertCounts> = {}): AlertCounts => ({ ...NO_ALERTS, ...overrides });

test('nothing is reported while nothing is wrong', () => {
    assert.equal(hasWorsened(NO_ALERTS, NO_ALERTS), false);
    assert.deepEqual(buildAlertRows(NO_ALERTS), []);
});

test('a signal is reported when it appears or grows, not while it stays or shrinks', () => {
    assert.equal(hasWorsened(NO_ALERTS, counts({ needsReview: 1 })), true);
    assert.equal(hasWorsened(counts({ needsReview: 1 }), counts({ needsReview: 1 })), false);
    assert.equal(hasWorsened(counts({ needsReview: 2 }), counts({ needsReview: 1 })), false);
    assert.equal(hasWorsened(counts({ needsReview: 1 }), counts({ needsReview: 1, failedEmails: 1 })), true);
    // Проблему разобрали, потом появилась новая — о ней сообщается снова.
    assert.equal(hasWorsened(NO_ALERTS, counts({ stuckRefunds: 1 })), true);
});

test('the message lists every present signal with its number and nothing about buyers', (t) => {
    const savedUrl = process.env.CLIENT_URL;
    process.env.CLIENT_URL = 'https://crm.example.test/';
    t.after(() => {
        if (savedUrl === undefined) delete process.env.CLIENT_URL;
        else process.env.CLIENT_URL = savedUrl;
    });
    const message = buildAlertMessage(counts({ needsReview: 2, paidWithoutTickets: 1, orphanHeldSeats: 4 }));

    assert.deepEqual(message.split('\n'), [
        '<b>Билеты: требуется внимание</b>',
        '',
        'Заказы на ручном разборе: 2',
        'Оплаченные заказы без билетов: 1',
        'Места удерживаются без действующей брони: 4',
        '<a href="https://crm.example.test/ticketing/attention">Открыть «Требуют внимания»</a>',
    ]);
});

// Счётчики базы подменяются: порядок вызовов count() совпадает с collectAlertCounts.
const depsWith = (found: AlertCounts, sent: AlertCounts[]): AlertDeps => ({
    prisma: {
        ticketOrder: { count: async ({ where }: { where: { status: unknown } }) => (where.status === 'NEEDS_REVIEW' ? found.needsReview : found.paidWithoutTickets) },
        ticketRefund: { count: async () => found.stuckRefunds },
        ticketDelivery: { count: async () => found.failedEmails },
        ticketSessionSeat: { count: async () => found.orphanHeldSeats },
    } as unknown as AlertDeps['prisma'],
    notify: async (reported) => {
        sent.push(reported);
        return true;
    },
});

test('a check notifies once about a new problem and stays quiet on the next unchanged check', async () => {
    const sent: AlertCounts[] = [];
    const found = counts({ needsReview: 1, paidWithoutTickets: 2 });

    const first = await runTicketingAlerts(depsWith(found, sent));
    const second = await runTicketingAlerts(depsWith(found, sent), first.counts);

    assert.deepEqual(first, { counts: found, notified: true });
    assert.equal(second.notified, false);
    assert.deepEqual(sent, [found]);
});

test('a healthy system sends nothing', async () => {
    const sent: AlertCounts[] = [];
    const run = await runTicketingAlerts(depsWith(NO_ALERTS, sent));

    assert.deepEqual([run.notified, sent.length], [false, 0]);
});
