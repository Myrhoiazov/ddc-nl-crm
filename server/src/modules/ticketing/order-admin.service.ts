import type { Prisma, PrismaClient } from '@prisma/client';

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
