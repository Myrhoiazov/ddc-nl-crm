// Генерация категорий и координат мест из однотипных блоков или рядов с явной нумерацией.

export interface SeatBlockInput {
    categoryName: string;
    rows: number;
    seatsPerRow: number;
}

export type SeatMapStageEdge = 'TOP' | 'BOTTOM';

export interface SeatLayoutRow {
    label: string;
    categoryIndex: number;
    slots: (string | null)[];
}

export interface CustomSeatLayout {
    categories: string[];
    rows: SeatLayoutRow[];
}

export interface GeneratedCategory {
    code: string;
    name: string;
    colorSlot: number;
    sortOrder: number;
}

export interface GeneratedSeat {
    categoryCode: string;
    rowLabel: string;
    seatLabel: string;
    x: number;
    y: number;
}

export interface GeneratedSeatMap {
    categories: GeneratedCategory[];
    seats: GeneratedSeat[];
    canvas: { width: number; height: number; seatSize: number; stageEdge?: SeatMapStageEdge };
}

export const SEAT_PITCH = 40;
const SEAT_SIZE = 28;
export const MAX_SEATS_PER_MAP = 2000;
const COLOR_SLOTS = 8;
const CANVAS_PADDING = 40;

export const countSeats = (blocks: SeatBlockInput[]): number => (
    blocks.reduce((total, block) => total + block.rows * block.seatsPerRow, 0)
);

const buildCategory = (name: string, index: number): GeneratedCategory => ({
    code: `C${index + 1}`,
    name: name.trim(),
    colorSlot: (index % COLOR_SLOTS) + 1,
    sortOrder: index,
});

// Ряды короче самого широкого центрируются, чтобы зал выглядел симметрично.
const rowLeft = (width: number, widestRow: number): number => CANVAS_PADDING + (widestRow - width) * SEAT_PITCH / 2;

const buildRowSeats = (
    row: { categoryCode: string; rowNumber: number; seatsPerRow: number },
    widestRow: number,
): GeneratedSeat[] => {
    const left = rowLeft(row.seatsPerRow, widestRow);
    return Array.from({ length: row.seatsPerRow }, (_, seatIndex) => ({
        categoryCode: row.categoryCode,
        rowLabel: String(row.rowNumber),
        seatLabel: String(seatIndex + 1),
        x: left + seatIndex * SEAT_PITCH,
        y: CANVAS_PADDING + (row.rowNumber - 1) * SEAT_PITCH,
    }));
};

const expandRows = (blocks: SeatBlockInput[], categories: GeneratedCategory[]) => {
    let rowNumber = 0;
    return blocks.flatMap((block, blockIndex) => Array.from({ length: block.rows }, () => {
        rowNumber += 1;
        return { categoryCode: categories[blockIndex].code, rowNumber, seatsPerRow: block.seatsPerRow };
    }));
};

const buildCanvas = (columns: number, rows: number, stageEdge?: SeatMapStageEdge): GeneratedSeatMap['canvas'] => ({
    width: CANVAS_PADDING * 2 + columns * SEAT_PITCH,
    height: CANVAS_PADDING * 2 + rows * SEAT_PITCH,
    seatSize: SEAT_SIZE,
    ...(stageEdge ? { stageEdge } : {}),
});

export const generateSeatMap = (blocks: SeatBlockInput[], stageEdge?: SeatMapStageEdge): GeneratedSeatMap => {
    const categories = blocks.map(({ categoryName }, index) => buildCategory(categoryName, index));
    const rows = expandRows(blocks, categories);
    const widestRow = Math.max(...blocks.map((block) => block.seatsPerRow));

    return {
        categories,
        seats: rows.flatMap((row) => buildRowSeats(row, widestRow)),
        canvas: buildCanvas(widestRow, rows.length, stageEdge),
    };
};

export const generateCustomSeatMap = ({ categories: names, rows }: CustomSeatLayout, stageEdge?: SeatMapStageEdge): GeneratedSeatMap => {
    const categories = names.map(buildCategory);
    const widestRow = Math.max(...rows.map((row) => row.slots.length));
    const seats = rows.flatMap((row, rowIndex) => {
        const left = rowLeft(row.slots.length, widestRow);
        return row.slots.flatMap((seatLabel, column) => (seatLabel === null ? [] : [{
            categoryCode: categories[row.categoryIndex].code,
            rowLabel: row.label,
            seatLabel,
            x: left + column * SEAT_PITCH,
            y: CANVAS_PADDING + rowIndex * SEAT_PITCH,
        }]));
    });

    return { categories, seats, canvas: buildCanvas(widestRow, rows.length, stageEdge) };
};
