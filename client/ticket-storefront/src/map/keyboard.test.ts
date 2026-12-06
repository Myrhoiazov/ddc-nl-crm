import { findNeighbour } from './keyboard';
import { fitView, revealBox, zoomAt } from './viewport';

// Три ряда: средний короче и центрирован, как в схемах генератора.
const seats = [
    { id: 1, x: 40, y: 40 }, { id: 2, x: 80, y: 40 }, { id: 3, x: 120, y: 40 }, { id: 4, x: 160, y: 40 },
    { id: 5, x: 60, y: 80 }, { id: 6, x: 100, y: 80 }, { id: 7, x: 140, y: 80 },
    { id: 8, x: 40, y: 120 }, { id: 9, x: 80, y: 120 },
];

test('arrows move along the row to the next seat', () => {
    expect(findNeighbour(seats, 2, 'right')).toBe(3);
    expect(findNeighbour(seats, 2, 'left')).toBe(1);
});

test('arrows cross rows to the nearest seat even when rows are offset', () => {
    expect(findNeighbour(seats, 2, 'down')).toBe(5);
    expect(findNeighbour(seats, 6, 'up')).toBe(2);
    expect(findNeighbour(seats, 7, 'down')).toBe(9);
});

test('there is no neighbour past the edge of the hall or for an unknown seat', () => {
    expect(findNeighbour(seats, 1, 'left')).toBeNull();
    expect(findNeighbour(seats, 4, 'right')).toBeNull();
    expect(findNeighbour(seats, 1, 'up')).toBeNull();
    expect(findNeighbour(seats, 99, 'right')).toBeNull();
});

test('a focused seat outside the zoomed view is brought into it', () => {
    const canvas = { width: 800, height: 400 };
    const zoomed = zoomAt(fitView(canvas), canvas, 4, { x: 0, y: 0 });
    const revealed = revealBox(zoomed, canvas, { x: 500, y: 300, size: 28 });

    expect(revealed.x + revealed.width).toBeGreaterThanOrEqual(528);
    expect(revealed.y + revealed.height).toBeGreaterThanOrEqual(328);
    expect(revealBox(zoomed, canvas, { x: 40, y: 40, size: 28 })).toEqual(zoomed);
});
