import type { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../../../prisma/prisma-client';
import { getSessionDetail } from './event.service';
import { setSeatsBlocked } from './seat-block.service';
import { parsePositiveId } from './venue.schema';

const MAX_SEATS_PER_REQUEST = 500;

const seatBlockSchema = z.object({
    seatIds: z.array(z.number().int().positive()).min(1).max(MAX_SEATS_PER_REQUEST),
    blocked: z.boolean(),
    reason: z.string().trim().min(3).max(255),
}).strict();

interface SeatBlockBody {
    seatIds: number[];
    blocked: boolean;
    reason: string;
}

// Ответ — сеанс целиком, как после смены статуса: панель сеанса перерисовывает схему.
export const blockSessionSeatsController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const parsed = seatBlockSchema.safeParse(req.body);
    const actorId = req.user?.id;
    if (!sessionId || !parsed.success || !actorId) return res.status(400).json({ message: 'Invalid request' });

    const outcome = await setSeatsBlocked(prisma, { sessionId, actorId, ...(parsed.data as SeatBlockBody) });
    if (outcome.kind === 'rejected') {
        const status = outcome.reason === 'SESSION_NOT_FOUND' ? 404 : 409;
        return res.status(status).json({ message: 'Seats were not changed', reason: outcome.reason });
    }
    return res.json(await getSessionDetail(prisma, sessionId));
};
