import { TicketDeliveryStatus } from '@prisma/client';
import type { TicketDeliveryEmail, TicketDeliveryRetry } from './ticket-delivery.types';
import { formatEventDate, formatSeatLine, ticketMessagesFor } from './ticket.messages';
import type { TicketBundle } from './ticket.types';

// Чистые правила outbox: задержки повторов и содержимое письма. Никакого I/O и доступа к БД,
// поэтому поведение проверяется напрямую, без SMTP и MySQL.

// Первая попытка + три повтора. Лимит защищает от бесконечных попыток при постоянной ошибке.
export const MAX_TICKET_DELIVERY_ATTEMPTS = 4;
const MIN_RETRY_DELAY_MS = 60_000;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;

export const ticketDeliveryRetryDelayMs = (attempts: number): number => (
    Math.min(MIN_RETRY_DELAY_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_DELAY_MS)
);

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const ticketDeliveryRetry = (attempts: number, now: Date, error: unknown): TicketDeliveryRetry => {
    const status = attempts >= MAX_TICKET_DELIVERY_ATTEMPTS
        ? TicketDeliveryStatus.FAILED
        : TicketDeliveryStatus.PENDING;
    const nextAttemptAt = status === TicketDeliveryStatus.FAILED
        ? now
        : new Date(now.getTime() + ticketDeliveryRetryDelayMs(attempts));
    return { status, nextAttemptAt, lastError: errorMessage(error) };
};

const escapeHtml = (value: unknown): string => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

// Токен билета уходит только внутри вложения-PDF. В теле письма его нет: письмо может быть
// переслано, а короткий код и хеш в БД не являются секретом для получателя.
// Письмо пишется на языке заказа; дата сеанса — по часам площадки.
export const ticketDeliveryEmail = (bundle: TicketBundle): TicketDeliveryEmail => {
    const messages = ticketMessagesFor(bundle.locale);
    const subject = messages.ticketsSubject(bundle.event.title);
    const seats = bundle.tickets.map((ticket, index) => `${index + 1}. ${formatSeatLine(ticket.seat, messages)}`);
    const venue = [bundle.event.venueName, bundle.event.venueCity].filter(Boolean).join(', ');
    const when = formatEventDate(bundle.event.startsAt, messages);
    const text = [
        messages.hello,
        '',
        messages.ticketsAttached(bundle.event.title, bundle.orderNumber),
        `${venue} · ${when}`,
        '',
        ...seats,
        '',
        messages.showQr,
    ].join('\n');
    const html = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#1d1d33">
        <h2>${escapeHtml(subject)}</h2>
        <p>${escapeHtml(messages.ticketsAttachedHtml)}</p>
        <p>${escapeHtml(messages.order)}: ${escapeHtml(bundle.orderNumber)}<br>${escapeHtml(venue)} · ${escapeHtml(when)}</p>
        <ol>${bundle.tickets.map((ticket) => `<li>${escapeHtml(formatSeatLine(ticket.seat, messages))}</li>`).join('')}</ol>
        <p style="color:#6b7280;font-size:12px">${escapeHtml(messages.showQr)}</p>
    </div>
`;
    return { subject, text, html, attachmentName: `tickets-${bundle.orderNumber}.pdf` };
};

// Токен заказа уходит во фрагменте: браузер не отправляет фрагмент на сервер, поэтому он не
// попадает в журналы запросов. Путь и query остаются обычными адресами витрины.
export const recoveryUrl = (baseUrl: string, token: string): string => {
    const url = new URL(baseUrl);
    url.hash = `order=${token}`;
    return url.toString();
};

export interface RecoveryEmailInput {
    orderNumber: string;
    recoveryUrl: string;
    locale?: string;
}

export const ticketRecoveryEmail = (input: RecoveryEmailInput): TicketDeliveryEmail => {
    const messages = ticketMessagesFor(input.locale);
    const subject = messages.recoverySubject(input.orderNumber);
    const text = [
        messages.hello,
        '',
        messages.recoveryAsked(input.orderNumber),
        '',
        `${messages.recoveryOpen}: ${input.recoveryUrl}`,
        '',
        messages.recoveryIgnore,
    ].join('\n');
    const html = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#1d1d33">
        <h2>${escapeHtml(subject)}</h2>
        <p>${escapeHtml(messages.recoveryAsked(input.orderNumber))}</p>
        <p><a href="${escapeHtml(input.recoveryUrl)}">${escapeHtml(messages.recoveryOpen)}</a></p>
        <p style="color:#6b7280;font-size:12px">${escapeHtml(messages.recoveryIgnore)}</p>
    </div>
`;
    return { subject, text, html };
};
