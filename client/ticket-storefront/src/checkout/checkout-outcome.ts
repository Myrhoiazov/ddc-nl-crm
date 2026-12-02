import { ApiError } from '../api';

// Что означает отказ сервера при оформлении заказа — чтобы покупатель понял, что делать дальше.

export type CheckoutFailure =
    // Удержание истекло или отменено: места нужно выбрать заново.
    | 'holdGone'
    | 'closed'
    | 'captcha'
    | 'busy'
    | 'paymentUnavailable'
    | 'invalid'
    | 'failed';

const FAILURE_BY_STATUS: Record<number, CheckoutFailure> = {
    400: 'invalid',
    403: 'captcha',
    404: 'holdGone',
    409: 'closed',
    410: 'holdGone',
    429: 'busy',
    503: 'paymentUnavailable',
};

export const describeCheckoutFailure = (error: unknown): CheckoutFailure => (
    (error instanceof ApiError ? FAILURE_BY_STATUS[error.status] : undefined) ?? 'failed'
);
