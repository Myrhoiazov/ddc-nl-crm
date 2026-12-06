import type { Prisma, PrismaClient } from '@prisma/client';
import { INVENTORY_TX_OPTIONS } from './hold.repository';

// Ручная блокировка мест сеанса: менеджер снимает свободные места с продажи (гости организатора,
// поломка кресла) и возвращает их обратно. Проданные и удерживаемые места не трогаются:
// переход условный, и если хоть одно место уже не в ожидаемом состоянии, не меняется ничего.

export interface SeatBlockInput {
    sessionId: number;
    seatIds: number[];
    // true — снять с продажи, false — вернуть в продажу.
    blocked: boolean;
    reason: string;
    actorId: number;
}

export type SeatBlockRejection =
    | 'SESSION_NOT_FOUND'
    // Место уже продано, удерживается покупателем или заблокировано.
    | 'SEAT_NOT_FREE'
    | 'SEAT_NOT_BLOCKED';

export type SeatBlockOutcome =
    | { kind: 'done'; seats: number }
    | { kind: 'rejected'; reason: SeatBlockRejection };

type Tx = Prisma.TransactionClient;

// Причина читается по полю, а не через instanceof: при сборке в ES5 наследник Error теряет прототип.
interface SeatBlockRefusal extends Error {
    seatBlockRejection: SeatBlockRejection;
}

const refuse = (reason: SeatBlockRejection): SeatBlockRefusal => Object.assign(new Error(reason), { seatBlockRejection: reason });

const refusalOf = (error: unknown): SeatBlockRejection | null => (
    (error as Partial<SeatBlockRefusal> | null)?.seatBlockRejection ?? null
);

const moveSeats = (tx: Tx, input: SeatBlockInput, seatIds: number[]) => tx.ticketSessionSeat.updateMany({
    where: { sessionId: input.sessionId, seatId: { in: seatIds }, status: input.blocked ? 'AVAILABLE' : 'BLOCKED' },
    data: {
        status: input.blocked ? 'BLOCKED' : 'AVAILABLE',
        blockReason: input.blocked ? input.reason : null,
        version: { increment: 1 },
    },
});

const blockInTransaction = async (tx: Tx, input: SeatBlockInput): Promise<number> => {
    const session = await tx.ticketSession.findUnique({ where: { id: input.sessionId }, select: { id: true } });
    if (!session) throw refuse('SESSION_NOT_FOUND');

    const seatIds = Array.from(new Set(input.seatIds));
    const moved = await moveSeats(tx, input, seatIds);
    if (moved.count !== seatIds.length) throw refuse(input.blocked ? 'SEAT_NOT_FREE' : 'SEAT_NOT_BLOCKED');

    await tx.ticketAuditLog.create({
        data: {
            entityType: 'session', entityId: input.sessionId, action: input.blocked ? 'SEATS_BLOCKED' : 'SEATS_UNBLOCKED',
            actorId: input.actorId, newValues: { seatIds, reason: input.reason },
        },
    });
    return seatIds.length;
};

export const setSeatsBlocked = async (prisma: PrismaClient, input: SeatBlockInput): Promise<SeatBlockOutcome> => {
    try {
        // Те же настройки транзакции, что у удержания и продажи мест: блокировка идёт по тем же строкам.
        const seats = await prisma.$transaction((tx) => blockInTransaction(tx, input), INVENTORY_TX_OPTIONS);
        return { kind: 'done', seats };
    } catch (error) {
        const reason = refusalOf(error);
        if (reason) return { kind: 'rejected', reason };
        throw error;
    }
};
