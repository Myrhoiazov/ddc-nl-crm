import { fill, formatPrice, formatSessionDate, formatSessionTime, pluralize } from './format';
import { DICTIONARIES } from './i18n';
import { LOCALES } from './params';

const normalizeSpaces = (value: string) => value.replace(/\s/g, ' ');

test('prices use the currency format of the buyer language', () => {
    expect(normalizeSpaces(formatPrice(2500, 'EUR', 'nl'))).toBe('€ 25,00');
    expect(formatPrice(2550, 'EUR', 'en')).toBe('€25.50');
    expect(normalizeSpaces(formatPrice(2500, 'EUR', 'ru'))).toBe('25,00 €');
    expect(normalizeSpaces(formatPrice(2500, 'EUR', 'uk'))).toBe('25,00 €');
});

test('session time follows the venue clock, not the device time zone', () => {
    // 18:30 UTC зимой — это 19:30 в Амстердаме.
    expect(formatSessionTime('2027-01-20T18:30:00.000Z', 'nl')).toBe('19:30');
    // 22:30 UTC летом — уже следующий день в Амстердаме.
    expect(formatSessionDate('2027-07-20T22:30:00.000Z', 'en')).toContain('21 July 2027');
    expect(formatSessionDate('2027-01-20T18:30:00.000Z', 'ru')).toContain('20 января 2027');
});

test('seat counts use the plural rules of each language', () => {
    const seats = (count: number, locale: 'nl' | 'en' | 'ru' | 'uk') => pluralize(count, DICTIONARIES[locale].seatsLeft, locale);

    expect(seats(1, 'nl')).toBe('Nog 1 plaats');
    expect(seats(5, 'en')).toBe('5 seats left');
    expect([1, 3, 5, 21, 12].map((count) => seats(count, 'ru'))).toEqual([
        'Осталось 1 место', 'Осталось 3 места', 'Осталось 5 мест', 'Осталось 21 место', 'Осталось 12 мест',
    ]);
    expect(seats(4, 'uk')).toBe('Залишилось 4 місця');
});

test('placeholders are filled and unknown ones are left visible', () => {
    expect(fill('From {price}', { price: '€25' })).toBe('From €25');
    expect(fill('From {price}', {})).toBe('From {price}');
});

const collectStrings = (value: unknown): string[] => (
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collectStrings)
);

const placeholders = (value: unknown): string[] => collectStrings(value)
    .flatMap((text) => text.match(/\{\w+\}/g) ?? [])
    .sort();

test('every dictionary is complete and keeps the placeholders of the Dutch reference', () => {
    const reference = DICTIONARIES.nl;
    LOCALES.forEach((locale) => {
        const dictionary = DICTIONARIES[locale];
        expect(Object.keys(dictionary).sort()).toEqual(Object.keys(reference).sort());
        expect(collectStrings(dictionary).every((text) => text.trim().length > 0)).toBe(true);
        (Object.keys(reference) as (keyof typeof reference)[]).forEach((key) => {
            expect(new Set(placeholders(dictionary[key]))).toEqual(new Set(placeholders(reference[key])));
        });
    });
});
