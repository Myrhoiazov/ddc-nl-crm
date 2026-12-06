import { z } from 'zod';

const holdToken = z.string().min(20).max(200);

export const createHoldSchema = z.object({
    seatIds: z.array(z.number().int().positive()).min(1).max(50),
    requestKey: z.string().min(22).max(128).optional(),
}).strict();

export const releaseHoldSchema = z.object({ holdToken }).strict();

// Slug события приходит из шорткода сайта; формат совпадает с buildEventSlug.
export const eventSlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120);

// Тело checkout проверяется checkoutSchema; captchaToken снимается до неё.
export const captchaTokenSchema = z.string().min(1).max(4096);

// Номер заказа приводится к виду из письма (T-XXXXXXXX), email — к нижнему регистру.
export const recoverOrderSchema = z.object({
    orderNumber: z.string().trim().toUpperCase().min(3).max(16),
    email: z.string().trim().toLowerCase().email().max(190),
}).strict();

// Типы объявлены явно: без strictNullChecks z.infer делает все поля необязательными.
export interface CreateHoldBody {
    seatIds: number[];
    requestKey?: string;
}

export interface ReleaseHoldBody {
    holdToken: string;
}

export interface RecoverOrderBody {
    orderNumber: string;
    email: string;
}
