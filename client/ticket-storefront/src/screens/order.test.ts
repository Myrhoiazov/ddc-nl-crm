import { createTestContext, mockFetch } from '../context.testHelpers';
import type { PublicOrder } from '../types';
import { renderOrderScreen, renderPayScreen } from './order';

const TOKEN = 'o'.repeat(43);

const order = (overrides: Partial<PublicOrder> = {}): PublicOrder => ({
    number: 'T-7K2M9QXA',
    status: 'PENDING_PAYMENT',
    subtotalCents: 7000,
    feeCents: 0,
    totalCents: 7000,
    currency: 'EUR',
    paymentDeadlineAt: '2027-03-01T10:20:00.000Z',
    ticketsByEmail: true,
    checkoutUrl: 'https://pay.example/checkout/abc',
    items: [
        { seatId: 1, sectionLabel: '', rowLabel: '1', seatLabel: '1', categoryName: 'VIP', priceCents: 4500 },
        { seatId: 3, sectionLabel: 'Balcony', rowLabel: '2', seatLabel: '3', categoryName: 'Standard', priceCents: 2500 },
    ],
    ...overrides,
});

const bundle = {
    orderNumber: 'T-7K2M9QXA',
    event: { title: 'Spring Gala', startsAt: '2027-03-20T18:00:00.000Z', doorsAt: null, venueName: 'Theater', venueAddress: null, venueCity: 'Amsterdam' },
    tickets: [
        { token: 'v1.aaa', status: 'VALID', seat: { sectionLabel: '', rowLabel: '1', seatLabel: '1', categoryName: 'VIP', priceCents: 4500 } },
        { token: 'v1.bbb', status: 'USED', seat: { sectionLabel: '', rowLabel: '1', seatLabel: '2', categoryName: 'VIP', priceCents: 4500 } },
    ],
};

interface Reply { status: number; body: unknown }

// Ответы по очереди для каждого пути: так тест задаёт, как статус заказа меняется во времени.
const mockApi = (replies: Record<string, Reply[]>) => {
    const fetchMock = jest.fn(async (url: string) => {
        const key = Object.keys(replies).find((part) => url.endsWith(part)) ?? '';
        const queue = replies[key] ?? [{ status: 500, body: {} }];
        const reply = queue.length > 1 ? queue.shift() as Reply : queue[0];
        return {
            ok: reply.status < 400, status: reply.status, json: async () => reply.body, blob: async () => new Blob(['%PDF']), headers: new Headers(),
        };
    });
    Object.defineProperty(globalThis, 'fetch', { value: fetchMock, writable: true, configurable: true });
    return fetchMock;
};

const config = { captchaSiteKey: null, termsVersion: '1', feeCents: 0, termsUrl: null, locales: ['nl', 'en', 'ru', 'uk'] };

const show = async (replies: Record<string, Reply[]>, token: string | null = TOKEN) => {
    const fetchMock = mockApi({ '/config': [{ status: 200, body: config }], ...replies });
    const container = document.createElement('main');
    const context = createTestContext('en');
    await renderOrderScreen(container, context, token);
    return { container, context, fetchMock };
};

const callsTo = (fetchMock: jest.Mock, path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path));

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('an unpaid order shows the server total, the deadline and a top-level pay link', async () => {
    const { container, context, fetchMock } = await show({ '/orders/current': [{ status: 200, body: { order: order() } }] });

    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ 'X-Ticketing-Order-Token': TOKEN });
    expect(String(fetchMock.mock.calls[0][0])).not.toContain(TOKEN);
    expect(container.querySelector('h1')?.textContent).toBe('Order T-7K2M9QXA');
    expect([...container.querySelectorAll('.cart__line')].map((line) => line.textContent)).toEqual([
        'Row 1, seat 1VIP€45.00', 'Balcony, row 2, seat 3Standard€25.00',
    ]);
    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual(['To pay€70.00']);
    expect(container.querySelector('.order__deadline')?.textContent).toBe('Pay before 11:20; after that the order is cancelled.');
    const pay = container.querySelector('a.button');
    expect([pay?.getAttribute('href'), pay?.getAttribute('target')]).toEqual([`?step=pay#order=${TOKEN}`, '_top']);
    context.scope.dispose();
});

test('a non-zero service fee is a separate line', async () => {
    const { container, context } = await show({ '/orders/current': [{ status: 200, body: { order: order({ feeCents: 150, totalCents: 7150 }) } }] });
    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual([
        'Tickets€70.00', 'Service fee€1.50', 'To pay€71.50',
    ]);
    context.scope.dispose();
});

test('the page learns about the payment by itself and then shows tickets with a PDF download', async () => {
    const paid = order({ status: 'PAID', checkoutUrl: null });
    const { container, context, fetchMock } = await show({
        '/orders/current': [{ status: 200, body: { order: order() } }, { status: 200, body: { order: order() } }, { status: 200, body: { order: paid } }],
        '/orders/current/tickets': [{ status: 200, body: bundle }],
        '/tickets.pdf': [{ status: 200, body: null }],
    });
    const waiting = container.querySelector('.order');

    await jest.advanceTimersByTimeAsync(3_000);
    expect(container.querySelector('.order')).toBe(waiting);
    expect(container.querySelector('a.button')).not.toBeNull();

    await jest.advanceTimersByTimeAsync(3_000);
    expect(container.querySelector('.notice--success')?.textContent).toBe('Payment received. Your tickets will also arrive by email.');
    expect(container.querySelector('a.button')).toBeNull();
    expect(container.querySelector('.order__sum--total')?.textContent).toBe('Paid€70.00');
    expect([...container.querySelectorAll('.cart__line')].map((line) => line.textContent)).toEqual([
        'Row 1, seat 1VIP', 'Row 1, seat 2VIPused',
    ]);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(callsTo(fetchMock, '/orders/current')).toHaveLength(3);
    context.scope.dispose();
});

test('the PDF is fetched with the token in a header and a failed download is reported', async () => {
    const createObjectURL = jest.fn().mockReturnValue('blob:tickets');
    Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
    // jsdom не умеет переходить по ссылке-скачиванию: сам клик проверять незачем.
    const anchorClick = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { container, context, fetchMock } = await show({
        '/orders/current': [{ status: 200, body: { order: order({ status: 'PAID', checkoutUrl: null }) } }],
        '/orders/current/tickets': [{ status: 200, body: bundle }],
        '/tickets.pdf': [{ status: 200, body: null }, { status: 404, body: {} }],
    });
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Download tickets (PDF)');

    button?.click();
    await jest.advanceTimersByTimeAsync(0);
    const [url, init] = callsTo(fetchMock, '/tickets.pdf')[0];
    expect(String(url)).not.toContain(TOKEN);
    expect((init as RequestInit).headers).toMatchObject({ 'X-Ticketing-Order-Token': TOKEN });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    button?.click();
    await jest.advanceTimersByTimeAsync(0);
    expect(container.querySelector('.order [role="alert"]')?.textContent).toBe('The download failed. Please try again.');
    context.scope.dispose();
});

test('polling has a limit and then offers a manual refresh', async () => {
    const { container, context, fetchMock } = await show({ '/orders/current': [{ status: 200, body: { order: order() } }] });

    await jest.advanceTimersByTimeAsync(20 * 3_000 + 12 * 10_000 + 60_000);

    expect(callsTo(fetchMock, '/orders/current')).toHaveLength(33);
    expect(container.textContent).toContain('Confirmation is taking longer than usual. Your tickets will also arrive by email.');
    [...container.querySelectorAll('button')].find((item) => item.textContent === 'Refresh status')?.click();
    await jest.advanceTimersByTimeAsync(0);
    expect(callsTo(fetchMock, '/orders/current')).toHaveLength(34);
    context.scope.dispose();
});

test.each([
    ['EXPIRED', 'The payment window has passed and the seats were released. Choose seats again if you still want tickets.'],
    ['CANCELLED', 'This order was cancelled.'],
    ['NEEDS_REVIEW', 'We are checking your payment by hand. We will email you; you do not need to do anything.'],
    ['REFUNDED', 'This order was refunded.'],
    ['SOMETHING_NEW', 'We are checking your payment by hand. We will email you; you do not need to do anything.'],
])('a %s order is explained without technical codes, a pay link or polling', async (status, text) => {
    const { container, context, fetchMock } = await show({ '/orders/current': [{ status: 200, body: { order: order({ status, checkoutUrl: null }) } }] });

    expect(container.querySelector('.order__status')?.textContent).toBe(text);
    expect(container.textContent).not.toContain(status);
    expect(container.querySelector('.order__sum--total')?.textContent).toBe('Total€70.00');
    expect(container.querySelector('a.button')).toBeNull();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(callsTo(fetchMock, '/orders/current')).toHaveLength(1);
    context.scope.dispose();
});

test('without a token nothing about an order is requested or shown, only recovery', async () => {
    const { container, context, fetchMock } = await show({}, null);

    expect(callsTo(fetchMock, '/orders/current')).toHaveLength(0);
    expect(container.querySelector('h1')?.textContent).toBe('Find your order');
    expect(container.querySelector('form')).not.toBeNull();
    context.scope.dispose();
});

test('an unknown token looks the same as no token', async () => {
    const { container, context } = await show({ '/orders/current': [{ status: 404, body: { message: 'Order not found' } }] });
    expect(container.querySelector('h1')?.textContent).toBe('Find your order');
    context.scope.dispose();
});

test('recovery answers the same for any order and validates its fields first', async () => {
    const { container, context, fetchMock } = await show({ '/orders/recover': [{ status: 202, body: {} }] }, null);
    const submit = () => container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    submit();
    await jest.advanceTimersByTimeAsync(0);
    expect([...container.querySelectorAll('.field__error')].map((error) => error.textContent)).toEqual([
        'Enter the order number.', 'Enter a valid email address.',
    ]);
    expect(callsTo(fetchMock, '/orders/recover')).toHaveLength(0);

    container.querySelector<HTMLInputElement>('#recover-number')!.value = ' t-7k2m9qxa ';
    container.querySelector<HTMLInputElement>('#recover-email')!.value = 'anna@example.com';
    submit();
    await jest.advanceTimersByTimeAsync(0);

    expect(JSON.parse(String((callsTo(fetchMock, '/orders/recover')[0][1] as RequestInit).body))).toEqual({
        orderNumber: 't-7k2m9qxa', email: 'anna@example.com',
    });
    expect(container.querySelector('form [role="status"]')?.textContent).toBe(
        'If the order exists, a link has been sent to the email address of the order.',
    );
    context.scope.dispose();
});

test('the pay page leaves only for the checkout address the server returned', async () => {
    mockFetch(200, { order: order() });
    const context = createTestContext('en');
    await renderPayScreen(document.createElement('main'), context, TOKEN);
    expect(context.leaveTo).toHaveBeenCalledWith('https://pay.example/checkout/abc');

    mockFetch(200, { order: order({ checkoutUrl: 'javascript:alert(1)' }) });
    const unsafe = createTestContext('en');
    await renderPayScreen(document.createElement('main'), unsafe, TOKEN);
    expect(unsafe.leaveTo).not.toHaveBeenCalled();
    expect(unsafe.navigate).toHaveBeenCalledWith(`?step=order#order=${TOKEN}`, { replace: true });
});

test('the pay page also accepts the development test checkout on its own server, but no other http address', async () => {
    const local = `${window.location.origin}/api/v1/ticketing/dev/fake-checkout?payment=tr_fake1x1`;
    mockFetch(200, { order: order({ checkoutUrl: local }) });
    const own = createTestContext('en');
    await renderPayScreen(document.createElement('main'), own, TOKEN);
    expect(own.leaveTo).toHaveBeenCalledWith(local);

    mockFetch(200, { order: order({ checkoutUrl: 'http://pay.example/checkout' }) });
    const foreign = createTestContext('en');
    await renderPayScreen(document.createElement('main'), foreign, TOKEN);
    expect(foreign.leaveTo).not.toHaveBeenCalled();
});

test('a paid order is not sent to payment again', async () => {
    mockFetch(200, { order: order({ status: 'PAID', checkoutUrl: null }) });
    const context = createTestContext('en');
    await renderPayScreen(document.createElement('main'), context, TOKEN);
    expect(context.leaveTo).not.toHaveBeenCalled();
    expect(context.navigate).toHaveBeenCalledWith(`?step=order#order=${TOKEN}`, { replace: true });
});

test('when the server does not email tickets, the buyer is told to keep them instead of waiting for a letter', async () => {
    const { container } = await show({
        '/orders/current': [{ status: 200, body: { order: order({ status: 'PAID', checkoutUrl: null, ticketsByEmail: false }) } }],
        '/orders/current/tickets': [{ status: 200, body: { tickets: [] } }],
    });

    expect(container.querySelector('.notice--success')?.textContent).toBe('Payment received. Download your tickets below and keep them.');
    expect(container.textContent).not.toContain('email');
});
