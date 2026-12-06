import type { Request, Response } from 'express';
import prisma from '../../../prisma/prisma-client';
import { exportSessionBuyers, getSessionSalesReport } from './sales-report.service';
import { parsePositiveId } from './venue.schema';

const HTTP_NOT_FOUND = 404;
const notFound = (res: Response) => res.status(HTTP_NOT_FOUND).json({ message: 'Session not found' });

export const sessionSalesReportController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const report = sessionId ? await getSessionSalesReport(prisma, sessionId) : null;
    return report ? res.json(report) : notFound(res);
};

export const sessionBuyersCsvController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const exported = sessionId ? await exportSessionBuyers(prisma, sessionId) : null;
    if (!exported) return notFound(res);
    // attachment() сам экранирует имя файла; slug события состоит из латиницы, цифр и дефисов.
    res.attachment(exported.fileName);
    return res.type('text/csv; charset=utf-8').send(exported.csv);
};
