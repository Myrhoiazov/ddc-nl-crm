import type { PublicOrder } from '../types';

// Что показать покупателю по заказу. Решает только ответ сервера: адрес страницы статус не задаёт.

export type OrderView = 'awaiting' | 'paid' | 'expired' | 'cancelled' | 'review' | 'refunded';

const VIEW_BY_STATUS: Record<string, OrderView> = {
    PAID: 'paid',
    // Часть мест возвращена, но оставшиеся билеты действуют.
    PARTIALLY_REFUNDED: 'paid',
    EXPIRED: 'expired',
    CANCELLED: 'cancelled',
    NEEDS_REVIEW: 'review',
    REFUNDED: 'refunded',
};

// Неизвестный статус безопаснее всего показать как ручную проверку: без оплаты и без билетов.
export const orderViewOf = (order: Pick<PublicOrder, 'status'>): OrderView => (
    order.status === 'PENDING_PAYMENT' ? 'awaiting' : VIEW_BY_STATUS[order.status] ?? 'review'
);

const FAST_POLLS = 20;
const FAST_DELAY_MS = 3_000;
const SLOW_POLLS = 12;
const SLOW_DELAY_MS = 10_000;

// Подтверждение оплаты обычно приходит за секунды: минуту опрос частый, ещё две — редкий,
// дальше страница перестаёт опрашивать и предлагает обновить статус вручную.
export const statusPollDelay = (attempt: number): number | null => {
    if (attempt < FAST_POLLS) return FAST_DELAY_MS;
    return attempt < FAST_POLLS + SLOW_POLLS ? SLOW_DELAY_MS : null;
};
