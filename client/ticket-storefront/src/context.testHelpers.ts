import { createScope, type ScreenContext } from './context';
import { messagesFor } from './i18n';
import type { Locale } from './types';

export const createTestContext = (locale: Locale = 'en'): ScreenContext & { navigate: jest.Mock; takeNotice: jest.Mock; leaveTo: jest.Mock } => ({
    locale,
    messages: messagesFor(locale),
    links: {
        event: () => '?event=spring-gala',
        session: (sessionId) => `?event=spring-gala&session=${sessionId}`,
        cart: (sessionId, hold) => `?event=spring-gala&session=${sessionId}&step=cart#hold=${hold.requestKey}&seats=${hold.seatIds.join('.')}`,
        order: (orderToken) => `?step=order#order=${orderToken}`,
        pay: (orderToken) => `?step=pay#order=${orderToken}`,
    },
    leaveTo: jest.fn(),
    navigate: jest.fn(),
    onShown: jest.fn(),
    takeNotice: jest.fn().mockReturnValue(null),
    scope: createScope(),
});

// В jsdom нет fetch: тесты экранов подставляют ответ публичного API.
export const mockFetch = (status: number, body: unknown): jest.Mock => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body, headers: new Headers() });
    Object.defineProperty(globalThis, 'fetch', { value: fetchMock, writable: true, configurable: true });
    return fetchMock;
};
