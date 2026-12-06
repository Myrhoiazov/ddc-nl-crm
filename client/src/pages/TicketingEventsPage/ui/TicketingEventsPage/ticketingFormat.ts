// Форматирование и разбор значений форм страницы событий — чистые функции.

export { formatDateTime, formatMoney } from '@/entities/TicketOrder';

// «25», «25,5», «25.50» -> центы; пустое или некорректное значение -> null.
export const parsePriceToCents = (value: string): number | null => {
    const normalized = value.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    return Math.round(Number(normalized) * 100);
};

// Значение <input type="datetime-local"> трактуется как местное время браузера.
export const localInputToIso = (value: string): string | null => {
    const date = new Date(value);
    return value && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};

const pad = (value: number) => String(value).padStart(2, '0');

// Обратное к localInputToIso: момент времени -> значение <input type="datetime-local"> в местном времени.
export const isoToLocalInput = (iso: string | null): string => {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
