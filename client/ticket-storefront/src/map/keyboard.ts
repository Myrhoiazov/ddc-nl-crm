import type { PublicSeat } from '../types';

// Управление картой с клавиатуры: стрелки переносят фокус на ближайшее место в нужную сторону,
// Enter и пробел выбирают его.

export type Direction = 'left' | 'right' | 'up' | 'down';

const DIRECTION_BY_KEY: Record<string, Direction> = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
};

const VECTORS: Record<Direction, { x: number; y: number }> = {
    left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
};

// Кандидат — место в секторе по направлению стрелки. Путь вперёд весит больше отклонения в
// сторону: фокус попадает в соседний ряд, даже если тот сдвинут, а не перепрыгивает через него.
const SIDEWAYS_WEIGHT = 0.75;
const SECTOR_WIDTH = 2;

type Positioned = Pick<PublicSeat, 'id' | 'x' | 'y'>;

export const findNeighbour = (seats: Positioned[], currentId: number, direction: Direction): number | null => {
    const current = seats.find((seat) => seat.id === currentId);
    if (!current) return null;
    const vector = VECTORS[direction];
    let best: { id: number; cost: number } | null = null;
    seats.forEach((seat) => {
        const forward = (seat.x - current.x) * vector.x + (seat.y - current.y) * vector.y;
        const sideways = Math.abs((seat.x - current.x) * vector.y) + Math.abs((seat.y - current.y) * vector.x);
        const cost = forward + sideways * SIDEWAYS_WEIGHT;
        if (forward > 0 && sideways <= forward * SECTOR_WIDTH && (!best || cost < best.cost)) best = { id: seat.id, cost };
    });
    return (best as { id: number } | null)?.id ?? null;
};

export interface KeyboardTarget {
    element: SVGSVGElement;
    getSeats(): Positioned[];
    focusSeat(seatId: number): void;
    chooseSeat(seatId: number): void;
}

const focusedSeatId = (event: KeyboardEvent): number | null => {
    const node = (event.target as Element | null)?.closest?.('[data-seat-id]');
    return node ? Number(node.getAttribute('data-seat-id')) : null;
};

export const attachKeyboard = (target: KeyboardTarget) => {
    target.element.addEventListener('keydown', (event) => {
        const seatId = focusedSeatId(event);
        if (seatId === null) return;
        const direction = DIRECTION_BY_KEY[event.key];
        if (direction) {
            event.preventDefault();
            const next = findNeighbour(target.getSeats(), seatId, direction);
            if (next !== null) target.focusSeat(next);
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            target.chooseSeat(seatId);
        }
    });
};
