import { ApiError } from '../api';
import { formatOrderRef, parseOrderRef, recallOrderToken, rememberOrderToken } from '../order/order-ref';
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

test('the token is remembered when storage works and its absence is not an error', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(rememberOrderToken(TOKEN, storage)).toBe(true);
    expect(recallOrderToken(storage)).toBe(TOKEN);

    const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(rememberOrderToken(TOKEN, blocked)).toBe(false);
    expect(recallOrderToken(blocked)).toBeNull();
    expect(recallOrderToken({ getItem: () => 'garbage', setItem: () => {} })).toBeNull();
});
