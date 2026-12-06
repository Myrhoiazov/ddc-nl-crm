import type { Locale } from './types';

// Чистое форматирование: цены, даты и множественное число на языке покупателя.

const INTL_TAGS: Record<Locale, string> = { nl: 'nl-NL', en: 'en-GB', ru: 'ru-RU', uk: 'uk-UA' };

// Время сеанса показывается по часам площадки, а не устройства покупателя.
export const VENUE_TIME_ZONE = 'Europe/Amsterdam';

// narrowSymbol: без него украинская локаль пишет «EUR» вместо знака €.
export const formatPrice = (cents: number, currency: string, locale: Locale): string => (
    new Intl.NumberFormat(INTL_TAGS[locale], { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(cents / 100)
);

export const formatSessionDate = (iso: string, locale: Locale): string => (
    new Intl.DateTimeFormat(INTL_TAGS[locale], {
        weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: VENUE_TIME_ZONE,
    }).format(new Date(iso))
);

export const formatSessionTime = (iso: string, locale: Locale): string => (
    new Intl.DateTimeFormat(INTL_TAGS[locale], {
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: VENUE_TIME_ZONE,
    }).format(new Date(iso))
);

export type PluralForms = { other: string } & Partial<Record<'one' | 'few' | 'many', string>>;

export const pluralize = (count: number, forms: PluralForms, locale: Locale): string => {
    const rule = new Intl.PluralRules(INTL_TAGS[locale]).select(count) as keyof PluralForms;
    return (forms[rule] ?? forms.other).replace('{count}', String(count));
};

export const fill = (template: string, values: Record<string, string>): string => (
    template.replace(/\{(\w+)\}/g, (placeholder, name: string) => values[name] ?? placeholder)
);
