import { createScope, type ScreenContext } from './context';
import { messagesFor } from './i18n';
import type { Locale } from './types';

export const createTestContext = (locale: Locale = 'en'): ScreenContext & { navigate: jest.Mock } => ({
    locale,
    messages: messagesFor(locale),
    links: { event: () => '?event=spring-gala', session: (sessionId) => `?event=spring-gala&session=${sessionId}` },
    navigate: jest.fn(),
    onShown: jest.fn(),
    scope: createScope(),
});

// В jsdom нет fetch: тесты экранов подставляют ответ публичного API.
export const mockFetch = (status: number, body: unknown): jest.Mock => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });
    Object.defineProperty(globalThis, 'fetch', { value: fetchMock, writable: true, configurable: true });
    return fetchMock;
};
