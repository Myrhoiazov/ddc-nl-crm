import type { Request, Response } from 'express';
import prisma from '../../../prisma/prisma-client';
import { countAttention, listAttention } from './attention.service';

// Экран «Требуют внимания»: только чтение. Действия (возврат, повтор возврата) идут через
// маршруты возвратов — там же роль, причина и аудит.

export const listAttentionController = async (_req: Request, res: Response) => (
    res.json(await listAttention(prisma, new Date()))
);

export const countAttentionController = async (_req: Request, res: Response) => (
    res.json({ count: await countAttention(prisma, new Date()) })
);
