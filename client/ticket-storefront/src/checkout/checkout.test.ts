import { ApiError } from '../api';
import {
    forgetOrderToken, formatOrderRef, parseOrderRef, recallLocale, recallOrderToken, rememberLocale, rememberOrderToken, resolveOrderToken,
} from '../order/order-ref';
import { orderViewOf, statusPollDelay } from '../order/status';
import { readStorefrontParams } from '../params';
import { describeCheckoutFailure } from './checkout-outcome';
import { normalizeBuyer, validateBuyer } from './validation';

const TOKEN = 'o'.repeat(43);

test('buyer details follow the server rules', () => {
    expect(validateBuyer({ name: 'Anna de Vries', email: 'anna@example.com', acceptTerms: true })).toEqual([]);
    expect(validateBuyer({ name: 'A', email: 'anna@example.com', acceptTerms: true })).toEqual(['name']);
    expect(validateBuyer({ name: 'x'.repeat(121), email: 'anna@example', acceptTerms: false })).toEqual(['name', 'email', 'acceptTerms']);
    expect(validateBuyer({ name: 'Anna', email: `${'a'.repeat(190)}@example.com`, acceptTerms: true })).toEqual(['email']);
    expect(normalizeBuyer({ name: '  Anna  ', email: ' Anna@Example.COM ', acceptTerms: true })).toEqual({ name: 'Anna', email: 'anna@example.com' });
});

test('checkout refusals are told apart by status', () => {
    const kinds = [400, 403, 404, 409, 410, 429, 503, 500].map((status) => describeCheckoutFailure(new ApiError(status)));
    expect(kinds).toEqual(['invalid', 'captcha', 'holdGone', 'closed', 'holdGone', 'busy', 'paymentUnavailable', 'failed']);
    expect(describeCheckoutFailure(new TypeError('Failed to fetch'))).toBe('failed');
});

test('the order token travels only in the URL fragment', () => {
    expect(formatOrderRef(TOKEN)).toBe(`#order=${TOKEN}`);
    expect(parseOrderRef(`#order=${TOKEN}`)).toBe(TOKEN);
    expect(parseOrderRef('#order=short')).toBeNull();
    expect(parseOrderRef('#order=<script>alert(1)</script>')).toBeNull();
    expect(parseOrderRef('')).toBeNull();
});

const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
    };
};

const blockedStorage = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); },
};

test('the token is remembered when storage works and its absence is not an error', () => {
    const storage = memoryStorage();
    expect(rememberOrderToken(TOKEN, storage)).toBe(true);
    expect(recallOrderToken(storage)).toBe(TOKEN);

    expect(rememberOrderToken(TOKEN, blockedStorage)).toBe(false);
    expect(recallOrderToken(blockedStorage)).toBeNull();
    storage.setItem('ddc-ticket-order', 'garbage');
    expect(recallOrderToken(storage)).toBeNull();
});

test('a stored token expires after a week and can be forgotten', () => {
    const storage = memoryStorage();
    const day = 24 * 60 * 60 * 1000;
    rememberOrderToken(TOKEN, storage, 1_000);
    expect(recallOrderToken(storage, 1_000 + 6 * day)).toBe(TOKEN);
    expect(recallOrderToken(storage, 1_000 + 7 * day)).toBeNull();

    rememberOrderToken(TOKEN, storage);
    forgetOrderToken(storage);
    expect(recallOrderToken(storage)).toBeNull();
    expect(() => forgetOrderToken(blockedStorage)).not.toThrow();
});

test('a browser that refuses access to localStorage itself does not break the storefront', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new DOMException('denied', 'SecurityError'); } });
    try {
        expect(recallLocale()).toBeNull();
        expect(() => rememberLocale('ru')).not.toThrow();
        expect(recallOrderToken()).toBeNull();
        expect(rememberOrderToken(TOKEN)).toBe(false);
        expect(() => forgetOrderToken()).not.toThrow();
    } finally {
        if (original) Object.defineProperty(window, 'localStorage', original);
    }
});

test('a token from the address is stored and hidden only on a top-level page', () => {
    const storage = memoryStorage();
    expect(resolveOrderToken({ hash: `#order=${TOKEN}`, isTopLevel: true, storage })).toEqual({ token: TOKEN, canHideFromAddress: true });
    expect(resolveOrderToken({ hash: '', isTopLevel: true, storage })).toEqual({ token: TOKEN, canHideFromAddress: false });
});

test('inside a frame the token stays in the address and storage is not trusted', () => {
    const storage = memoryStorage();
    expect(resolveOrderToken({ hash: `#order=${TOKEN}`, isTopLevel: false, storage })).toEqual({ token: TOKEN, canHideFromAddress: false });
    expect(storage.getItem('ddc-ticket-order')).toBeNull();
    rememberOrderToken(TOKEN, storage);
    expect(resolveOrderToken({ hash: '', isTopLevel: false, storage }).token).toBeNull();
});

test('a top-level page with blocked storage keeps the token in the address', () => {
    expect(resolveOrderToken({ hash: `#order=${TOKEN}`, isTopLevel: true, storage: blockedStorage })).toEqual({ token: TOKEN, canHideFromAddress: false });
});

test('the buyer language survives the trip to the payment page', () => {
    const storage = memoryStorage();
    rememberLocale('uk', storage);
    expect(readStorefrontParams('?step=order', recallLocale(storage)).locale).toBe('uk');
    expect(readStorefrontParams('?step=order&lang=en', recallLocale(storage)).locale).toBe('en');
    expect(readStorefrontParams('?step=order', 'xx').locale).toBe('nl');
});

test('order statuses map to buyer views and polling slows down, then stops', () => {
    expect(['PENDING_PAYMENT', 'PAID', 'EXPIRED', 'CANCELLED', 'NEEDS_REVIEW', 'PARTIALLY_REFUNDED', 'UNKNOWN'].map((status) => orderViewOf({ status })))
        .toEqual(['awaiting', 'paid', 'expired', 'cancelled', 'review', 'paid', 'review']);
    expect(orderViewOf({ status: 'REFUNDED' })).toBe('refunded');
    expect([0, 19, 20, 31, 32].map(statusPollDelay)).toEqual([3_000, 3_000, 10_000, 10_000, null]);
});
