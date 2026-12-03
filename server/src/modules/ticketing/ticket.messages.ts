// Тексты билетов и писем на языке покупателя (язык заказа). Чистые данные и функции без I/O.

export type TicketLocale = 'nl' | 'en' | 'ru' | 'uk';

export interface TicketMessages {
    intlTag: string;
    ticketsSubject: (eventTitle: string) => string;
    hello: string;
    ticketsAttached: (eventTitle: string, orderNumber: string) => string;
    ticketsAttachedHtml: string;
    order: string;
    row: string;
    seat: string;
    showQr: string;
    recoverySubject: (orderNumber: string) => string;
    recoveryAsked: (orderNumber: string) => string;
    recoveryOpen: string;
    recoveryIgnore: string;
    pdfTitle: string;
    pdfTicketOf: (number: number, total: number) => string;
    pdfShowCode: string;
    // Подпись короткого кода: его вводят вручную, если QR не читается.
    pdfCode: string;
    pdfOrderInfo: string;
}

const MESSAGES: Record<TicketLocale, TicketMessages> = {
    nl: {
        intlTag: 'nl-NL',
        ticketsSubject: (title) => `Je tickets voor ${title}`,
        hello: 'Hallo,',
        ticketsAttached: (title, order) => `Je tickets voor ${title} (bestelling ${order}) zitten in de bijlage.`,
        ticketsAttachedHtml: 'Je tickets zitten in de bijlage.',
        order: 'Bestelling',
        row: 'Rij',
        seat: 'Stoel',
        showQr: 'Laat de QR-code uit de pdf zien bij de ingang.',
        recoverySubject: (order) => `Je ticketbestelling ${order}`,
        recoveryAsked: (order) => `Je hebt een link naar je ticketbestelling ${order} aangevraagd.`,
        recoveryOpen: 'Open je bestelling',
        recoveryIgnore: 'Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren.',
        pdfTitle: 'Toegangsbewijzen',
        pdfTicketOf: (number, total) => `Ticket ${number} van ${total}`,
        pdfShowCode: 'Laat deze code zien bij de ingang',
        pdfCode: 'Code',
        pdfOrderInfo: 'Bestelgegevens',
    },
    en: {
        intlTag: 'en-GB',
        ticketsSubject: (title) => `Your tickets for ${title}`,
        hello: 'Hello,',
        ticketsAttached: (title, order) => `Your tickets for ${title} (order ${order}) are attached.`,
        ticketsAttachedHtml: 'Your tickets are attached.',
        order: 'Order',
        row: 'Row',
        seat: 'Seat',
        showQr: 'Show the QR code from the PDF at the entrance.',
        recoverySubject: (order) => `Your ticket order ${order}`,
        recoveryAsked: (order) => `You asked for a link to your ticket order ${order}.`,
        recoveryOpen: 'Open your order',
        recoveryIgnore: 'If you did not ask for this, you can ignore this email.',
        pdfTitle: 'Admission tickets',
        pdfTicketOf: (number, total) => `Ticket ${number} of ${total}`,
        pdfShowCode: 'Show this code at the entrance',
        pdfCode: 'Code',
        pdfOrderInfo: 'Order details',
    },
    ru: {
        intlTag: 'ru-RU',
        ticketsSubject: (title) => `Ваши билеты: ${title}`,
        hello: 'Здравствуйте!',
        ticketsAttached: (title, order) => `Ваши билеты на «${title}» (заказ ${order}) — во вложении.`,
        ticketsAttachedHtml: 'Ваши билеты — во вложении.',
        order: 'Заказ',
        row: 'Ряд',
        seat: 'Место',
        showQr: 'Покажите QR-код из PDF на входе.',
        recoverySubject: (order) => `Ваш заказ билетов ${order}`,
        recoveryAsked: (order) => `Вы запросили ссылку на заказ билетов ${order}.`,
        recoveryOpen: 'Открыть заказ',
        recoveryIgnore: 'Если вы этого не запрашивали, просто не отвечайте на письмо.',
        pdfTitle: 'Входные билеты',
        pdfTicketOf: (number, total) => `Билет ${number} из ${total}`,
        pdfShowCode: 'Покажите этот код на входе',
        pdfCode: 'Код',
        pdfOrderInfo: 'Информация о заказе',
    },
    uk: {
        intlTag: 'uk-UA',
        ticketsSubject: (title) => `Ваші квитки: ${title}`,
        hello: 'Вітаємо!',
        ticketsAttached: (title, order) => `Ваші квитки на «${title}» (замовлення ${order}) — у вкладенні.`,
        ticketsAttachedHtml: 'Ваші квитки — у вкладенні.',
        order: 'Замовлення',
        row: 'Ряд',
        seat: 'Місце',
        showQr: 'Покажіть QR-код із PDF на вході.',
        recoverySubject: (order) => `Ваше замовлення квитків ${order}`,
        recoveryAsked: (order) => `Ви запросили посилання на замовлення квитків ${order}.`,
        recoveryOpen: 'Відкрити замовлення',
        recoveryIgnore: 'Якщо ви цього не запитували, просто не відповідайте на лист.',
        pdfTitle: 'Вхідні квитки',
        pdfTicketOf: (number, total) => `Квиток ${number} з ${total}`,
        pdfShowCode: 'Покажіть цей код на вході',
        pdfCode: 'Код',
        pdfOrderInfo: 'Інформація про замовлення',
    },
};

const isTicketLocale = (value: string): value is TicketLocale => Object.prototype.hasOwnProperty.call(MESSAGES, value);

// Неизвестный или пустой язык заказа даёт английский: его поймёт большинство покупателей.
export const ticketMessagesFor = (locale?: string | null): TicketMessages => (
    MESSAGES[locale && isTicketLocale(locale) ? locale : 'en']
);

// Время сеанса — по часам площадки, а не сервера.
const VENUE_TIME_ZONE = 'Europe/Amsterdam';

export const formatEventDate = (value: string, messages: TicketMessages): string => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return new Intl.DateTimeFormat(messages.intlTag, {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        timeZone: VENUE_TIME_ZONE,
    }).format(parsed);
};

interface SeatLabels {
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
    categoryName: string;
}

export const formatSeatLine = (seat: SeatLabels, messages: TicketMessages): string => (
    [seat.sectionLabel, `${messages.row} ${seat.rowLabel}`, `${messages.seat} ${seat.seatLabel}`, seat.categoryName].filter(Boolean).join(' · ')
);
