import type { Prisma, PrismaClient } from '@prisma/client';
import { buildBuyersCsv, buildSalesReport, type ReportOrder, type SalesReport, type SeatCounts } from './sales-report.policy';

// Отчёт о продажах сеанса: чтение из базы; все подсчёты — в sales-report.policy.

const reportOrderSelect = {
    number: true,
    status: true,
    reviewReason: true,
    buyerName: true,
    buyerEmail: true,
    buyerPhone: true,
    totalCents: true,
    feeCents: true,
    refundedCents: true,
    paidAt: true,
    items: {
        orderBy: { seatId: 'asc' },
        select: {
            status: true, sectionLabel: true, rowLabel: true, seatLabel: true, categoryName: true, priceCents: true,
            ticket: { select: { shortCode: true, status: true } },
            refund: { select: { status: true } },
        },
    },
} as const satisfies Prisma.TicketOrderSelect;

const sessionSelect = {
    id: true,
    startsAt: true,
    status: true,
    currency: true,
    event: { select: { title: true, slug: true } },
} as const satisfies Prisma.TicketSessionSelect;

type ReportSession = Prisma.TicketSessionGetPayload<{ select: typeof sessionSelect }>;

export interface SessionSalesReport extends SalesReport {
    session: ReportSession;
}

const findSession = (prisma: PrismaClient, sessionId: number) => (
    prisma.ticketSession.findUnique({ where: { id: sessionId }, select: sessionSelect })
);

const findOrders = (prisma: PrismaClient, sessionId: number): Promise<ReportOrder[]> => (
    prisma.ticketOrder.findMany({ where: { sessionId }, orderBy: { id: 'asc' }, select: reportOrderSelect })
);

const countSeats = async (prisma: PrismaClient, sessionId: number): Promise<Partial<SeatCounts>> => {
    const groups = await prisma.ticketSessionSeat.groupBy({ by: ['status'], where: { sessionId }, _count: { _all: true } });
    return Object.fromEntries(groups.map((group) => [group.status, group._count._all]));
};

// null — сеанса нет.
export const getSessionSalesReport = async (prisma: PrismaClient, sessionId: number): Promise<SessionSalesReport | null> => {
    const session = await findSession(prisma, sessionId);
    if (!session) return null;
    const [seats, orders] = await Promise.all([countSeats(prisma, sessionId), findOrders(prisma, sessionId)]);
    return { session, ...buildSalesReport(seats, orders) };
};

export interface BuyersExport {
    fileName: string;
    csv: string;
}

// Выгрузка с именами, почтой и телефонами покупателей — только для администратора (см. маршрут).
export const exportSessionBuyers = async (prisma: PrismaClient, sessionId: number): Promise<BuyersExport | null> => {
    const session = await findSession(prisma, sessionId);
    if (!session) return null;
    const day = session.startsAt.toISOString().slice(0, 10);
    return { fileName: `buyers-${session.event.slug}-${day}.csv`, csv: buildBuyersCsv(await findOrders(prisma, sessionId)) };
};
