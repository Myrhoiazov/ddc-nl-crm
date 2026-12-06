import { z } from 'zod';
import { refundPolicyUrlSchema } from './event.schema';

// Правка и удаление уже созданного: события, сеансы, площадки и схемы залов.

const trimmedText = (max: number) => z.string().trim().min(1).max(max);
const isoDate = z.string().datetime({ offset: true });
const optionalDate = isoDate.nullable().optional();

const MAX_PRICE_CENTS = 1_000_000;

const hasAnyField = (value: Record<string, unknown>) => Object.keys(value).length > 0;
const NOTHING_TO_CHANGE = { message: 'Nothing to change' };

export const updateEventSchema = z.object({
    title: trimmedText(160).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    refundPolicyUrl: refundPolicyUrlSchema.nullable().optional(),
}).strict().refine(hasAnyField, NOTHING_TO_CHANGE);

export const eventVisibilitySchema = z.object({ hidden: z.boolean() }).strict();

export const updateSessionSchema = z.object({
    startsAt: isoDate.optional(),
    doorsAt: optionalDate,
    salesStartAt: optionalDate,
    salesEndAt: optionalDate,
    maxSeatsPerOrder: z.number().int().min(1).max(20).optional(),
    holdTtlSeconds: z.number().int().min(60).max(3600).optional(),
    prices: z.array(z.object({
        categoryId: z.number().int().positive(),
        priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS),
    }).strict()).min(1).max(8).optional(),
}).strict().refine(hasAnyField, NOTHING_TO_CHANGE);

export const updateVenueSchema = z.object({
    name: trimmedText(120).optional(),
    address: z.string().trim().max(250).nullable().optional(),
    city: z.string().trim().max(120).nullable().optional(),
}).strict().refine(hasAnyField, NOTHING_TO_CHANGE);

export const renameSeatMapSchema = z.object({ name: trimmedText(120) }).strict();

// Типы объявлены явно: без strictNullChecks z.infer делает все поля необязательными.
export interface UpdateEventInput {
    title?: string;
    description?: string | null;
    refundPolicyUrl?: string | null;
}

export interface UpdateSessionInput {
    startsAt?: string;
    doorsAt?: string | null;
    salesStartAt?: string | null;
    salesEndAt?: string | null;
    maxSeatsPerOrder?: number;
    holdTtlSeconds?: number;
    prices?: { categoryId: number; priceCents: number }[];
}

export interface UpdateVenueInput {
    name?: string;
    address?: string | null;
    city?: string | null;
}
