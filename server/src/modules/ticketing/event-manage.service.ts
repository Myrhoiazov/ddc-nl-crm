import { removeTicketImageFile } from './ticket-image.service';
import { Prisma, PrismaClient, TicketEventStatus, TicketSessionStatus } from '@prisma/client';
import { checkPriceCoverage, isSalesWindowValid } from './event.policy';
import type { UpdateEventInput, UpdateSessionInput } from './manage.schema';

// Правка, скрытие и удаление событий и сеансов. Всё, что уже продано, защищено: заказ хранит
// снимок события и времени, поэтому после первой продажи время сеанса и состав не меняются,
// а удалить можно только то, по чему заказов нет.

export type ManageRejection =
    | 'NOT_FOUND'
    // По сеансу есть заказы: удаление и перенос времени запрещены.
    | 'HAS_ORDERS'
    | 'INVALID_SALES_WINDOW'
    // Цены меняются только у черновика: у сеанса в продаже они уже записаны в места.
    | 'PRICES_LOCKED'
    | 'PRICE_MISMATCH';

export type ManageResult = { kind: 'ok' } | { kind: 'rejected'; reason: ManageRejection };

const OK: ManageResult = { kind: 'ok' };
const rejected = (reason: ManageRejection): ManageResult => ({ kind: 'rejected', reason });

// MySQL отклоняет удаление строки, на которую кто-то ссылается (заказ успел появиться между
// проверкой и удалением): для вызывающего это тот же отказ «есть заказы».
const FOREIGN_KEY_VIOLATION = 'P2003';

const isForeignKeyViolation = (error: unknown): boolean => (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === FOREIGN_KEY_VIOLATION
);

const RECORD_NOT_FOUND = 'P2025';

const isRecordNotFound = (error: unknown): boolean => (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === RECORD_NOT_FOUND
);

export const updateEvent = async (prisma: PrismaClient, eventId: number, input: UpdateEventInput): Promise<ManageResult> => {
    const data: Prisma.TicketEventUpdateManyMutationInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.description !== undefined) data.description = input.description || null;
    if (input.refundPolicyUrl !== undefined) data.refundPolicyUrl = input.refundPolicyUrl || null;
    // Slug не меняется: на него уже может ссылаться страница сайта.
    const updated = await prisma.ticketEvent.updateMany({ where: { id: eventId }, data });
    return updated.count === 1 ? OK : rejected('NOT_FOUND');
};

const PUBLIC_SESSION_STATUSES = [TicketSessionStatus.ON_SALE, TicketSessionStatus.PAUSED, TicketSessionStatus.CLOSED];

const showEvent = async (prisma: PrismaClient, eventId: number): Promise<number> => {
    const publicSessions = await prisma.ticketSession.count({ where: { eventId, status: { in: PUBLIC_SESSION_STATUSES } } });
    // Событие без опубликованных сеансов возвращается в черновик: показывать покупателю нечего.
    const status = publicSessions > 0 ? TicketEventStatus.PUBLISHED : TicketEventStatus.DRAFT;
    return (await prisma.ticketEvent.updateMany({ where: { id: eventId, status: TicketEventStatus.ARCHIVED }, data: { status } })).count;
};

const hideEvent = async (prisma: PrismaClient, eventId: number): Promise<number> => (
    (await prisma.ticketEvent.updateMany({
        where: { id: eventId, status: { not: TicketEventStatus.ARCHIVED } },
        data: { status: TicketEventStatus.ARCHIVED },
    })).count
);

// Скрытое событие для покупателя неотличимо от несуществующего; заказы и билеты сохраняются.
// Повтор безвреден: уже скрытое или уже показанное событие остаётся как есть.
export const setEventHidden = async (prisma: PrismaClient, eventId: number, hidden: boolean): Promise<ManageResult> => {
    const exists = await prisma.ticketEvent.count({ where: { id: eventId } });
    if (exists === 0) return rejected('NOT_FOUND');
    await (hidden ? hideEvent(prisma, eventId) : showEvent(prisma, eventId));
    return OK;
};

const countOrders = (tx: Prisma.TransactionClient, sessionIds: number[]): Promise<number> => (
    tx.ticketOrder.count({ where: { sessionId: { in: sessionIds } } })
);

// Места и удержания сеанса удаляются раньше самого сеанса: они ссылаются на него без каскада.
const deleteSessions = async (tx: Prisma.TransactionClient, sessionIds: number[]) => {
    await tx.ticketSessionSeat.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.ticketHold.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.ticketSession.deleteMany({ where: { id: { in: sessionIds } } });
};

const runDeletion = async (prisma: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<ManageResult>): Promise<ManageResult> => {
    try {
        return await prisma.$transaction(work);
    } catch (error) {
        if (isForeignKeyViolation(error)) return rejected('HAS_ORDERS');
        throw error;
    }
};

export const deleteSession = (prisma: PrismaClient, sessionId: number): Promise<ManageResult> => runDeletion(prisma, async (tx) => {
    const session = await tx.ticketSession.findUnique({ where: { id: sessionId }, select: { id: true } });
    if (!session) return rejected('NOT_FOUND');
    if (await countOrders(tx, [sessionId]) > 0) return rejected('HAS_ORDERS');
    await deleteSessions(tx, [sessionId]);
    return OK;
});

const deleteEventRows = (prisma: PrismaClient, eventId: number): Promise<ManageResult> => runDeletion(prisma, async (tx) => {
    const event = await tx.ticketEvent.findUnique({ where: { id: eventId }, select: { sessions: { select: { id: true } } } });
    if (!event) return rejected('NOT_FOUND');
    const sessionIds = event.sessions.map((session) => session.id);
    if (await countOrders(tx, sessionIds) > 0) return rejected('HAS_ORDERS');
    await deleteSessions(tx, sessionIds);
    await tx.ticketEvent.delete({ where: { id: eventId } });
    return OK;
});

// Картинка билета удаляется вместе с событием, но только после того, как строки действительно удалены.
export const deleteEvent = async (prisma: PrismaClient, eventId: number): Promise<ManageResult> => {
    const event = await prisma.ticketEvent.findUnique({ where: { id: eventId }, select: { ticketImageFile: true } });
    const result = await deleteEventRows(prisma, eventId);
    if (result.kind === 'ok' && event?.ticketImageFile) await removeTicketImageFile(event.ticketImageFile);
    return result;
};

const sessionForUpdateSelect = {
    status: true,
    startsAt: true,
    salesStartAt: true,
    salesEndAt: true,
    seatMap: { select: { categories: { select: { id: true } } } },
    _count: { select: { orders: true } },
} as const;

type SessionForUpdate = Prisma.TicketSessionGetPayload<{ select: typeof sessionForUpdateSelect }>;

const toDate = (value: string | null): Date | null => (value ? new Date(value) : null);

const mergeWindow = (session: SessionForUpdate, input: UpdateSessionInput) => ({
    startsAt: input.startsAt !== undefined ? new Date(input.startsAt) : session.startsAt,
    salesStartAt: input.salesStartAt !== undefined ? toDate(input.salesStartAt) : session.salesStartAt,
    salesEndAt: input.salesEndAt !== undefined ? toDate(input.salesEndAt) : session.salesEndAt,
});

const movesStart = (session: SessionForUpdate, input: UpdateSessionInput): boolean => (
    input.startsAt !== undefined && new Date(input.startsAt).getTime() !== session.startsAt.getTime()
);

const checkPrices = (session: SessionForUpdate, input: UpdateSessionInput): ManageRejection | null => {
    if (!input.prices) return null;
    if (session.status !== TicketSessionStatus.DRAFT) return 'PRICES_LOCKED';
    const coverage = checkPriceCoverage(session.seatMap.categories.map((category) => category.id), input.prices);
    return coverage.kind === 'ok' ? null : 'PRICE_MISMATCH';
};

const checkSessionUpdate = (session: SessionForUpdate | null, input: UpdateSessionInput): ManageRejection | null => {
    if (!session) return 'NOT_FOUND';
    // В билетах и письмах уже стоит прежнее время: перенос проданного сеанса — отдельная операция.
    if (session._count.orders > 0 && movesStart(session, input)) return 'HAS_ORDERS';
    if (!isSalesWindowValid(mergeWindow(session, input))) return 'INVALID_SALES_WINDOW';
    return checkPrices(session, input);
};

const buildSessionData = (session: SessionForUpdate, input: UpdateSessionInput): Prisma.TicketSessionUpdateInput => ({
    ...mergeWindow(session, input),
    ...(input.doorsAt !== undefined ? { doorsAt: toDate(input.doorsAt) } : {}),
    ...(input.maxSeatsPerOrder !== undefined ? { maxSeatsPerOrder: input.maxSeatsPerOrder } : {}),
    ...(input.holdTtlSeconds !== undefined ? { holdTtlSeconds: input.holdTtlSeconds } : {}),
    ...(input.prices ? { prices: { deleteMany: {}, create: input.prices } } : {}),
});

export const updateSession = async (prisma: PrismaClient, sessionId: number, input: UpdateSessionInput): Promise<ManageResult> => {
    const session = await prisma.ticketSession.findUnique({ where: { id: sessionId }, select: sessionForUpdateSelect });
    const refusal = checkSessionUpdate(session, input);
    if (refusal || !session) return rejected(refusal ?? 'NOT_FOUND');
    // Цены пишутся условно: сеанс могли опубликовать между проверкой и записью, а у сеанса
    // в продаже цены уже скопированы в места.
    const where = input.prices ? { id: sessionId, status: TicketSessionStatus.DRAFT } : { id: sessionId };
    try {
        await prisma.ticketSession.update({ where, data: buildSessionData(session, input) });
    } catch (error) {
        if (isRecordNotFound(error)) return rejected(input.prices ? 'PRICES_LOCKED' : 'NOT_FOUND');
        throw error;
    }
    return OK;
};
