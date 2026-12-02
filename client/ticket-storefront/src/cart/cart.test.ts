import { ApiError } from '../api';
import { describeHoldFailure } from './hold-outcome';
import { createRequestKey, formatHoldRef, holdRefFor, parseHoldRef } from './hold-ref';
import { crossedMark, formatCountdown, remainingSeconds } from './timer';

const KEY = 'k'.repeat(24);

test('a request key is url-safe and at least 128 bits strong', () => {
    const key = createRequestKey((bytes) => bytes.fill(255));
    expect(key).toMatch(/^[A-Za-z0-9_-]{22,128}$/);
    expect(key).toHaveLength(24);
    expect(createRequestKey()).not.toBe(createRequestKey());
});

test('the hold reference round-trips through the URL fragment', () => {
    const ref = { requestKey: KEY, seatIds: [12, 7, 301] };
    expect(formatHoldRef(ref)).toBe(`#hold=${KEY}&seats=12.7.301`);
    expect(parseHoldRef(formatHoldRef(ref))).toEqual(ref);
});

test('a damaged hold reference is rejected', () => {
    expect(parseHoldRef('')).toBeNull();
    expect(parseHoldRef(`#hold=short&seats=1`)).toBeNull();
    expect(parseHoldRef(`#hold=${KEY}`)).toBeNull();
    expect(parseHoldRef(`#hold=${KEY}&seats=1.x`)).toBeNull();
    expect(parseHoldRef(`#hold=${KEY}&seats=0`)).toBeNull();
    expect(parseHoldRef(`#hold=${KEY}&seats=${Array.from({ length: 51 }, (_, index) => index + 1).join('.')}`)).toBeNull();
});

test('a retry for the same seats keeps the key and a changed selection gets a new one', () => {
    const first = holdRefFor([1, 2], null, () => 'key-one');
    expect(holdRefFor([2, 1], first, () => 'key-two')).toBe(first);
    expect(holdRefFor([1, 2, 3], first, () => 'key-two')).toEqual({ requestKey: 'key-two', seatIds: [1, 2, 3] });
});

test('hold refusals are told apart', () => {
    expect(describeHoldFailure(new ApiError(409, { unavailableSeatIds: [3, 4] }))).toEqual({ kind: 'unavailable', seatIds: [3, 4] });
    expect(describeHoldFailure(new ApiError(409, { reason: 'REQUEST_KEY_REUSED' }))).toEqual({ kind: 'ended' });
    expect(describeHoldFailure(new ApiError(409, { reason: 'SALES_CLOSED' }))).toEqual({ kind: 'closed' });
    expect(describeHoldFailure(new ApiError(429))).toEqual({ kind: 'busy' });
    expect(describeHoldFailure(new ApiError(500))).toEqual({ kind: 'failed' });
    expect(describeHoldFailure(new TypeError('Failed to fetch'))).toEqual({ kind: 'failed' });
});

test('the countdown follows the server clock, not the device clock', () => {
    const deviceNow = Date.parse('2027-03-01T10:00:00.000Z');
    const hold = { expiresAt: '2027-03-01T10:10:00.000Z', clockOffsetMs: 0 };

    expect(remainingSeconds(hold, deviceNow)).toBe(600);
    // Часы устройства отстают на две минуты: по серверу осталось восемь минут, а не десять.
    expect(remainingSeconds({ ...hold, clockOffsetMs: 120_000 }, deviceNow)).toBe(480);
    expect(remainingSeconds(hold, deviceNow + 3_600_000)).toBe(0);
    expect(remainingSeconds(hold, deviceNow + 598_500)).toBe(1);
    expect(remainingSeconds(hold, deviceNow + 599_500)).toBe(0);
});

test('the countdown reads as minutes and seconds', () => {
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(0)).toBe('0:00');
});

test('the screen reader hears the countdown only at marks, even after a background pause', () => {
    expect(crossedMark(301, 300)).toBe(300);
    expect(crossedMark(300, 299)).toBeNull();
    expect(crossedMark(250, 249)).toBeNull();
    // Вкладка была в фоне: за один тик пройдено несколько отметок — объявляется ближайшая пройденная сверху.
    expect(crossedMark(400, 50)).toBe(300);
    expect(crossedMark(31, 0)).toBe(30);
});
