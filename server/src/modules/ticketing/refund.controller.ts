import type { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../../../prisma/prisma-client';
import { getTicketPaymentGateway } from './payment.mollie-gateway';
import { requestRefund, retryRefund, type RefundOutcome } from './refund.service';
import { parsePositiveId } from './venue.schema';

// Возвраты — только вручную и только персоналом. Автоматических возвратов в системе нет.

const refundSchema = z.object({
    // Пусто или не передано — весь заказ.
    itemIds: z.array(z.number().int().positive()).max(50).optional(),
    reason: z.string().trim().min(3).max(255),
}).strict();

interface RefundBody {
    itemIds?: number[];
    reason: string;
}

const HTTP_BAD_GATEWAY = 502;

const NOT_FOUND_REASONS = ['ORDER_NOT_FOUND', 'REFUND_NOT_FOUND'];

// failed — отдельный код: места и билеты уже сняты, но деньги не возвращены, возврат нужно повторить.
const sendOutcome = (res: Response, outcome: RefundOutcome) => {
    if (outcome.kind === 'completed') return res.status(201).json(outcome);
    if (outcome.kind === 'failed') return res.status(HTTP_BAD_GATEWAY).json({ message: 'Refund was not confirmed by the payment provider', ...outcome });
    return res.status(NOT_FOUND_REASONS.includes(outcome.reason) ? 404 : 409).json({ message: 'Refund rejected', reason: outcome.reason });
};

const refundDeps = () => ({ prisma, gateway: getTicketPaymentGateway() });

export const requestRefundController = async (req: Request, res: Response) => {
    const orderId = parsePositiveId(req.params.orderId);
    const parsed = refundSchema.safeParse(req.body);
    const actorId = req.user?.id;
    if (!orderId || !parsed.success || !actorId) return res.status(400).json({ message: 'Invalid request' });

    const { itemIds, reason } = parsed.data as RefundBody;
    return sendOutcome(res, await requestRefund(refundDeps(), { orderId, itemIds: itemIds ?? [], reason, actorId }));
};

export const retryRefundController = async (req: Request, res: Response) => {
    const refundId = parsePositiveId(req.params.refundId);
    if (!refundId) return res.status(400).json({ message: 'Invalid request' });
    return sendOutcome(res, await retryRefund(refundDeps(), refundId));
};
