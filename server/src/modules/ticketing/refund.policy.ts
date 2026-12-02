// Чистые правила возврата: что можно вернуть и сколько. Без I/O.

export type RefundRejection =
    | 'ORDER_NOT_FOUND'
    // Возвращать можно только оплаченный заказ (в том числе уже частично возвращённый).
    | 'ORDER_NOT_REFUNDABLE'
    | 'PAYMENT_NOT_FOUND'
    | 'NOTHING_TO_REFUND'
    // Позиция не из этого заказа либо уже возвращена.
    | 'ITEM_NOT_REFUNDABLE'
    // По билету уже прошли на вход: такой билет не возвращается.
    | 'TICKET_USED';

export interface RefundableItem {
    id: number;
    status: string;
    priceCents: number;
    ticketStatus: string | null;
}

export interface RefundableOrder {
    status: string;
    totalCents: number;
    refundedCents: number;
    // Сумма возвратов, которые начаты, но ещё не подтверждены Mollie.
    unsettledCents: number;
    items: RefundableItem[];
}

export type RefundPlan =
    | { kind: 'ok'; itemIds: number[]; amountCents: number }
    | { kind: 'rejected'; reason: RefundRejection };

const REFUNDABLE_ORDER_STATUSES = ['PAID', 'PARTIALLY_REFUNDED'];

const rejected = (reason: RefundRejection): RefundPlan => ({ kind: 'rejected', reason });

const isActive = (item: RefundableItem): boolean => item.status === 'ACTIVE';

// Пустой выбор означает «весь заказ»: все позиции, которые ещё не возвращены.
const selectItems = (order: RefundableOrder, itemIds: number[]): RefundableItem[] | null => {
    if (itemIds.length === 0) return order.items.filter(isActive);
    const unique = Array.from(new Set(itemIds));
    const selected = unique.map((id) => order.items.find((item) => item.id === id));
    return selected.every((item): item is RefundableItem => Boolean(item)) ? selected as RefundableItem[] : null;
};

const checkItems = (selected: RefundableItem[] | null): RefundRejection | null => {
    if (!selected) return 'ITEM_NOT_REFUNDABLE';
    if (selected.length === 0) return 'NOTHING_TO_REFUND';
    if (!selected.every(isActive)) return 'ITEM_NOT_REFUNDABLE';
    return selected.some((item) => item.ticketStatus === 'USED') ? 'TICKET_USED' : null;
};

// Когда возвращаются все оставшиеся позиции, возвращается весь остаток заказа вместе со сбором;
// при возврате части — только цены выбранных мест. Так сумма возвратов не превысит оплаченную.
const refundAmount = (order: RefundableOrder, selected: RefundableItem[]): number => {
    const remainingActive = order.items.filter(isActive).length;
    return selected.length === remainingActive
        ? order.totalCents - order.refundedCents - order.unsettledCents
        : selected.reduce((total, item) => total + item.priceCents, 0);
};

export const planRefund = (order: RefundableOrder, itemIds: number[]): RefundPlan => {
    if (!REFUNDABLE_ORDER_STATUSES.includes(order.status)) return rejected('ORDER_NOT_REFUNDABLE');
    const selected = selectItems(order, itemIds);
    const refusal = checkItems(selected);
    if (refusal || !selected) return rejected(refusal ?? 'ITEM_NOT_REFUNDABLE');
    const amountCents = refundAmount(order, selected);
    return amountCents > 0 ? { kind: 'ok', itemIds: selected.map((item) => item.id), amountCents } : rejected('NOTHING_TO_REFUND');
};

// Заказ без действующих позиций возвращён полностью.
export const orderStatusAfterRefund = (activeItemsLeft: number): 'REFUNDED' | 'PARTIALLY_REFUNDED' => (
    activeItemsLeft === 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
);
