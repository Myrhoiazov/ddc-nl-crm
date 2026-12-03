import type { Prisma, PrismaClient } from '@prisma/client';
import { buildOrderHistory, type OrderHistoryEvent } from './order-history.policy';

// Заказы сеанса для персонала: кто купил, какие места и какие билеты выпущены.
// Токены и хеши билетов сюда не попадают — только короткий код для сверки на входе.

const sessionOrderSelect = {
    id: true,
    number: true,
    status: true,
    buyerName: true,
    buyerEmail: true,
    buyerPhone: true,
    totalCents: true,
    refundedCents: true,
    currency: true,
    createdAt: true,
    paidAt: true,
    items: {
        orderBy: { seatId: 'asc' },
        select: {
            id: true,
            status: true,
            sectionLabel: true,
            rowLabel: true,
            seatLabel: true,
            categoryName: true,
            priceCents: true,
            ticket: { select: { shortCode: true, status: true } },
        },
    },
    refunds: {
        orderBy: { id: 'asc' },
        select: { id: true, status: true, amountCents: true, reason: true, createdAt: true, completedAt: true },
    },
} as const satisfies Prisma.TicketOrderSelect;

export type SessionOrder = Prisma.TicketOrderGetPayload<{ select: typeof sessionOrderSelect }>;

// Оплаченные идут первыми: это и есть покупатели. Внутри группы — сначала новые.
const STATUS_ORDER: Record<string, number> = { PAID: 0, PARTIALLY_REFUNDED: 0, NEEDS_REVIEW: 1, PENDING_PAYMENT: 2 };
const LAST = 3;

export const sortSessionOrders = <T extends { status: string; createdAt: Date }>(orders: T[]): T[] => (
    [...orders].sort((first, second) => (
        (STATUS_ORDER[first.status] ?? LAST) - (STATUS_ORDER[second.status] ?? LAST)
        || second.createdAt.getTime() - first.createdAt.getTime()
    ))
);

// null — сеанса нет; пустой список — сеанс есть, заказов ещё не было.
export const listSessionOrders = async (prisma: PrismaClient, sessionId: number): Promise<SessionOrder[] | null> => {
    const session = await prisma.ticketSession.findUnique({ where: { id: sessionId }, select: { id: true } });
    if (!session) return null;
    const orders = await prisma.ticketOrder.findMany({ where: { sessionId }, select: sessionOrderSelect });
    return sortSessionOrders(orders);
};

// Поиск заказа по всему модулю: номер, email, имя покупателя или короткий код билета.

const SEARCH_LIMIT = 50;

const orderSessionSelect = {
    id: true,
    startsAt: true,
    event: { select: { title: true } },
} as const satisfies Prisma.TicketSessionSelect;

const foundOrderSelect = { ...sessionOrderSelect, session: { select: orderSessionSelect } } as const satisfies Prisma.TicketOrderSelect;

export type FoundOrder = Prisma.TicketOrderGetPayload<{ select: typeof foundOrderSelect }>;

// Номер заказа и код билета хранятся заглавными; имя и email сравнивает без учёта регистра сама MySQL.
const searchFilter = (query: string): Prisma.TicketOrderWhereInput => {
    const code = query.toUpperCase();
    return {
        OR: [
            { number: { contains: code } },
            { buyerEmail: { contains: query } },
            { buyerName: { contains: query } },
            { items: { some: { ticket: { shortCode: code } } } },
        ],
    };
};

export const searchOrders = (prisma: PrismaClient, query: string): Promise<FoundOrder[]> => prisma.ticketOrder.findMany({
    where: searchFilter(query), orderBy: { createdAt: 'desc' }, take: SEARCH_LIMIT, select: foundOrderSelect,
});

// Карточка заказа: тот же заказ, что в списке, плюс суммы, платежи и лента событий.
const orderCardSelect = {
    ...foundOrderSelect,
    subtotalCents: true,
    feeCents: true,
    locale: true,
    reviewReason: true,
    cancelledAt: true,
    items: {
        orderBy: { seatId: 'asc' },
        select: { ...sessionOrderSelect.items.select, ticket: { select: { id: true, shortCode: true, status: true, usedAt: true } } },
    },
    payments: {
        orderBy: { id: 'asc' },
        select: { molliePaymentId: true, status: true, method: true, amountCents: true, mollieMode: true, createdAt: true },
    },
    deliveries: {
        orderBy: { id: 'asc' },
        select: { type: true, status: true, recipientEmail: true, createdAt: true, sentAt: true, lastError: true },
    },
} as const satisfies Prisma.TicketOrderSelect;

type OrderCardRow = Prisma.TicketOrderGetPayload<{ select: typeof orderCardSelect }>;

export interface OrderCard {
    order: Omit<OrderCardRow, 'deliveries'>;
    history: OrderHistoryEvent[];
}

type CardTicket = NonNullable<OrderCardRow['items'][number]['ticket']>;

const ticketsOf = (order: OrderCardRow): CardTicket[] => (
    order.items.flatMap((item) => (item.ticket ? [item.ticket] : []))
);

// Отмены прохода записаны в аудит по билету; в ленту они попадают с кодом билета.
const findUndoneCheckIns = async (prisma: PrismaClient, tickets: CardTicket[]) => {
    if (tickets.length === 0) return [];
    const logs = await prisma.ticketAuditLog.findMany({
        where: { entityType: 'ticket', entityId: { in: tickets.map((ticket) => ticket.id) }, action: 'CHECK_IN_UNDONE' },
        select: { entityId: true, createdAt: true },
    });
    return logs.map((log) => ({
        createdAt: log.createdAt, shortCode: tickets.find((ticket) => ticket.id === log.entityId)?.shortCode ?? '',
    }));
};

export const getOrderCard = async (prisma: PrismaClient, orderId: number): Promise<OrderCard | null> => {
    const row = await prisma.ticketOrder.findUnique({ where: { id: orderId }, select: orderCardSelect });
    if (!row) return null;
    const tickets = ticketsOf(row);
    const undoneCheckIns = await findUndoneCheckIns(prisma, tickets);
    const { deliveries, ...order } = row;
    return { order, history: buildOrderHistory({ ...row, deliveries, tickets, undoneCheckIns }) };
};
