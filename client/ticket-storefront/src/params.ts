import type { Locale } from './types';

// Параметры витрины приходят из шорткода сайта: ?event=<slug>&lang=<язык>&theme=<схема>.

export const LOCALES: readonly Locale[] = ['nl', 'en', 'ru', 'uk'];
export const DEFAULT_LOCALE: Locale = 'nl';

export type Theme = 'light' | 'dark' | 'auto';

// Шаги витрины: карта мест, корзина с удержанием, заказ и переход к оплате.
const STEPS = ['seats', 'cart', 'order', 'pay'] as const;

export type StorefrontStep = typeof STEPS[number];

export interface StorefrontParams {
    eventSlug: string | null;
    sessionId: number | null;
    // Шаг внутри сеанса: карта мест или корзина с удержанием.
    step: StorefrontStep;
    locale: Locale;
    theme: Theme;
}

// Формат совпадает с серверным eventSlugSchema: остальное сервер всё равно отклонит.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 120;

const isLocale = (value: string): value is Locale => (LOCALES as readonly string[]).includes(value);

// Polylang отдаёт язык и как «nl», и как «nl_NL»/«nl-NL».
export const resolveLocale = (value: string | null): Locale => {
    const language = (value ?? '').trim().toLowerCase().split(/[-_]/)[0];
    return isLocale(language) ? language : DEFAULT_LOCALE;
};

const resolveSlug = (value: string | null): string | null => {
    const slug = (value ?? '').trim();
    return slug.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug) ? slug : null;
};

const resolveSessionId = (value: string | null): number | null => (
    value !== null && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null
);

const resolveTheme = (value: string | null): Theme => (value === 'light' || value === 'dark' ? value : 'auto');

// fallbackLocale — язык, запомненный перед уходом на оплату: адрес возврата его не несёт.
export const readStorefrontParams = (search: string, fallbackLocale: string | null = null): StorefrontParams => {
    const query = new URLSearchParams(search);
    return {
        eventSlug: resolveSlug(query.get('event')),
        sessionId: resolveSessionId(query.get('session')),
        step: STEPS.find((step) => step === query.get('step')) ?? 'seats',
        locale: resolveLocale(query.get('lang') ?? fallbackLocale),
        theme: resolveTheme(query.get('theme')),
    };
};

export interface ThemeHints {
    systemPrefersDark: boolean;
    // Витрина встроена в страницу сайта.
    framed: boolean;
}

// Во фрейме витрина — часть чужой страницы: её тему задаёт сайт параметром theme, а системная
// тема устройства не учитывается, иначе на светлом сайте появился бы тёмный блок.
export const isDarkTheme = (theme: Theme, { systemPrefersDark, framed }: ThemeHints): boolean => (
    theme === 'dark' || (theme === 'auto' && systemPrefersDark && !framed)
);

// Ссылка на экран витрины: язык и тема переходят вместе с покупателем.
export const buildStorefrontQuery = (params: StorefrontParams, sessionId: number | null, step: StorefrontStep = 'seats'): string => {
    const query = new URLSearchParams();
    if (params.eventSlug) query.set('event', params.eventSlug);
    if (sessionId !== null) query.set('session', String(sessionId));
    if (step !== 'seats') query.set('step', step);
    query.set('lang', params.locale);
    if (params.theme !== 'auto') query.set('theme', params.theme);
    return `?${query.toString()}`;
};
