// Токен заказа в адресе живёт только во фрагменте (#order=…): фрагмент не уходит на сервер
// и не попадает в журналы. В first-party хранилище он кладётся на странице верхнего уровня,
// чтобы пережить уход на оплату и возврат.

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;
const STORAGE_KEY = 'ddc-ticket-order';

export const formatOrderRef = (orderToken: string): string => `#order=${orderToken}`;

export const parseOrderRef = (hash: string): string | null => {
    const token = new URLSearchParams(hash.replace(/^#/, '')).get('order') ?? '';
    return TOKEN_PATTERN.test(token) ? token : null;
};

type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Токен в хранилище живёт неделю: дальше покупатель открывает заказ ссылкой из письма.
const TOKEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredToken {
    token: string;
    at: number;
}

// Хранилище может быть недоступно (приватный режим, сторонний контекст) и бросить исключение
// уже при обращении к window.localStorage, поэтому оно читается только внутри try.
const withStorage = <T>(storage: TokenStorage | undefined, fallback: T, work: (target: TokenStorage) => T): T => {
    try {
        return work(storage ?? window.localStorage);
    } catch {
        return fallback;
    }
};

export const rememberOrderToken = (orderToken: string, storage?: TokenStorage, now: number = Date.now()): boolean => (
    withStorage(storage, false, (target) => {
        target.setItem(STORAGE_KEY, JSON.stringify({ token: orderToken, at: now }));
        return true;
    })
);

const parseStored = (raw: string | null): StoredToken | null => {
    try {
        const value = JSON.parse(raw ?? '') as Partial<StoredToken>;
        return typeof value.token === 'string' && typeof value.at === 'number' ? { token: value.token, at: value.at } : null;
    } catch {
        return null;
    }
};

export const recallOrderToken = (storage?: TokenStorage, now: number = Date.now()): string | null => (
    withStorage(storage, null, (target) => {
        const stored = parseStored(target.getItem(STORAGE_KEY));
        const fresh = stored !== null && TOKEN_PATTERN.test(stored.token) && now - stored.at < TOKEN_LIFETIME_MS;
        return fresh ? stored.token : null;
    })
);

// Заказ завершён без билетов или не найден: держать его токен в браузере больше незачем.
export const forgetOrderToken = (storage?: TokenStorage): void => {
    withStorage(storage, undefined, (target) => target.removeItem(STORAGE_KEY));
};

export interface OrderTokenSource {
    hash: string;
    // Страница открыта сама по себе, а не во фрейме чужого сайта.
    isTopLevel: boolean;
    storage?: TokenStorage;
}

export interface ResolvedOrderToken {
    token: string | null;
    // Токен сохранён first-party: из адресной строки его можно убрать.
    canHideFromAddress: boolean;
}

// Токен приходит во фрагменте (ссылка из письма, переход после оформления) либо из хранилища
// (возврат с оплаты). Во фрейме хранилище ненадёжно, поэтому там токен остаётся во фрагменте.
export const resolveOrderToken = ({ hash, isTopLevel, storage }: OrderTokenSource): ResolvedOrderToken => {
    const fromAddress = parseOrderRef(hash);
    if (!fromAddress) return { token: isTopLevel ? recallOrderToken(storage) : null, canHideFromAddress: false };
    return { token: fromAddress, canHideFromAddress: isTopLevel && rememberOrderToken(fromAddress, storage) };
};

const LOCALE_KEY = 'ddc-ticket-lang';

// Адрес возврата с оплаты один на всех: язык покупателя запоминается перед уходом.
// Без хранилища страница результата откроется на языке по умолчанию.
export const rememberLocale = (locale: string, storage?: TokenStorage): void => {
    withStorage(storage, undefined, (target) => target.setItem(LOCALE_KEY, locale));
};

export const recallLocale = (storage?: TokenStorage): string | null => (
    withStorage(storage, null, (target) => target.getItem(LOCALE_KEY))
);
