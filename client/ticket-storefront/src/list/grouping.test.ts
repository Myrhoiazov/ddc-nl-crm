import { testSeat } from '../map/session.testHelpers';
import { groupSeatsByRow } from './grouping';

test('seats are grouped by section and row in natural order', () => {
    const rows = groupSeatsByRow([
        testSeat(1, { rowLabel: '10', seatLabel: '2' }),
        testSeat(2, { rowLabel: '2', seatLabel: '10' }),
        testSeat(3, { rowLabel: '2', seatLabel: '9' }),
        testSeat(4, { rowLabel: '10', seatLabel: '1' }),
        testSeat(5, { sectionLabel: 'Balcony', rowLabel: '1', seatLabel: '1' }),
    ]);

    expect(rows.map((row) => [row.sectionLabel, row.rowLabel, row.seats.map((seat) => seat.seatLabel)])).toEqual([
        ['', '2', ['9', '10']],
        ['', '10', ['1', '2']],
        ['Balcony', '1', ['1']],
    ]);
});

test('rows with the same number in different sections stay apart', () => {
    const rows = groupSeatsByRow([testSeat(1, { sectionLabel: 'A' }), testSeat(2, { sectionLabel: 'B' })]);
    expect(rows).toHaveLength(2);
});
