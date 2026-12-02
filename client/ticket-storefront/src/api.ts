import type {
    CheckoutRequest, CheckoutResult, PublicEvent, PublicOrder, PublicSession, SeatHold, StorefrontConfig,
} from './types';

// Витрина живёт на том же origin, что и API: CORS не открыт, cookie не нужны.
const API_ROOT = '/api/v1/ticketing/public';

export class ApiError extends Error {
    constructor(public readonly status: number, public readonly body: Record<string, unknown> = {}) {
        super(`Ticketing API answered ${status}`);
    }
}

const readBody = async (response: Response): Promise<Record<string, unknown>> => {
    try {
        return (await response.json()) as Record<string, unknown>;
    } catch {
        return {};
    }
};

const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await fetch(`${API_ROOT}${path}`, {
        ...init,
        credentials: 'omit',
        headers: { Accept: 'application/json', ...init.headers },
    });
    if (!response.ok) throw new ApiError(response.status, await readBody(response));
    return response;
};

const apiGet = async <T>(path: string, headers: Record<string, string> = {}): Promise<T> => (
    (await request(path, { headers })).json() as Promise<T>
);

const apiPost = (path: string, body: unknown, init: RequestInit = {}): Promise<Response> => request(path, {
    ...init,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

export const fetchConfig = () => apiGet<StorefrontConfig>('/config');

export const fetchEvent = (slug: string) => apiGet<PublicEvent>(`/events/${encodeURIComponent(slug)}`);

export const fetchSession = (sessionId: number) => apiGet<PublicSession>(`/sessions/${sessionId}`);

// Заголовок Date округлён вниз до секунды: середина секунды даёт ошибку не больше половины.
const DATE_HEADER_MIDPOINT_MS = 500;

// Часы устройства могут врать: срок удержания сверяется с временем сервера из заголовка Date.
const readServerTime = (response: Response): number => {
    const stamp = Date.parse(response.headers?.get?.('Date') ?? '');
    return Number.isNaN(stamp) ? Date.now() : stamp + DATE_HEADER_MIDPOINT_MS;
};

export interface HoldRequest {
    sessionId: number;
    seatIds: number[];
    // Повтор с тем же ключом и теми же местами возвращает то же удержание, а не конфликт.
    requestKey: string;
}

export const createHold = async ({ sessionId, seatIds, requestKey }: HoldRequest): Promise<SeatHold> => {
    const response = await apiPost(`/sessions/${sessionId}/holds`, { seatIds, requestKey });
    const hold = (await response.json()) as Omit<SeatHold, 'clockOffsetMs'>;
    return { ...hold, clockOffsetMs: readServerTime(response) - Date.now() };
};

export const releaseHold = async (holdToken: string): Promise<void> => {
    // keepalive: отказ от мест должен дойти, даже если страница в этот момент закрывается.
    await apiPost('/holds/release', { holdToken }, { keepalive: true });
};

// Суммы и места в запросе не передаются: заказ собирается на сервере из удержания.
export const createOrder = async ({ holdToken, buyer, captchaToken }: CheckoutRequest): Promise<CheckoutResult> => {
    const body = { holdToken, buyer, acceptTerms: true, ...(captchaToken ? { captchaToken } : {}) };
    return (await apiPost('/orders', body)).json() as Promise<CheckoutResult>;
};

// Токен заказа уходит заголовком, а не в адресе: адреса попадают в журналы.
export const fetchOrder = async (orderToken: string): Promise<PublicOrder> => (
    (await apiGet<{ order: PublicOrder }>('/orders/current', { 'X-Ticketing-Order-Token': orderToken })).order
);
