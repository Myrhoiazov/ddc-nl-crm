import assert from 'node:assert/strict';
import test from 'node:test';
import { countSeats, generateCustomSeatMap, generateSeatMap, SEAT_PITCH } from './seat-map.generator';
import { createSeatMapSchema, createVenueSchema, parsePositiveId, updateSeatsSchema } from './venue.schema';

const HALL_260 = [
    { categoryName: 'VIP', rows: 3, seatsPerRow: 20 },
    { categoryName: 'Standard', rows: 10, seatsPerRow: 20 },
];

test('manual layout rejects categories without seats to avoid unavailable starting prices', () => {
    const request = {
        name: 'Hall',
        categories: ['Standard', 'Unused'],
        rows: [{ label: '0', categoryIndex: 0, slots: ['1'] }],
    };
    assert.equal(createSeatMapSchema.safeParse(request).success, false);
    assert.equal(createSeatMapSchema.safeParse({ ...request, categories: ['Standard'] }).success, true);
});

test('generateSeatMap produces every seat of the 260-seat hall with unique labels', () => {
    const map = generateSeatMap(HALL_260);
    const labels = new Set(map.seats.map((seat) => `${seat.rowLabel}-${seat.seatLabel}`));

    assert.equal(countSeats(HALL_260), 260);
    assert.equal(map.seats.length, 260);
    assert.equal(labels.size, 260);
    assert.deepEqual(map.categories.map((category) => [category.code, category.name, category.colorSlot]), [
        ['C1', 'VIP', 1],
        ['C2', 'Standard', 2],
    ]);
});

test('generateSeatMap numbers rows continuously across blocks and assigns categories', () => {
    const map = generateSeatMap(HALL_260);

    assert.equal(map.seats.filter((seat) => seat.categoryCode === 'C1').length, 60);
    assert.deepEqual(Array.from(new Set(map.seats.map((seat) => seat.rowLabel))).length, 13);
    assert.equal(map.seats[60].rowLabel, '4');
    assert.equal(map.seats[60].categoryCode, 'C2');
});

test('generateSeatMap centres a shorter row and never overlaps seats', () => {
    const map = generateSeatMap([
        { categoryName: 'Front', rows: 1, seatsPerRow: 4 },
        { categoryName: 'Back', rows: 1, seatsPerRow: 6 },
    ]);
    const positions = new Set(map.seats.map((seat) => `${seat.x}:${seat.y}`));

    assert.equal(positions.size, map.seats.length);
    assert.equal(map.seats[0].x - map.seats[4].x, SEAT_PITCH);
    assert.equal(map.canvas.width > 6 * SEAT_PITCH, true);
});

const OBA_FULL_ROW = ['2', '4', '6', '8', '10', '12', '14', '16', '18', '20', '21', '19', '17', '15', '13', '11', '9', '7', '5', '3', '1'];
const OBA_SOUND_DESK_ROW = ['2', '4', '6', '8', '10', '12', '14', '16', null, null, null, null, null, '15', '13', '11', '9', '7', '5', '3', '1'];
const OBA_BACK_ROW = ['2', '4', '6', '8', '10', '12', '14', '16', '18', '17', '15', '13', '11', '9', '7', '5', '3', '1'];
const OBA_ROWS = [OBA_BACK_ROW, OBA_FULL_ROW, OBA_FULL_ROW, OBA_FULL_ROW, OBA_SOUND_DESK_ROW, OBA_SOUND_DESK_ROW,
    ...Array.from({ length: 7 }, () => OBA_FULL_ROW)];

test('generateCustomSeatMap keeps OBA Theater numbering, gaps and 260 physical seats', () => {
    const rows = OBA_ROWS.map((slots, index) => ({ label: String(12 - index), categoryIndex: 0, slots }));
    const map = generateCustomSeatMap({ categories: ['Standard'], rows }, 'BOTTOM');
    const soundDeskRow = map.seats.filter((seat) => seat.rowLabel === '7');

    assert.equal(map.seats.length, 260);
    assert.deepEqual(map.canvas, { width: 920, height: 600, seatSize: 28, stageEdge: 'BOTTOM' });
    assert.deepEqual(map.seats[0], { categoryCode: 'C1', rowLabel: '12', seatLabel: '2', x: 100, y: 40 });
    assert.deepEqual(map.seats[259], { categoryCode: 'C1', rowLabel: '0', seatLabel: '1', x: 840, y: 520 });
    assert.equal(soundDeskRow.length, 16);
    assert.deepEqual(soundDeskRow.slice(7, 9).map(({ seatLabel, x }) => [seatLabel, x]), [['16', 320], ['15', 560]]);
});

test('createSeatMapSchema rejects empty, oversized and unknown input', () => {
    assert.equal(createSeatMapSchema.safeParse({ name: 'Hall', blocks: HALL_260 }).success, true);
    assert.equal(createSeatMapSchema.safeParse({ name: 'Hall', blocks: [] }).success, false);
    assert.equal(createSeatMapSchema.safeParse({ name: ' ', blocks: HALL_260 }).success, false);
    assert.equal(createSeatMapSchema.safeParse({
        name: 'Hall',
        blocks: [{ categoryName: 'A', rows: 100, seatsPerRow: 100 }],
    }).success, false);
    assert.equal(createSeatMapSchema.safeParse({ name: 'Hall', blocks: HALL_260, status: 'PUBLISHED' }).success, false);
});

test('createSeatMapSchema accepts named rows with empty positions and a stage edge', () => {
    const parsed = createSeatMapSchema.safeParse({
        name: 'Hall',
        categories: ['Standard'],
        rows: [{ label: ' 0 ', categoryIndex: 0, slots: [null, ' 2 ', null, '1', null] }],
        stageEdge: 'BOTTOM',
    });

    assert.deepEqual(parsed, {
        success: true,
        data: {
            name: 'Hall',
            categories: ['Standard'],
            rows: [{ label: '0', categoryIndex: 0, slots: [null, '2', null, '1', null] }],
            stageEdge: 'BOTTOM',
        },
    });
});

test('createSeatMapSchema rejects custom rows that cannot become a valid inventory', () => {
    const row = { label: 'A', categoryIndex: 0, slots: ['1'] };
    const fullRow = Array.from({ length: 100 }, (_, index) => String(index + 1));
    const invalidRows = [
        [row, { ...row, label: ' a ' }],
        [{ ...row, slots: ['À', null, 'a'] }],
        [{ ...row, slots: [null, null] }],
        [{ ...row, categoryIndex: 1 }],
        [{ ...row, slots: [...fullRow, null] }],
        Array.from({ length: 21 }, (_, index) => ({ ...row, label: String(index), slots: fullRow })),
    ];

    invalidRows.forEach((rows, index) => {
        const request = { name: 'Hall', categories: ['Standard'], rows };
        assert.equal(createSeatMapSchema.safeParse(request).success, false, `invalid rows ${index + 1}`);
    });
});

test('createVenueSchema trims the name and parsePositiveId rejects bad ids', () => {
    const parsed = createVenueSchema.safeParse({ name: '  Theater  ' });

    assert.equal(parsed.success && parsed.data.name, 'Theater');
    assert.equal(createVenueSchema.safeParse({ name: '' }).success, false);
    assert.equal(parsePositiveId('12'), 12);
    assert.equal(parsePositiveId('0'), null);
    assert.equal(parsePositiveId('abc'), null);
});

test('updateSeatsSchema requires seats and at least one change', () => {
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [1, 2], isDefaultBlocked: true }).success, true);
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [1], categoryId: 3 }).success, true);
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [1] }).success, false);
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [], isDefaultBlocked: true }).success, false);
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [0], isDefaultBlocked: true }).success, false);
    assert.equal(updateSeatsSchema.safeParse({ seatIds: [1], isDefaultBlocked: true, x: 10 }).success, false);
});
