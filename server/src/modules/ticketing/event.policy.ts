import type { ManualSessionStatus, SessionPriceInput } from './event.schema';

// Чистые правила событий и сеансов: без I/O.

const SLUG_MAX_LENGTH = 80;

// Русские и украинские буквы пишутся латиницей, чтобы адрес события в шорткоде читался.
const CYRILLIC_TO_LATIN: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
    ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

const transliterate = (text: string): string => (
    Array.from(text).map((letter) => CYRILLIC_TO_LATIN[letter] ?? letter).join('')
);

// Латиница и цифры из названия, кириллица — транслитом; если от названия ничего не осталось —
// «event». Суффикс делает слаг уникальным и неугадываемым для черновиков.
export const buildEventSlug = (title: string, suffix: string): string => {
    const base = transliterate(title.toLowerCase())
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, SLUG_MAX_LENGTH);
    return `${base || 'event'}-${suffix}`;
};

export type PriceCoverage =
    | { kind: 'ok' }
    | { kind: 'mismatch'; missingCategoryIds: number[]; unknownCategoryIds: number[] };

// Цена обязана быть ровно у каждой категории схемы: без пропусков, чужих и повторов.
export const checkPriceCoverage = (categoryIds: number[], prices: SessionPriceInput[]): PriceCoverage => {
    const priced = prices.map((price) => price.categoryId);
    const missingCategoryIds = categoryIds.filter((id) => !priced.includes(id));
    const unknownCategoryIds = priced.filter((id, index) => !categoryIds.includes(id) || priced.indexOf(id) !== index);
    return missingCategoryIds.length + unknownCategoryIds.length === 0
        ? { kind: 'ok' }
        : { kind: 'mismatch', missingCategoryIds, unknownCategoryIds };
};

export const isSalesWindowValid = (window: { startsAt: Date; salesStartAt: Date | null; salesEndAt: Date | null }): boolean => {
    const { startsAt, salesStartAt, salesEndAt } = window;
    if (salesStartAt && salesEndAt && salesStartAt.getTime() >= salesEndAt.getTime()) return false;
    return !salesStartAt || salesStartAt.getTime() < startsAt.getTime();
};

// Ручные переходы статуса сеанса. Публикация (DRAFT -> ON_SALE) — отдельная операция с
// генерацией инвентаря; CLOSED и CANCELLED обратно не открываются. Отмена сеанса только
// прекращает продажу и вход: деньги возвращает менеджер по каждому заказу отдельно.
const ALLOWED_FROM: Record<ManualSessionStatus, ManualSessionStatus[]> = {
    ON_SALE: ['PAUSED'],
    PAUSED: ['ON_SALE'],
    CLOSED: ['ON_SALE', 'PAUSED'],
    CANCELLED: ['ON_SALE', 'PAUSED', 'CLOSED'],
};

export const allowedSourceStatuses = (target: ManualSessionStatus): ManualSessionStatus[] => ALLOWED_FROM[target];
