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
    checkoutUrl: 'https://pay.example/checkout/abc',
    items: [
        { seatId: 1, sectionLabel: '', rowLabel: '1', seatLabel: '1', categoryName: 'VIP', priceCents: 4500 },
        { seatId: 3, sectionLabel: 'Balcony', rowLabel: '2', seatLabel: '3', categoryName: 'Standard', priceCents: 2500 },
    ],
    ...overrides,
});

const show = async (body: PublicOrder, token: string | null = TOKEN) => {
    const fetchMock = mockFetch(200, { order: body });
    const container = document.createElement('main');
    const context = createTestContext('en');
    await renderOrderScreen(container, context, token);
    return { container, context, fetchMock };
};

test('the order shows the server total and a top-level pay link', async () => {
    const { container, fetchMock } = await show(order());

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ticketing/public/orders/current');
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ 'X-Ticketing-Order-Token': TOKEN });
    expect(container.querySelector('h1')?.textContent).toBe('Order T-7K2M9QXA');
    expect([...container.querySelectorAll('.cart__line')].map((line) => line.textContent)).toEqual([
        'Row 1, seat 1VIP€45.00', 'Balcony, row 2, seat 3Standard€25.00',
    ]);
    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual(['To pay€70.00']);
    expect(container.querySelector('.order__deadline')?.textContent).toBe('Pay before 11:20; after that the order is cancelled.');

    const pay = container.querySelector('a.button');
    expect([pay?.getAttribute('href'), pay?.getAttribute('target')]).toEqual([`?step=pay#order=${TOKEN}`, '_top']);
});

test('a non-zero service fee is a separate line', async () => {
    const { container } = await show(order({ feeCents: 150, totalCents: 7150 }));
    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual([
        'Tickets€70.00', 'Service fee€1.50', 'To pay€71.50',
    ]);
});

test('an order that can no longer be paid has no pay link', async () => {
    const { container } = await show(order({ status: 'EXPIRED', checkoutUrl: null }));
    expect(container.querySelector('a.button')).toBeNull();
});

test('without a token nothing is requested and nothing about an order is shown', async () => {
    const { container, fetchMock } = await show(order(), null);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"] h1')?.textContent).toBe('Order not found');
    expect(container.textContent).not.toContain('T-7K2M9QXA');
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

test('a paid order is not sent to payment again', async () => {
    mockFetch(200, { order: order({ status: 'PAID', checkoutUrl: null }) });
    const context = createTestContext('en');
    await renderPayScreen(document.createElement('main'), context, TOKEN);
    expect(context.leaveTo).not.toHaveBeenCalled();
    expect(context.navigate).toHaveBeenCalledWith(`?step=order#order=${TOKEN}`, { replace: true });
});
