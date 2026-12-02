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

type TokenStorage = Pick<Storage, 'getItem' | 'setItem'>;

// Хранилище может быть недоступно (приватный режим, сторонний контекст): это не ошибка.
export const rememberOrderToken = (orderToken: string, storage?: TokenStorage): boolean => {
    try {
        (storage ?? window.localStorage).setItem(STORAGE_KEY, orderToken);
        return true;
    } catch {
        return false;
    }
};

export const recallOrderToken = (storage?: TokenStorage): string | null => {
    try {
        const token = (storage ?? window.localStorage).getItem(STORAGE_KEY) ?? '';
        return TOKEN_PATTERN.test(token) ? token : null;
    } catch {
        return null;
    }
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
export const rememberLocale = (locale: string, storage: TokenStorage = window.localStorage): void => {
    try {
        storage.setItem(LOCALE_KEY, locale);
    } catch {
        // Без хранилища страница результата откроется на языке по умолчанию.
    }
};

export const recallLocale = (storage: TokenStorage = window.localStorage): string | null => {
    try {
        return storage.getItem(LOCALE_KEY);
    } catch {
        return null;
    }
};
