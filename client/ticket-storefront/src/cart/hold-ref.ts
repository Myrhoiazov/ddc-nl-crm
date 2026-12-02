// Ссылка на удержание в адресе фрейма: ключ запроса и места. Она живёт во фрагменте URL,
// который не уходит на сервер и в журналы: ключ запроса работает как секрет удержания.
// По ней перезагруженный фрейм возвращает своё удержание, а не теряет места.

export interface HoldRef {
    requestKey: string;
    seatIds: number[];
}

const KEY_BYTES = 18;
const KEY_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;
const MAX_SEATS = 50;

const toBase64Url = (bytes: Uint8Array): string => (
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
);

// 144 случайных бита: сервер принимает ключ не слабее 128 бит.
export const createRequestKey = (random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string => (
    toBase64Url(random(new Uint8Array(KEY_BYTES)))
);

export const formatHoldRef = ({ requestKey, seatIds }: HoldRef): string => `#hold=${requestKey}&seats=${seatIds.join('.')}`;

const parseSeatIds = (value: string | null): number[] | null => {
    const parts = (value ?? '').split('.');
    const valid = parts.length <= MAX_SEATS && parts.every((part) => /^[1-9]\d{0,9}$/.test(part));
    return valid ? parts.map(Number) : null;
};

export const parseHoldRef = (hash: string): HoldRef | null => {
    const query = new URLSearchParams(hash.replace(/^#/, ''));
    const requestKey = query.get('hold') ?? '';
    const seatIds = parseSeatIds(query.get('seats'));
    return KEY_PATTERN.test(requestKey) && seatIds ? { requestKey, seatIds } : null;
};

const sameSeats = (first: number[], second: number[]): boolean => (
    first.length === second.length && [...first].sort().join() === [...second].sort().join()
);

// Ключ привязан к набору мест: после изменения выбора нужен новый, иначе сервер отклонит запрос.
export const holdRefFor = (seatIds: number[], previous: HoldRef | null, createKey: () => string = createRequestKey): HoldRef => (
    previous && sameSeats(previous.seatIds, seatIds) ? previous : { requestKey: createKey(), seatIds: [...seatIds] }
);
