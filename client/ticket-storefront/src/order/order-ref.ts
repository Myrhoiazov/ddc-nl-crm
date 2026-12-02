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
export const rememberOrderToken = (orderToken: string, storage: TokenStorage = window.localStorage): boolean => {
    try {
        storage.setItem(STORAGE_KEY, orderToken);
        return true;
    } catch {
        return false;
    }
};

export const recallOrderToken = (storage: TokenStorage = window.localStorage): string | null => {
    try {
        const token = storage.getItem(STORAGE_KEY) ?? '';
        return TOKEN_PATTERN.test(token) ? token : null;
    } catch {
        return null;
    }
};
