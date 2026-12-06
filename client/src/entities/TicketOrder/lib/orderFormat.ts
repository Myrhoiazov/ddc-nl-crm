import type { TicketOrderItem } from '../model/types/ticketOrder';

export const formatMoney = (cents: number, currency: string) => new Intl.NumberFormat('nl-NL', {
    style: 'currency',
    currency,
}).format(cents / 100);

export const formatDateTime = (iso: string) => new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
}).format(new Date(iso));

// «Балкон, ряд 2, место 9»; слова «ряд» и «место» приходят уже переведёнными.
export const seatLabel = (item: TicketOrderItem, rowWord: string, seatWord: string): string => (
    [item.sectionLabel, `${rowWord} ${item.rowLabel}`, `${seatWord} ${item.seatLabel}`].filter(Boolean).join(', ')
);
