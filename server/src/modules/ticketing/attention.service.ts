import type { Prisma, PrismaClient } from '@prisma/client';
import { isLateRefundOpen } from './refund.policy';

// «Требуют внимания»: то, что система не решает сама и что без человека останется висеть.
//   1. Заказы на ручном разборе (NEEDS_REVIEW) — деньги и места разошлись.
//   2. Возвраты, которые Mollie не подтвердила: билеты уже аннулированы, а деньги не вернулись.

// Возврат PENDING живёт секунды, пока идёт запрос в Mollie. Если он старше — запрос оборвался.
const STUCK_PENDING_MS = 5 * 60_000;
const LIST_LIMIT = 200;

const sessionSelect = {
    id: true,
    startsAt: true,
    event: { select: { title: true } },
} as const satisfies Prisma.TicketSessionSelect;

const reviewOrderSelect = {
    id: true,
    number: true,
    buyerName: true,
    buyerEmail: true,
    buyerPhone: true,
    totalCents: true,
    currency: true,
    reviewReason: true,
    createdAt: true,
    updatedAt: true,
    session: { select: sessionSelect },
    // Последний платёж первым: по нему видно, что на самом деле знает Mollie.
    payments: {
        orderBy: { id: 'desc' },
        select: {
            molliePaymentId: true, status: true, amountCents: true, method: true, paidAt: true,
            refundedCents: true, chargedBackCents: true, mollieMode: true,
        },
    },
    refunds: { select: { id: true, status: true } },
} as const satisfies Prisma.TicketOrderSelect;

type ReviewOrderRow = Prisma.TicketOrderGetPayload<{ select: typeof reviewOrderSelect }>;

export type ReviewOrder = Omit<ReviewOrderRow, 'refunds'> & {
    // Деньги можно вернуть прямо из CRM; иначе заказ разбирается в кабинете Mollie.
    refundable: boolean;
    // Возврат уже начат: его судьба видна в списке возвратов.
    refundStarted: boolean;
};

const stuckRefundSelect = {
    id: true,
    status: true,
    amountCents: true,
    currency: true,
    reason: true,
    lastError: true,
    createdAt: true,
    order: { select: { id: true, number: true, status: true, buyerName: true, buyerEmail: true, session: { select: sessionSelect } } },
} as const satisfies Prisma.TicketRefundSelect;

export type StuckRefund = Prisma.TicketRefundGetPayload<{ select: typeof stuckRefundSelect }>;

export interface AttentionList {
    orders: ReviewOrder[];
    refunds: StuckRefund[];
}

export const stuckRefundFilter = (now: Date): Prisma.TicketRefundWhereInput => ({
    OR: [
        { status: 'FAILED' },
        { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - STUCK_PENDING_MS) } },
    ],
});

export const toReviewOrder = ({ refunds, ...order }: ReviewOrderRow): ReviewOrder => ({
    ...order,
    refundStarted: refunds.length > 0,
    refundable: refunds.length === 0
        && order.payments.some((payment) => (
            payment.status === 'paid' && Boolean(payment.molliePaymentId) && isLateRefundOpen(order.reviewReason, payment.refundedCents)
        )),
});

export const listAttention = async (prisma: PrismaClient, now: Date): Promise<AttentionList> => {
    const [orders, refunds] = await Promise.all([
        prisma.ticketOrder.findMany({
            where: { status: 'NEEDS_REVIEW' }, orderBy: { updatedAt: 'desc' }, take: LIST_LIMIT, select: reviewOrderSelect,
        }),
        prisma.ticketRefund.findMany({
            where: stuckRefundFilter(now), orderBy: { createdAt: 'desc' }, take: LIST_LIMIT, select: stuckRefundSelect,
        }),
    ]);
    return { orders: orders.map(toReviewOrder), refunds };
};

// Число для бейджа в меню. Зависший возврат заказа на разборе не считается второй раз:
// это одна и та же проблема одного заказа.
export const countAttention = async (prisma: PrismaClient, now: Date): Promise<number> => {
    const [orders, refunds] = await Promise.all([
        prisma.ticketOrder.count({ where: { status: 'NEEDS_REVIEW' } }),
        prisma.ticketRefund.count({ where: { ...stuckRefundFilter(now), order: { status: { not: 'NEEDS_REVIEW' } } } }),
    ]);
    return orders + refunds;
};
