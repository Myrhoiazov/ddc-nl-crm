import { createTestContext } from '../context.testHelpers';
import { testSession } from '../map/session.testHelpers';
import { renderCartScreen } from './cart';

const KEY = 'k'.repeat(24);
const NOW = Date.parse('2027-03-01T10:00:00.000Z');
const params = { sessionId: 7, holdRef: { requestKey: KEY, seatIds: [1, 3] } };
const hold = { holdToken: 'hold-token-000000000000', expiresAt: '2027-03-01T10:10:00.000Z', seatIds: [1, 3] };

interface Reply { status: number; body: unknown }

// Ответы по части пути: корзина параллельно читает сеанс и подтверждает удержание.
const mockApi = (replies: Record<string, Reply>) => {
    const fetchMock = jest.fn(async (url: string) => {
        const reply = Object.entries(replies).find(([part]) => url.includes(part))?.[1] ?? { status: 500, body: {} };
        return { ok: reply.status < 400, status: reply.status, json: async () => reply.body, headers: new Headers() };
    });
    Object.defineProperty(globalThis, 'fetch', { value: fetchMock, writable: true, configurable: true });
    return fetchMock;
};

const config = { captchaSiteKey: null, termsVersion: '1', feeCents: 0, termsUrl: 'https://site.example/terms', locales: ['nl', 'en', 'ru', 'uk'] };
const order = {
    number: 'T-7K2M9QXA', status: 'PENDING_PAYMENT', subtotalCents: 7000, feeCents: 0, totalCents: 7000, currency: 'EUR',
    paymentDeadlineAt: '2027-03-01T10:20:00.000Z', checkoutUrl: 'https://pay.example/checkout', items: [],
};
const ORDER_TOKEN = 'o'.repeat(43);

const happyApi = (extra: Record<string, Reply> = {}) => mockApi({
    '/config': { status: 200, body: config },
    '/sessions/7/holds': { status: 201, body: hold },
    '/sessions/7': { status: 200, body: testSession() },
    '/holds/release': { status: 204, body: null },
    ...extra,
});

const openCart = async () => {
    const container = document.createElement('main');
    const context = createTestContext('en');
    await renderCartScreen(container, context, params);
    return { container, context };
};

const releaseCalls = (fetchMock: jest.Mock) => fetchMock.mock.calls.filter(([url]) => String(url).includes('/holds/release'));

beforeEach(() => { jest.useFakeTimers({ now: NOW }); });
afterEach(() => { jest.useRealTimers(); });

test('the cart restores the hold from its reference and lists seats with the total', async () => {
    const fetchMock = happyApi();
    const { container, context } = await openCart();
    const holdCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/sessions/7/holds'));

    expect(JSON.parse(String((holdCall?.[1] as RequestInit).body))).toEqual({ seatIds: [1, 3], requestKey: KEY });
    expect([...container.querySelectorAll('.cart__line')].map((line) => line.textContent)).toEqual([
        'Row 1, seat 1VIP€45.00', 'Row 1, seat 3Standard€25.00',
    ]);
    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual(['To pay€70.00']);
    expect(container.querySelector('[role="timer"]')?.textContent).toBe('10:00');
    context.scope.dispose();
});

test('the countdown ticks from the server deadline and is announced at marks only', async () => {
    happyApi();
    const { container, context } = await openCart();
    const announcer = container.querySelector('.visually-hidden');

    await jest.advanceTimersByTimeAsync(61_000);
    expect(container.querySelector('[role="timer"]')?.textContent).toBe('8:59');
    expect(announcer?.textContent).toBe('');

    await jest.advanceTimersByTimeAsync(240_000);
    expect(announcer?.textContent).toBe('5 minutes left to complete the order.');
    context.scope.dispose();
});

test('when the hold expires the buyer returns to the plan with an explanation', async () => {
    const fetchMock = happyApi();
    const { context } = await openCart();

    await jest.advanceTimersByTimeAsync(600_000);

    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7', {
        notice: 'The reservation has expired. Please choose your seats again.', replace: true,
    });
    context.scope.dispose();
    expect(releaseCalls(fetchMock)).toHaveLength(0);
});

test('cancelling releases the seats at once and returns to the plan', async () => {
    const fetchMock = happyApi();
    const { container, context } = await openCart();

    container.querySelector<HTMLButtonElement>('.button--secondary')?.click();
    await jest.advanceTimersByTimeAsync(0);

    expect(JSON.parse(String((releaseCalls(fetchMock)[0][1] as RequestInit).body))).toEqual({ holdToken: hold.holdToken });
    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7', { replace: true });
    context.scope.dispose();
    expect(releaseCalls(fetchMock)).toHaveLength(1);
});

test('leaving the cart with the back button gives the seats up', async () => {
    const fetchMock = happyApi();
    const { context } = await openCart();

    context.scope.dispose();

    expect(releaseCalls(fetchMock)).toHaveLength(1);
});

test('a hold that ended on the server sends the buyer back to the plan', async () => {
    mockApi({
        '/sessions/7/holds': { status: 409, body: { reason: 'REQUEST_KEY_REUSED' } },
        '/sessions/7': { status: 200, body: testSession() },
        '/config': { status: 200, body: config },
    });
    const { container, context } = await openCart();

    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7', expect.objectContaining({ replace: true }));
    expect(container.querySelector('.cart')).toBeNull();
});

test('a network failure offers a retry and a missing reference returns to the plan', async () => {
    mockApi({});
    const { container } = await openCart();
    expect(container.querySelector('[role="alert"] button')).not.toBeNull();

    const context = createTestContext('en');
    await renderCartScreen(document.createElement('main'), context, { sessionId: 7, holdRef: null });
    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7', expect.objectContaining({ replace: true }));
});

const fillForm = (container: HTMLElement, values: { name?: string; email?: string; terms?: boolean }) => {
    container.querySelector<HTMLInputElement>('#buyer-name')!.value = values.name ?? 'Anna de Vries';
    container.querySelector<HTMLInputElement>('#buyer-email')!.value = values.email ?? ' Anna@Example.com ';
    container.querySelector<HTMLInputElement>('#buyer-terms')!.checked = values.terms ?? true;
};

const submitForm = async (container: HTMLElement) => {
    container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await jest.advanceTimersByTimeAsync(0);
};

const orderCalls = (fetchMock: jest.Mock) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/orders'));

const refundNote = (container: HTMLElement) => container.querySelector('.checkout__refund-policy');

test('the checkout shows the event refund policy before the shared one', async () => {
    happyApi({
        '/config': { status: 200, body: { ...config, refundPolicyUrl: 'https://site.example/shared-refunds' } },
        '/sessions/7': { status: 200, body: testSession({ refundPolicyUrl: 'https://site.example/gala-refunds' }) },
    });
    const { container, context } = await openCart();
    expect(refundNote(container)?.textContent).toBe('Cancellations and refunds: read our refund policy.');
    expect(refundNote(container)?.querySelector('a')?.getAttribute('href')).toBe('https://site.example/gala-refunds');
    context.scope.dispose();
});

test('the checkout falls back to the shared refund policy and hides an absent one', async () => {
    happyApi({ '/config': { status: 200, body: { ...config, refundPolicyUrl: 'https://site.example/shared-refunds' } } });
    const shared = await openCart();
    expect(refundNote(shared.container)?.querySelector('a')?.getAttribute('href')).toBe('https://site.example/shared-refunds');
    shared.context.scope.dispose();

    happyApi();
    const none = await openCart();
    expect(refundNote(none.container)).toBeNull();
    none.context.scope.dispose();
});

test('the form links to the terms page and names each invalid field', async () => {
    const fetchMock = happyApi();
    const { container, context } = await openCart();
    document.body.append(container);
    expect(container.querySelector('.field__check a')?.getAttribute('href')).toBe('https://site.example/terms');
    expect(container.querySelector('#buyer-phone')).toBeNull();

    fillForm(container, { name: ' ', email: 'not-an-email', terms: false });
    await submitForm(container);

    expect([...container.querySelectorAll('.field__error')].map((error) => error.textContent)).toEqual([
        'Enter your name.', 'Enter a valid email address.', 'Agree to the terms to continue.',
    ]);
    expect(container.querySelector('#buyer-email')?.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement?.id).toBe('buyer-name');
    expect(orderCalls(fetchMock)).toHaveLength(0);
    container.remove();
    context.scope.dispose();
});

test('a valid form places one order from the hold and opens it without releasing the seats', async () => {
    const fetchMock = happyApi({ '/orders': { status: 201, body: { order, orderToken: ORDER_TOKEN } } });
    const { container, context } = await openCart();
    fillForm(container, {});

    container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await jest.advanceTimersByTimeAsync(0);

    expect(orderCalls(fetchMock)).toHaveLength(1);
    expect(JSON.parse(String((orderCalls(fetchMock)[0][1] as RequestInit).body))).toEqual({
        holdToken: hold.holdToken, buyer: { name: 'Anna de Vries', email: 'anna@example.com', locale: 'en' }, acceptTerms: true,
    });
    expect(context.navigate).toHaveBeenCalledWith(`?step=order#order=${ORDER_TOKEN}`, { replace: true });
    context.scope.dispose();
    expect(releaseCalls(fetchMock)).toHaveLength(0);
});

test.each([
    [403, 'The check did not pass. Please try again.'],
    [409, 'Ticket sales for this performance are closed.'],
    [429, 'It is very busy right now. Please try again in a minute.'],
    [503, 'Payment is not possible right now. Please try again in a few minutes.'],
    [400, 'Check your details and try again.'],
    [500, 'The order could not be placed. Please try again.'],
])('a %i refusal is explained and the entered details stay', async (status, text) => {
    happyApi({ '/orders': { status, body: {} } });
    const { container, context } = await openCart();
    fillForm(container, {});

    await submitForm(container);

    expect(container.querySelector('form [role="alert"]')?.textContent).toBe(text);
    expect(container.querySelector<HTMLInputElement>('#buyer-name')?.value).toBe('Anna de Vries');
    expect(container.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(false);
    expect(context.navigate).not.toHaveBeenCalled();
    context.scope.dispose();
});

test('an expired hold at checkout returns the buyer to the plan', async () => {
    happyApi({ '/orders': { status: 410, body: { reason: 'HOLD_NOT_ACTIVE' } } });
    const { container, context } = await openCart();
    fillForm(container, {});

    await submitForm(container);

    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7', {
        notice: 'The reservation has expired. Please choose your seats again.', replace: true,
    });
});

test('a service fee is shown in the cart before the order is placed', async () => {
    happyApi({ '/config': { status: 200, body: { ...config, feeCents: 150 } } });
    const { container, context } = await openCart();

    expect([...container.querySelectorAll('.order__sum')].map((line) => line.textContent)).toEqual([
        'Tickets€70.00', 'Service fee€1.50', 'To pay€71.50',
    ]);
    context.scope.dispose();
});

test('a cart restored with no time left returns to the plan once, not every second', async () => {
    mockApi({
        '/config': { status: 200, body: config },
        '/sessions/7/holds': { status: 201, body: { ...hold, expiresAt: '2027-03-01T10:00:00.400Z' } },
        '/sessions/7': { status: 200, body: testSession() },
    });
    const { context } = await openCart();

    await jest.advanceTimersByTimeAsync(5_000);

    expect(context.navigate).toHaveBeenCalledTimes(1);
});

test('an order placed as the timer runs out is not lost to the expiry', async () => {
    let answerOrder: (value: unknown) => void = () => {};
    const fetchMock = happyApi();
    const respond = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation((url: string) => (
        url.endsWith('/orders') ? new Promise((resolve) => { answerOrder = resolve; }) : respond(url)
    ));
    const { container, context } = await openCart();
    fillForm(container, {});
    container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await jest.advanceTimersByTimeAsync(601_000);
    expect(context.navigate).not.toHaveBeenCalled();

    answerOrder({ ok: true, status: 201, json: async () => ({ order, orderToken: ORDER_TOKEN }), headers: new Headers() });
    await jest.advanceTimersByTimeAsync(0);

    expect(context.navigate).toHaveBeenCalledTimes(1);
    expect(context.navigate).toHaveBeenCalledWith(`?step=order#order=${ORDER_TOKEN}`, { replace: true });
});

test('cancel is ignored while the order is being placed', async () => {
    const fetchMock = happyApi();
    const respond = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation((url: string) => (url.endsWith('/orders') ? new Promise(() => {}) : respond(url)));
    const { container, context } = await openCart();
    fillForm(container, {});
    container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    container.querySelector<HTMLButtonElement>('.button--secondary')?.click();
    await jest.advanceTimersByTimeAsync(0);

    expect(releaseCalls(fetchMock)).toHaveLength(0);
    expect(context.navigate).not.toHaveBeenCalled();
});

test('a hold confirmed after the buyer left the loading cart is released', async () => {
    const fetchMock = happyApi();
    const container = document.createElement('main');
    const context = createTestContext('en');

    const pending = renderCartScreen(container, context, params);
    context.scope.dispose();
    await pending;
    await jest.advanceTimersByTimeAsync(0);

    expect(releaseCalls(fetchMock)).toHaveLength(1);
    expect(container.querySelector('.cart')).toBeNull();
});
