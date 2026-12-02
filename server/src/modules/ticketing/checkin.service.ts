import type { Prisma, PrismaClient, TicketCheckInResult, TicketOrderStatus } from '@prisma/client';
import { hashTicketToken } from './ticket.policy';

// Проверка билетов на входе. Проход отмечает один условный UPDATE: из любого числа
// одновременных сканирований одного билета «разрешён» получает ровно одно. Каждое сканирование,
// удачное или нет, попадает в журнал.

export interface CheckInDeps {
    prisma: PrismaClient;
    now?: () => Date;
}

export interface CheckInInput {
    sessionId: number;
    // Содержимое QR-кода (токен билета) или короткий код, введённый вручную.
    code: string;
    actorId: number;
}

const ticketViewSelect = {
    id: true,
    sessionId: true,
    status: true,
    shortCode: true,
    usedAt: true,
    session: { select: { status: true } },
    orderItem: {
        select: {
            sectionLabel: true,
            rowLabel: true,
            seatLabel: true,
            categoryName: true,
            order: { select: { number: true, buyerName: true, status: true } },
        },
    },
} as const satisfies Prisma.TicketSelect;

type TicketView = Prisma.TicketGetPayload<{ select: typeof ticketViewSelect }>;

export interface CheckInTicket {
    id: number;
    shortCode: string;
    usedAt: Date | null;
    seat: { sectionLabel: string; rowLabel: string; seatLabel: string; categoryName: string };
    orderNumber: string;
    buyerName: string;
}

// SESSION_NOT_FOUND — сеанса нет вовсе: это ошибка запроса, а не итог сканирования, в журнал не пишется.
export type CheckInOutcome = TicketScanOutcome | { result: 'SESSION_NOT_FOUND'; ticket: null };

export interface TicketScanOutcome {
    result: TicketCheckInResult;
    // Пуст, когда код не опознан или билет от другого сеанса: чужие данные сканеру не показываются.
    ticket: CheckInTicket | null;
}

const SHORT_CODE_PATTERN = /^[0-9A-F]{8}$/;

// Короткий код вводят руками: регистр и пробелы по краям не важны. Всё остальное — токен из QR.
export const toTicketLookup = (code: string): Prisma.TicketWhereInput => {
    const trimmed = code.trim();
    const shortCode = trimmed.toUpperCase();
    return SHORT_CODE_PATTERN.test(shortCode) ? { shortCode } : { codeHash: hashTicketToken(trimmed) };
};

const toCheckInTicket = (ticket: TicketView): CheckInTicket => ({
    id: ticket.id,
    shortCode: ticket.shortCode,
    usedAt: ticket.usedAt,
    seat: {
        sectionLabel: ticket.orderItem.sectionLabel,
        rowLabel: ticket.orderItem.rowLabel,
        seatLabel: ticket.orderItem.seatLabel,
        categoryName: ticket.orderItem.categoryName,
    },
    orderNumber: ticket.orderItem.order.number,
    buyerName: ticket.orderItem.order.buyerName,
});

// Заказы, по билетам которых пускают: оплаченный и возвращённый частично (у него остались
// действующие билеты; возвращённые аннулированы сами).
export const ADMITTING_ORDER_STATUSES: TicketOrderStatus[] = ['PAID', 'PARTIALLY_REFUNDED'];

export interface RefusedTicket {
    sessionId: number;
    status: string;
    orderStatus: string;
    sessionStatus: string;
}

// Почему проход не отмечен: решается по билету, каким он оказался после неудачного UPDATE.
// Билет заказа, который больше не оплачен (возврат, chargeback, ручная проверка), недействителен,
// даже если сам ещё не аннулирован.
export const classifyRefusal = (ticket: RefusedTicket | null, sessionId: number): TicketCheckInResult => {
    if (!ticket) return 'NOT_FOUND';
    if (ticket.sessionId !== sessionId) return 'WRONG_SESSION';
    // На отменённый сеанс не пускают, даже если билет ещё не возвращён.
    if (ticket.sessionStatus === 'CANCELLED') return 'VOID';
    if (ticket.status === 'VOID' || !(ADMITTING_ORDER_STATUSES as string[]).includes(ticket.orderStatus)) return 'VOID';
    return 'ALREADY_USED';
};

const currentTime = (deps: CheckInDeps) => (deps.now ? deps.now() : new Date());

type Tx = Prisma.TransactionClient;

const findTicket = (tx: Tx, lookup: Prisma.TicketWhereInput) => tx.ticket.findFirst({ where: lookup, select: ticketViewSelect });

// Билет другого сеанса опознан, но его данные не раскрываются: сканер видит только отказ.
const toOutcome = (ticket: TicketView | null, sessionId: number, admitted: boolean): TicketScanOutcome => {
    const refused = ticket && {
        sessionId: ticket.sessionId, status: ticket.status, orderStatus: ticket.orderItem.order.status, sessionStatus: ticket.session.status,
    };
    const result = admitted ? 'OK' : classifyRefusal(refused, sessionId);
    const visible = ticket && result !== 'WRONG_SESSION' && result !== 'NOT_FOUND';
    return { result, ticket: visible ? toCheckInTicket(ticket) : null };
};

// Отметка прохода, чтение билета и запись в журнал — одна транзакция: либо проход отмечен и
// записан, либо не произошло ничего. Проходит только билет оплаченного заказа.
const admitInTransaction = async (tx: Tx, input: CheckInInput, now: Date): Promise<CheckInOutcome> => {
    const session = await tx.ticketSession.findUnique({ where: { id: input.sessionId }, select: { id: true } });
    if (!session) return { result: 'SESSION_NOT_FOUND', ticket: null };

    const lookup = toTicketLookup(input.code);
    const admitted = await tx.ticket.updateMany({
        where: {
            ...lookup,
            sessionId: input.sessionId,
            status: 'VALID',
            session: { status: { not: 'CANCELLED' } },
            orderItem: { order: { status: { in: ADMITTING_ORDER_STATUSES } } },
        },
        data: { status: 'USED', usedAt: now, usedById: input.actorId },
    });
    const ticket = await findTicket(tx, lookup);
    const outcome = toOutcome(ticket, input.sessionId, admitted.count === 1);
    await tx.ticketCheckInAttempt.create({
        data: { sessionId: input.sessionId, ticketId: ticket?.id ?? null, result: outcome.result, scannedById: input.actorId },
    });
    return outcome;
};

export const checkInTicket = (deps: CheckInDeps, input: CheckInInput): Promise<CheckInOutcome> => (
    deps.prisma.$transaction((tx) => admitInTransaction(tx, input, currentTime(deps)))
);

export interface UndoCheckInInput {
    ticketId: number;
    actorId: number;
}

// Отмена прохода (ошибочное сканирование): только USED -> VALID. Смена статуса и запись в аудит —
// одна транзакция: отмены без записи не бывает.
export const undoCheckIn = (deps: CheckInDeps, input: UndoCheckInInput): Promise<boolean> => deps.prisma.$transaction(async (tx) => {
    const before = await tx.ticket.findUnique({ where: { id: input.ticketId }, select: { usedAt: true, usedById: true } });
    const undone = await tx.ticket.updateMany({
        where: { id: input.ticketId, status: 'USED' },
        data: { status: 'VALID', usedAt: null, usedById: null },
    });
    if (undone.count !== 1) return false;
    await tx.ticketAuditLog.create({
        data: {
            entityType: 'ticket', entityId: input.ticketId, action: 'CHECK_IN_UNDONE', actorId: input.actorId,
            oldValues: { status: 'USED', usedAt: before?.usedAt?.toISOString() ?? null, usedById: before?.usedById ?? null },
            newValues: { status: 'VALID' },
        },
    });
    return true;
});

export interface CheckInStats {
    // Действующие билеты сеанса: уже прошедшие и ещё ожидаемые. Аннулированные не считаются.
    total: number;
    used: number;
}

// null — сеанса нет.
export const getCheckInStats = async (prisma: PrismaClient, sessionId: number): Promise<CheckInStats | null> => {
    const session = await prisma.ticketSession.findUnique({ where: { id: sessionId }, select: { id: true } });
    if (!session) return null;
    const groups = await prisma.ticket.groupBy({ by: ['status'], where: { sessionId, status: { in: ['VALID', 'USED'] } }, _count: true });
    const count = (status: string) => groups.find((group) => group.status === status)?._count ?? 0;
    return { total: count('VALID') + count('USED'), used: count('USED') };
};
