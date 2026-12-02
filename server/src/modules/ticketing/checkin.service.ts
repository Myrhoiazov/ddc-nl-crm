import type { Prisma, PrismaClient, TicketCheckInResult } from '@prisma/client';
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
    orderItem: {
        select: {
            sectionLabel: true,
            rowLabel: true,
            seatLabel: true,
            categoryName: true,
            order: { select: { number: true, buyerName: true } },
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

export interface CheckInOutcome {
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

// Почему проход не отмечен: решается по билету, каким он оказался после неудачного UPDATE.
export const classifyRefusal = (ticket: Pick<TicketView, 'sessionId' | 'status'> | null, sessionId: number): TicketCheckInResult => {
    if (!ticket) return 'NOT_FOUND';
    if (ticket.sessionId !== sessionId) return 'WRONG_SESSION';
    return ticket.status === 'VOID' ? 'VOID' : 'ALREADY_USED';
};

const currentTime = (deps: CheckInDeps) => (deps.now ? deps.now() : new Date());

const findTicket = (prisma: PrismaClient, lookup: Prisma.TicketWhereInput) => (
    prisma.ticket.findFirst({ where: lookup, select: ticketViewSelect })
);

const recordAttempt = (prisma: PrismaClient, input: CheckInInput, outcome: CheckInOutcome, ticketId: number | null) => (
    prisma.ticketCheckInAttempt.create({
        data: { sessionId: input.sessionId, ticketId, result: outcome.result, scannedById: input.actorId },
    })
);

// Билет другого сеанса опознан, но его данные не раскрываются: сканер видит только отказ.
const toOutcome = (ticket: TicketView | null, sessionId: number, admitted: boolean): CheckInOutcome => {
    const result = admitted ? 'OK' : classifyRefusal(ticket, sessionId);
    const visible = ticket && result !== 'WRONG_SESSION' && result !== 'NOT_FOUND';
    return { result, ticket: visible ? toCheckInTicket(ticket) : null };
};

export const checkInTicket = async (deps: CheckInDeps, input: CheckInInput): Promise<CheckInOutcome> => {
    const { prisma } = deps;
    const lookup = toTicketLookup(input.code);
    const admitted = await prisma.ticket.updateMany({
        where: { ...lookup, sessionId: input.sessionId, status: 'VALID' },
        data: { status: 'USED', usedAt: currentTime(deps), usedById: input.actorId },
    });
    const ticket = await findTicket(prisma, lookup);
    const outcome = toOutcome(ticket, input.sessionId, admitted.count === 1);
    await recordAttempt(prisma, input, outcome, ticket?.id ?? null);
    return outcome;
};

export interface UndoCheckInInput {
    ticketId: number;
    actorId: number;
}

// Отмена прохода (ошибочное сканирование): только USED -> VALID, с записью в аудит.
export const undoCheckIn = async (deps: CheckInDeps, input: UndoCheckInInput): Promise<boolean> => {
    const { prisma } = deps;
    const before = await prisma.ticket.findUnique({ where: { id: input.ticketId }, select: { usedAt: true, usedById: true } });
    const undone = await prisma.ticket.updateMany({
        where: { id: input.ticketId, status: 'USED' },
        data: { status: 'VALID', usedAt: null, usedById: null },
    });
    if (undone.count !== 1) return false;
    await prisma.ticketAuditLog.create({
        data: {
            entityType: 'ticket', entityId: input.ticketId, action: 'CHECK_IN_UNDONE', actorId: input.actorId,
            oldValues: { status: 'USED', usedAt: before?.usedAt?.toISOString() ?? null, usedById: before?.usedById ?? null },
            newValues: { status: 'VALID' },
        },
    });
    return true;
};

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
