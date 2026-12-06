import type { ManualSeatRow } from './ticketingVenuesApi';

export const MAX_MAP_CATEGORIES = 8;
export const MAX_MANUAL_ROWS = 100;
export const MAX_POSITION_LABEL_LENGTH = 16;
const MAX_SLOTS_PER_ROW = 100;
const MAX_MAP_SEATS = 2000;
const labelComparison = new Intl.Collator('en', { sensitivity: 'base' });

interface ManualRowInput extends Pick<ManualSeatRow, 'label' | 'categoryIndex'> {
    positions: string;
}

export interface ManualLayoutInput {
    categories: string[];
    rows: ManualRowInput[];
}

export const emptyManualLayout: ManualLayoutInput = {
    categories: [''],
    rows: [{ label: '', categoryIndex: 0, positions: '' }],
};

// Keep the previous row's positions for halls with several matching rows.
export const addManualRow = (rows: ManualRowInput[]): ManualRowInput[] => [
    ...rows,
    { ...rows[rows.length - 1], label: '' },
];

const parseSlot = (position: string): string | null => {
    const label = position.trim();
    return label && label !== '-' ? label : null;
};

export const parseManualSlots = (positions: string) => positions.split(',').map(parseSlot);

export const parseManualLayout = ({ categories, rows }: ManualLayoutInput) => ({
    categories: categories.map((name) => name.trim()),
    rows: rows.map(({ label, categoryIndex, positions }): ManualSeatRow => ({
        label: label.trim(),
        categoryIndex,
        slots: parseManualSlots(positions),
    })),
});

type ManualLayout = ReturnType<typeof parseManualLayout>;

const numberedSeats = (slots: ManualSeatRow['slots']) => slots.filter((label): label is string => label !== null);
const hasUniqueLabels = (labels: string[]) => {
    const sorted = [...labels].sort(labelComparison.compare);
    return sorted.every((label, index) => index === 0 || labelComparison.compare(label, sorted[index - 1]) !== 0);
};
const hasValidLabel = (label: string) => label.length > 0 && label.length <= MAX_POSITION_LABEL_LENGTH;

export const areManualSlotsValid = (slots: ManualSeatRow['slots']) => {
    const seats = numberedSeats(slots);
    return slots.length <= MAX_SLOTS_PER_ROW
        && seats.length > 0
        && seats.every(hasValidLabel)
        && hasUniqueLabels(seats);
};

export const haveUniqueRowLabels = (rows: Pick<ManualSeatRow, 'label'>[]) => (
    hasUniqueLabels(rows.map(({ label }) => label.trim()).filter(Boolean))
);

export const hasRowPerCategory = ({ categories, rows }: Pick<ManualLayoutInput, 'categories'> & {
    rows: Pick<ManualSeatRow, 'categoryIndex'>[];
}) => {
    const rowCategories = new Set(rows.map((row) => row.categoryIndex));
    return categories.every((_, index) => rowCategories.has(index));
};

export const countManualSeats = ({ rows }: ManualLayout) => rows.reduce((count, row) => count + numberedSeats(row.slots).length, 0);

export const isValidManualLayout = (layout: ManualLayout) => layout.categories.every(Boolean)
    && layout.rows.every(({ label, slots }) => hasValidLabel(label) && areManualSlotsValid(slots))
    && haveUniqueRowLabels(layout.rows)
    && hasRowPerCategory(layout)
    && countManualSeats(layout) <= MAX_MAP_SEATS;
