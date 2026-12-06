import type { PublicSeat, PublicSession } from '../types';

// Чистые правила выбора мест: лимит заказа, занятые места и сверка с обновлённой картой.

export type ToggleOutcome = 'added' | 'removed' | 'taken' | 'limit';

export interface ToggleResult {
    selected: number[];
    outcome: ToggleOutcome;
}

export const toggleSeat = (selected: number[], seat: PublicSeat, maxSeats: number): ToggleResult => {
    if (selected.includes(seat.id)) return { selected: selected.filter((id) => id !== seat.id), outcome: 'removed' };
    if (seat.status !== 'AVAILABLE') return { selected, outcome: 'taken' };
    if (selected.length >= maxSeats) return { selected, outcome: 'limit' };
    return { selected: [...selected, seat.id], outcome: 'added' };
};

export interface Reconciliation {
    selected: number[];
    lostSeatIds: number[];
}

// После обновления карты из выбора уходят места, которые успел занять другой покупатель.
export const reconcileSelection = (selected: number[], seats: PublicSeat[]): Reconciliation => {
    const available = new Set(seats.filter((seat) => seat.status === 'AVAILABLE').map((seat) => seat.id));
    return {
        selected: selected.filter((id) => available.has(id)),
        lostSeatIds: selected.filter((id) => !available.has(id)),
    };
};

// Сумма на экране выбора — ориентир: окончательную считает сервер при оформлении заказа.
export const selectionTotalCents = (selected: number[], session: PublicSession): number => {
    const priceByCategory = new Map(session.categories.map((category) => [category.id, category.priceCents ?? 0]));
    const categoryBySeat = new Map(session.seats.map((seat) => [seat.id, seat.categoryId]));
    return selected.reduce((total, id) => total + (priceByCategory.get(categoryBySeat.get(id) ?? -1) ?? 0), 0);
};
