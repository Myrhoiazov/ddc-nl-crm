import { ApiError } from '../api';

// Что означает отказ сервера при удержании мест — в терминах, понятных экрану.

export type HoldFailure =
    // Часть мест успел занять другой покупатель.
    | { kind: 'unavailable'; seatIds: number[] }
    // Удержание по этому ключу уже истекло или отменено: места нужно выбрать заново.
    | { kind: 'ended' }
    | { kind: 'closed' }
    | { kind: 'busy' }
    | { kind: 'failed' };

const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;

const readSeatIds = (value: unknown): number[] | null => (
    Array.isArray(value) && value.every((item) => typeof item === 'number') ? value : null
);

const describeConflict = (body: Record<string, unknown>): HoldFailure => {
    const seatIds = readSeatIds(body.unavailableSeatIds);
    if (seatIds) return { kind: 'unavailable', seatIds };
    if (body.reason === 'REQUEST_KEY_REUSED') return { kind: 'ended' };
    return body.reason === 'SALES_CLOSED' ? { kind: 'closed' } : { kind: 'failed' };
};

export const describeHoldFailure = (error: unknown): HoldFailure => {
    if (!(error instanceof ApiError)) return { kind: 'failed' };
    if (error.status === HTTP_CONFLICT) return describeConflict(error.body);
    return error.status === HTTP_TOO_MANY_REQUESTS ? { kind: 'busy' } : { kind: 'failed' };
};
