import { reconcileSelection, selectionTotalCents, toggleSeat } from './selection';
import { testSeat, testSession } from './session.testHelpers';

test('a free seat is added and a chosen seat is removed', () => {
    expect(toggleSeat([], testSeat(1), 2)).toEqual({ selected: [1], outcome: 'added' });
    expect(toggleSeat([1, 2], testSeat(1), 2)).toEqual({ selected: [2], outcome: 'removed' });
});

test('a taken seat and a seat over the order limit are refused', () => {
    expect(toggleSeat([1], testSeat(4, { status: 'TAKEN' }), 2)).toEqual({ selected: [1], outcome: 'taken' });
    expect(toggleSeat([1, 2], testSeat(3), 2)).toEqual({ selected: [1, 2], outcome: 'limit' });
});

test('a chosen seat can be removed even after someone else took it', () => {
    expect(toggleSeat([4], testSeat(4, { status: 'TAKEN' }), 2).outcome).toBe('removed');
});

test('a refreshed map drops seats that are no longer free', () => {
    const fresh = [testSeat(1), testSeat(2, { status: 'TAKEN' })];
    expect(reconcileSelection([1, 2, 3], fresh)).toEqual({ selected: [1], lostSeatIds: [2, 3] });
});

test('the selection total follows category prices', () => {
    expect(selectionTotalCents([1, 3], testSession())).toBe(7000);
    expect(selectionTotalCents([], testSession())).toBe(0);
});
