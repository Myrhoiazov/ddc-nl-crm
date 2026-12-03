// История заказа для карточки в CRM: одна лента событий из дат, разбросанных по заказу,
// платежам, письмам, возвратам и билетам. Чистые функции, без I/O.

export type OrderHistoryKind =
    | 'ORDER_CREATED'
    | 'PAYMENT_STARTED'
    | 'PAID'
    | 'CANCELLED'
    | 'EMAIL_QUEUED'
    | 'EMAIL_SENT'
    | 'EMAIL_FAILED'
    | 'REFUND_REQUESTED'
    // Mollie не подтвердила возврат: деньги не вернулись.
    | 'REFUND_FAILED'
    | 'REFUND_COMPLETED'
    | 'CHECKED_IN'
    | 'CHECK_IN_UNDONE';

export interface OrderHistoryEvent {
    at: Date;
    kind: OrderHistoryKind;
    paymentId?: string | null;
    emailType?: string;
    amountCents?: number;
    reason?: string;
    ticketCode?: string;
    error?: string | null;
}

export interface OrderHistorySource {
    createdAt: Date;
    paidAt: Date | null;
    cancelledAt: Date | null;
    payments: { createdAt: Date; molliePaymentId: string | null }[];
    deliveries: { type: string; status: string; createdAt: Date; sentAt: Date | null; lastError: string | null }[];
    refunds: { status: string; amountCents: number; reason: string; createdAt: Date; completedAt: Date | null }[];
    tickets: { shortCode: string; usedAt: Date | null }[];
    undoneCheckIns: { createdAt: Date; shortCode: string }[];
}

const orderEvents = (source: OrderHistorySource): OrderHistoryEvent[] => {
    const events: OrderHistoryEvent[] = [{ at: source.createdAt, kind: 'ORDER_CREATED' }];
    if (source.paidAt) events.push({ at: source.paidAt, kind: 'PAID' });
    if (source.cancelledAt) events.push({ at: source.cancelledAt, kind: 'CANCELLED' });
    return events;
};

const paymentEvents = (source: OrderHistorySource): OrderHistoryEvent[] => source.payments.map((payment) => (
    { at: payment.createdAt, kind: 'PAYMENT_STARTED', paymentId: payment.molliePaymentId }
));

// Одно письмо — одно событие в его нынешнем состоянии: отправлено, не доставлено или ещё в очереди.
const deliveryEvent = (delivery: OrderHistorySource['deliveries'][number]): OrderHistoryEvent => {
    if (delivery.sentAt) return { at: delivery.sentAt, kind: 'EMAIL_SENT', emailType: delivery.type };
    if (delivery.status === 'FAILED') return { at: delivery.createdAt, kind: 'EMAIL_FAILED', emailType: delivery.type, error: delivery.lastError };
    return { at: delivery.createdAt, kind: 'EMAIL_QUEUED', emailType: delivery.type };
};

const refundEvents = (refund: OrderHistorySource['refunds'][number]): OrderHistoryEvent[] => {
    const summary = { amountCents: refund.amountCents, reason: refund.reason };
    const requested: OrderHistoryEvent = { at: refund.createdAt, kind: refund.status === 'FAILED' ? 'REFUND_FAILED' : 'REFUND_REQUESTED', ...summary };
    return refund.completedAt ? [requested, { at: refund.completedAt, kind: 'REFUND_COMPLETED', ...summary }] : [requested];
};

const ticketEvents = (source: OrderHistorySource): OrderHistoryEvent[] => [
    ...source.tickets.flatMap((ticket): OrderHistoryEvent[] => (
        ticket.usedAt ? [{ at: ticket.usedAt, kind: 'CHECKED_IN', ticketCode: ticket.shortCode }] : []
    )),
    ...source.undoneCheckIns.map((undone): OrderHistoryEvent => (
        { at: undone.createdAt, kind: 'CHECK_IN_UNDONE', ticketCode: undone.shortCode }
    )),
];

// От старых событий к новым; события одного момента остаются в порядке причин и следствий.
export const buildOrderHistory = (source: OrderHistorySource): OrderHistoryEvent[] => [
    ...orderEvents(source),
    ...paymentEvents(source),
    ...source.deliveries.map(deliveryEvent),
    ...source.refunds.flatMap(refundEvents),
    ...ticketEvents(source),
]
    .map((event, index) => ({ event, index }))
    .sort((first, second) => first.event.at.getTime() - second.event.at.getTime() || first.index - second.index)
    .map(({ event }) => event);

const MIN_QUERY_LENGTH = 3;
const MAX_QUERY_LENGTH = 100;

// Запрос поиска заказа: короче трёх знаков — слишком широкий, чтобы показывать чужие данные списком.
export const parseOrderQuery = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const query = raw.trim().replace(/\s+/g, ' ');
    return query.length >= MIN_QUERY_LENGTH && query.length <= MAX_QUERY_LENGTH ? query : null;
};
