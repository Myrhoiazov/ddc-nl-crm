import { z } from 'zod';
import {
    countSeats, MAX_SEATS_PER_MAP, type CustomSeatLayout, type SeatBlockInput, type SeatMapStageEdge,
} from './seat-map.generator';

const trimmedText = (max: number) => z.string().trim().min(1).max(max);

export const createVenueSchema = z.object({
    name: trimmedText(120),
    address: z.string().trim().max(250).optional(),
    city: z.string().trim().max(120).optional(),
}).strict();

const seatBlockSchema = z.object({
    categoryName: trimmedText(60),
    rows: z.number().int().min(1).max(100),
    seatsPerRow: z.number().int().min(1).max(100),
}).strict();

const seatMapFields = {
    name: trimmedText(120),
    stageEdge: z.enum(['TOP', 'BOTTOM']).optional(),
};

const blockSeatMapSchema = z.object({
    ...seatMapFields,
    blocks: z.array(seatBlockSchema).min(1).max(8),
}).strict().refine((value) => countSeats(value.blocks as SeatBlockInput[]) <= MAX_SEATS_PER_MAP, {
    message: `A seat map cannot have more than ${MAX_SEATS_PER_MAP} seats`,
    path: ['blocks'],
});

// Имена мест в MySQL сравниваются без учёта регистра и диакритики.
const labelComparison = new Intl.Collator('en', { sensitivity: 'base' });

const hasDistinctLabels = (labels: string[]): boolean => {
    const sorted = [...labels].sort(labelComparison.compare);
    return sorted.every((label, index) => index === 0 || labelComparison.compare(label, sorted[index - 1]) !== 0);
};

const occupiedSlots = (slots: (string | null)[]): string[] => slots.filter((label) => label !== null);

const seatSlotsSchema = z.array(trimmedText(16).nullable()).min(1).max(100).superRefine((slots, ctx) => {
    const labels = occupiedSlots(slots);
    if (labels.length === 0) ctx.addIssue({ code: 'custom', message: 'A row must contain at least one seat' });
    if (!hasDistinctLabels(labels)) ctx.addIssue({ code: 'custom', message: 'Seat labels must be unique within a row' });
});

const customSeatRowSchema = z.object({
    label: trimmedText(16),
    categoryIndex: z.number().int().min(0),
    slots: seatSlotsSchema,
}).strict();

const validateLayoutRows = ({ rows, categories }: CustomSeatLayout, ctx: z.RefinementCtx) => {
    if (!hasDistinctLabels(rows.map((row) => row.label))) {
        ctx.addIssue({ code: 'custom', message: 'Row labels must be unique', path: ['rows'] });
    }
    if (rows.some((row) => row.categoryIndex >= categories.length)) {
        ctx.addIssue({ code: 'custom', message: 'Rows must reference an existing category', path: ['rows'] });
    }
    const usedCategories = new Set(rows.map((row) => row.categoryIndex));
    if (categories.some((_, index) => !usedCategories.has(index))) {
        ctx.addIssue({ code: 'custom', message: 'Every category must contain a row', path: ['categories'] });
    }
    const total = rows.reduce((count, row) => count + occupiedSlots(row.slots).length, 0);
    if (total > MAX_SEATS_PER_MAP) {
        ctx.addIssue({ code: 'custom', message: `A seat map cannot have more than ${MAX_SEATS_PER_MAP} seats`, path: ['rows'] });
    }
};

const customSeatMapSchema = z.object({
    ...seatMapFields,
    categories: z.array(trimmedText(60)).min(1).max(8),
    rows: z.array(customSeatRowSchema).min(1).max(100),
}).strict().superRefine((value, ctx) => validateLayoutRows(value as CustomSeatLayout, ctx));

export const createSeatMapSchema = z.union([blockSeatMapSchema, customSeatMapSchema]);

// Правка мест черновика: смена категории и/или блокировка по умолчанию для набора мест.
export const updateSeatsSchema = z.object({
    seatIds: z.array(z.number().int().positive()).min(1).max(MAX_SEATS_PER_MAP),
    categoryId: z.number().int().positive().optional(),
    isDefaultBlocked: z.boolean().optional(),
}).strict().refine((value) => value.categoryId !== undefined || value.isDefaultBlocked !== undefined, {
    message: 'Nothing to change: pass categoryId or isDefaultBlocked',
});

// Типы объявлены явно: серверный tsconfig без strictNullChecks, и z.infer делает все поля
// необязательными. Схемы выше гарантируют эти формы после safeParse.
export interface CreateVenueInput {
    name: string;
    address?: string;
    city?: string;
}

interface SeatMapHeader {
    name: string;
    stageEdge?: SeatMapStageEdge;
}

export type CreateSeatMapInput = SeatMapHeader & ({ blocks: SeatBlockInput[] } | CustomSeatLayout);

export interface UpdateSeatsInput {
    seatIds: number[];
    categoryId?: number;
    isDefaultBlocked?: boolean;
}

export const parsePositiveId = (raw: unknown): number | null => {
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
};
