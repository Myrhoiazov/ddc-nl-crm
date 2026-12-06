import { randomUUID } from 'crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { TicketPaymentGateway } from './payment.types';
import { orderStatusAfterRefund, planRefund, type RefundRejection } from './refund.policy';

// Возврат по заказу — ручное действие менеджера. Порядок шагов защищает и гостя, и деньги:
//   1. В одной транзакции билеты аннулируются, позиции снимаются, создаётся возврат PENDING.
//      По аннулированному билету уже не войти; использованный билет в возврат не попадает.
//   2. Деньги возвращает Mollie. Запрос несёт refundKey: повтор находит уже созданный возврат.
//   3. После ответа Mollie возврат закрывается, сумма учитывается в заказе, места уходят в продажу.
// Сбой на шаге 2 оставляет возврат FAILED: гость уже не войдёт, а менеджер повторяет возврат.

export interface RefundDeps {
    prisma: PrismaClient;
    gateway: TicketPaymentGateway;
    now?: () => Date;
}

export interface RefundInput {
    orderId: number;
    // Пусто — весь заказ.
    itemIds: number[];
    reason: string;
    actorId: number;
}

export type RefundOutcome =
    | { kind: 'completed'; refundId: number; amountCents: number }
    // Места и билеты сняты, но Mollie деньги не вернула: возврат нужно повторить.
    | { kind: 'failed'; refundId: number; amountCents: number }
    | { kind: 'rejected'; reason: RefundRejection | 'REFUND_NOT_FOUND' };

type Tx = Prisma.TransactionClient;

// Откат транзакции резервирования с понятной причиной. Причина читается по полю, а не через
// instanceof: при сборке в ES5 наследник Error теряет свой прототип.
interface RefundRefusal extends Error {
    refundRejection: RefundRejection;
}

const refuse = (reason: RefundRejection): RefundRefusal => Object.assign(new Error(reason), { refundRejection: reason });

const refusalOf = (error: unknown): RefundRejection | null => (
    (error as Partial<RefundRefusal> | null)?.refundRejection ?? null
);

const currentTime = (deps: RefundDeps) => (deps.now ? deps.now() : new Date());

const orderForRefundSelect = {
    id: true,
    status: true,
    reviewReason: true,
    totalCents: true,
    refundedCents: true,
    currency: true,
    items: { select: { id: true, status: true, priceCents: true, ticket: { select: { status: true } } } },
    refunds: { where: { status: { in: ['PENDING', 'FAILED'] } }, select: { amountCents: true } },
    payments: { where: { status: 'paid' }, select: { molliePaymentId: true, refundedCents: true } },
} as const satisfies Prisma.TicketOrderSelect;

type OrderForRefund = Prisma.TicketOrderGetPayload<{ select: typeof orderForRefundSelect }>;

const planFor = (order: OrderForRefund, itemIds: number[]) => planRefund({
    status: order.status,
    reviewReason: order.reviewReason,
    paymentRefundedCents: order.payments.reduce((total, payment) => total + payment.refundedCents, 0),
    totalCents: order.totalCents,
    refundedCents: order.refundedCents,
    unsettledCents: order.refunds.reduce((total, refund) => total + refund.amountCents, 0),
    items: order.items.map((item) => ({ id: item.id, status: item.status, priceCents: item.priceCents, ticketStatus: item.ticket?.status ?? null })),
}, itemIds);

interface Reservation {
    refundId: number;
    amountCents: number;
}

// Условные UPDATE: если позицию успели вернуть или по билету успели пройти, меняется меньше
// строк, чем выбрано, — и вся транзакция откатывается.
const claimItemsAndTickets = async (tx: Tx, refundId: number, itemIds: number[], now: Date) => {
    const items = await tx.ticketOrderItem.updateMany({
        where: { id: { in: itemIds }, status: 'ACTIVE' },
        data: { status: 'REFUNDED', refundId },
    });
    if (items.count !== itemIds.length) throw refuse('ITEM_NOT_REFUNDABLE');
    // Аннулируется ровно столько билетов, сколько их у выбранных мест. Если по одному успели
    // пройти (даже между чтением заказа и этим UPDATE), действующих окажется меньше — и возврат
    // откатывается целиком: использованный билет не возвращается.
    const tickets = await tx.ticket.count({ where: { orderItemId: { in: itemIds } } });
    const voided = await tx.ticket.updateMany({
        where: { orderItemId: { in: itemIds }, status: 'VALID' },
        data: { status: 'VOID', voidedAt: now, voidReason: 'REFUND' },
    });
    if (voided.count !== tickets) throw refuse('TICKET_USED');
};

const reserveInTransaction = async (tx: Tx, input: RefundInput, now: Date): Promise<Reservation> => {
    const order = await tx.ticketOrder.findUnique({ where: { id: input.orderId }, select: orderForRefundSelect });
    if (!order) throw refuse('ORDER_NOT_FOUND');
    const plan = planFor(order, input.itemIds);
    if (plan.kind === 'rejected') throw refuse(plan.reason);
    if (!order.payments.some((payment) => payment.molliePaymentId)) throw refuse('PAYMENT_NOT_FOUND');

    const refund = await tx.ticketRefund.create({
        data: {
            orderId: order.id, refundKey: randomUUID(), amountCents: plan.amountCents, currency: order.currency,
            reason: input.reason, createdById: input.actorId,
        },
        select: { id: true },
    });
    await claimItemsAndTickets(tx, refund.id, plan.itemIds, now);
    return { refundId: refund.id, amountCents: plan.amountCents };
};

const refundForExecutionSelect = {
    id: true,
    status: true,
    refundKey: true,
    amountCents: true,
    currency: true,
    reason: true,
    createdById: true,
    order: {
        select: {
            id: true,
            number: true,
            payments: { where: { status: 'paid' }, select: { molliePaymentId: true, mollieMode: true } },
        },
    },
    items: { select: { id: true } },
} as const satisfies Prisma.TicketRefundSelect;

type RefundForExecution = Prisma.TicketRefundGetPayload<{ select: typeof refundForExecutionSelect }>;

const MAX_ERROR_LENGTH = 250;

const markFailed = (prisma: PrismaClient, refundId: number, error: unknown) => prisma.ticketRefund.updateMany({
    where: { id: refundId, status: { in: ['PENDING', 'FAILED'] } },
    data: { status: 'FAILED', lastError: (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH) },
});

// Закрытие возврата после ответа Mollie. Условный переход делает повтор безвредным.
const finalizeInTransaction = async (tx: Tx, refund: RefundForExecution, mollieRefundId: string, now: Date) => {
    const closed = await tx.ticketRefund.updateMany({
        where: { id: refund.id, status: { in: ['PENDING', 'FAILED'] } },
        data: { status: 'COMPLETED', mollieRefundId, completedAt: now, lastError: null },
    });
    if (closed.count !== 1) return;

    const itemIds = refund.items.map((item) => item.id);
    const activeLeft = await tx.ticketOrderItem.count({ where: { orderId: refund.order.id, status: 'ACTIVE' } });
    await tx.ticketOrder.update({
        where: { id: refund.order.id },
        data: { refundedCents: { increment: refund.amountCents }, status: orderStatusAfterRefund(activeLeft) },
    });
    // Возвращённые места снова свободны.
    await tx.ticketSessionSeat.updateMany({
        where: { orderItemId: { in: itemIds } },
        data: { status: 'AVAILABLE', orderItemId: null, version: { increment: 1 } },
    });
    await tx.ticketAuditLog.create({
        data: {
            entityType: 'order', entityId: refund.order.id, action: 'REFUNDED', actorId: refund.createdById,
            newValues: { refundId: refund.id, amountCents: refund.amountCents, itemIds, reason: refund.reason, mollieRefundId },
        },
    });
};

const executeRefund = async (deps: RefundDeps, refundId: number): Promise<RefundOutcome> => {
    const refund = await deps.prisma.ticketRefund.findUnique({ where: { id: refundId }, select: refundForExecutionSelect });
    if (!refund) return { kind: 'rejected', reason: 'REFUND_NOT_FOUND' };
    const summary = { refundId: refund.id, amountCents: refund.amountCents };
    if (refund.status === 'COMPLETED') return { kind: 'completed', ...summary };

    const payment = refund.order.payments.find((candidate) => candidate.molliePaymentId);
    try {
        if (!payment?.molliePaymentId || !deps.gateway.refundPayment) throw new Error('Refunds are not available for this payment');
        const remote = await deps.gateway.refundPayment({
            molliePaymentId: payment.molliePaymentId, mode: payment.mollieMode, amountCents: refund.amountCents,
            currency: refund.currency, refundKey: refund.refundKey, description: `Refund ${refund.order.number}`,
        });
        await deps.prisma.$transaction((tx) => finalizeInTransaction(tx, refund, remote.id, currentTime(deps)));
        return { kind: 'completed', ...summary };
    } catch (error) {
        await markFailed(deps.prisma, refund.id, error);
        return { kind: 'failed', ...summary };
    }
};

export const requestRefund = async (deps: RefundDeps, input: RefundInput): Promise<RefundOutcome> => {
    let reservation: Reservation;
    try {
        reservation = await deps.prisma.$transaction((tx) => reserveInTransaction(tx, input, currentTime(deps)));
    } catch (error) {
        const reason = refusalOf(error);
        if (reason) return { kind: 'rejected', reason };
        throw error;
    }
    return executeRefund(deps, reservation.refundId);
};

// Повтор возврата, который не дошёл до Mollie или не был подтверждён.
export const retryRefund = (deps: RefundDeps, refundId: number): Promise<RefundOutcome> => executeRefund(deps, refundId);
