import type { PublicSeat } from '../types';

// Списочный режим: места сгруппированы по секции и ряду в естественном порядке номеров.

export interface SeatRow {
    sectionLabel: string;
    rowLabel: string;
    seats: PublicSeat[];
}

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const compareRows = (first: SeatRow, second: SeatRow): number => (
    naturalOrder.compare(first.sectionLabel, second.sectionLabel) || naturalOrder.compare(first.rowLabel, second.rowLabel)
);

export const groupSeatsByRow = (seats: PublicSeat[]): SeatRow[] => {
    const rows = new Map<string, SeatRow>();
    seats.forEach((seat) => {
        const key = JSON.stringify([seat.sectionLabel, seat.rowLabel]);
        const row = rows.get(key) ?? { sectionLabel: seat.sectionLabel, rowLabel: seat.rowLabel, seats: [] };
        row.seats.push(seat);
        rows.set(key, row);
    });
    return [...rows.values()]
        .map((row) => ({ ...row, seats: [...row.seats].sort((first, second) => naturalOrder.compare(first.seatLabel, second.seatLabel)) }))
        .sort(compareRows);
};
