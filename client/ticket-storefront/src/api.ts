import type { PublicEvent, PublicSession } from './types';

// Витрина живёт на том же origin, что и API: CORS не открыт, cookie не нужны.
const API_ROOT = '/api/v1/ticketing/public';

export class ApiError extends Error {
    constructor(public readonly status: number) {
        super(`Ticketing API answered ${status}`);
    }
}

const apiGet = async <T>(path: string): Promise<T> => {
    const response = await fetch(`${API_ROOT}${path}`, {
        credentials: 'omit',
        headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new ApiError(response.status);
    return response.json() as Promise<T>;
};

export const fetchEvent = (slug: string) => apiGet<PublicEvent>(`/events/${encodeURIComponent(slug)}`);

export const fetchSession = (sessionId: number) => apiGet<PublicSession>(`/sessions/${sessionId}`);
