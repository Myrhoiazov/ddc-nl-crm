import type { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../../../prisma/prisma-client';
import { checkInTicket, getCheckInStats, undoCheckIn } from './checkin.service';
import { parsePositiveId } from './venue.schema';

// Проверка билетов на входе. Отказ — тоже ответ 200 с кодом результата: сканеру нужен
// понятный итог каждого сканирования, а не ошибка запроса.

const scanSchema = z.object({
    sessionId: z.number().int().positive(),
    code: z.string().trim().min(8).max(200),
}).strict();

interface ScanBody {
    sessionId: number;
    code: string;
}

export const scanTicketController = async (req: Request, res: Response) => {
    const parsed = scanSchema.safeParse(req.body);
    const actorId = req.user?.id;
    if (!parsed.success || !actorId) return res.status(400).json({ message: 'Invalid request' });

    const { sessionId, code } = parsed.data as ScanBody;
    const outcome = await checkInTicket({ prisma }, { sessionId, code, actorId });
    if (outcome.result === 'SESSION_NOT_FOUND') return res.status(404).json({ message: 'Session not found' });
    return res.json(outcome);
};

export const undoCheckInController = async (req: Request, res: Response) => {
    const ticketId = parsePositiveId(req.params.ticketId);
    const actorId = req.user?.id;
    if (!ticketId || !actorId) return res.status(400).json({ message: 'Invalid request' });

    const undone = await undoCheckIn({ prisma }, { ticketId, actorId });
    return undone ? res.status(204).end() : res.status(409).json({ message: 'Ticket is not checked in' });
};

export const checkInStatsController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const stats = sessionId ? await getCheckInStats(prisma, sessionId) : null;
    return stats ? res.json(stats) : res.status(404).json({ message: 'Session not found' });
};
