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

const happyApi = () => mockApi({
    '/sessions/7/holds': { status: 201, body: hold },
    '/sessions/7': { status: 200, body: testSession() },
    '/holds/release': { status: 204, body: null },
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
    expect(container.querySelector('.cart__total')?.textContent).toBe('Total €70.00');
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
