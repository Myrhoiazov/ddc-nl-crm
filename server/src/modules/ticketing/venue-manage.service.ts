import { Prisma, type PrismaClient } from '@prisma/client';
import type { UpdateVenueInput } from './manage.schema';

// Правка и удаление площадок и схем залов. Схему, по которой создан хотя бы один сеанс,
// удалить нельзя: её места — это места проданных и продаваемых билетов.

export type VenueManageResult = { kind: 'ok' } | { kind: 'rejected'; reason: 'NOT_FOUND' | 'IN_USE' };

const OK: VenueManageResult = { kind: 'ok' };
const rejected = (reason: 'NOT_FOUND' | 'IN_USE'): VenueManageResult => ({ kind: 'rejected', reason });

export const updateVenue = async (prisma: PrismaClient, venueId: number, input: UpdateVenueInput): Promise<VenueManageResult> => {
    const data: Prisma.TicketVenueUpdateManyMutationInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.address !== undefined) data.address = input.address || null;
    if (input.city !== undefined) data.city = input.city || null;
    const updated = await prisma.ticketVenue.updateMany({ where: { id: venueId }, data });
    return updated.count === 1 ? OK : rejected('NOT_FOUND');
};

// Переименовать можно и опубликованную схему: название — подпись для персонала, не часть билета.
export const renameSeatMap = async (prisma: PrismaClient, seatMapId: number, name: string): Promise<VenueManageResult> => {
    const updated = await prisma.ticketSeatMap.updateMany({ where: { id: seatMapId }, data: { name } });
    return updated.count === 1 ? OK : rejected('NOT_FOUND');
};

const countSessions = (tx: Prisma.TransactionClient, seatMapIds: number[]): Promise<number> => (
    tx.ticketSession.count({ where: { seatMapId: { in: seatMapIds } } })
);

// Места ссылаются на категории без каскада, поэтому удаляются первыми.
const deleteSeatMaps = async (tx: Prisma.TransactionClient, seatMapIds: number[]) => {
    await tx.ticketSeat.deleteMany({ where: { seatMapId: { in: seatMapIds } } });
    await tx.ticketSeatCategory.deleteMany({ where: { seatMapId: { in: seatMapIds } } });
    await tx.ticketSeatMap.deleteMany({ where: { id: { in: seatMapIds } } });
};

// Сеанс могли создать между проверкой и удалением: MySQL отклонит удаление по внешнему ключу,
// и для вызывающего это тот же отказ «используется».
const FOREIGN_KEY_VIOLATION = 'P2003';

const runDeletion = async (prisma: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<VenueManageResult>): Promise<VenueManageResult> => {
    try {
        return await prisma.$transaction(work);
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === FOREIGN_KEY_VIOLATION) return rejected('IN_USE');
        throw error;
    }
};

export const deleteSeatMap = (prisma: PrismaClient, seatMapId: number): Promise<VenueManageResult> => runDeletion(prisma, async (tx) => {
    const seatMap = await tx.ticketSeatMap.findUnique({ where: { id: seatMapId }, select: { id: true } });
    if (!seatMap) return rejected('NOT_FOUND');
    if (await countSessions(tx, [seatMapId]) > 0) return rejected('IN_USE');
    await deleteSeatMaps(tx, [seatMapId]);
    return OK;
});

export const deleteVenue = (prisma: PrismaClient, venueId: number): Promise<VenueManageResult> => runDeletion(prisma, async (tx) => {
    const venue = await tx.ticketVenue.findUnique({ where: { id: venueId }, select: { seatMaps: { select: { id: true } } } });
    if (!venue) return rejected('NOT_FOUND');
    const seatMapIds = venue.seatMaps.map((seatMap) => seatMap.id);
    if (await countSessions(tx, seatMapIds) > 0) return rejected('IN_USE');
    await deleteSeatMaps(tx, seatMapIds);
    await tx.ticketVenue.delete({ where: { id: venueId } });
    return OK;
});
