// Алерты Ticketing персоналу: что считается сигналом, когда о нём сообщать и какими словами.
// Чистые функции, без I/O.

export const ALERT_SIGNALS = ['needsReview', 'stuckRefunds', 'paidWithoutTickets', 'failedEmails', 'orphanHeldSeats'] as const;

export type AlertSignal = typeof ALERT_SIGNALS[number];
export type AlertCounts = Record<AlertSignal, number>;

export const NO_ALERTS: AlertCounts = { needsReview: 0, stuckRefunds: 0, paidWithoutTickets: 0, failedEmails: 0, orphanHeldSeats: 0 };

// Сообщение уходит, когда хотя бы один сигнал стал хуже, чем при прошлой проверке. Пока число не
// растёт, чат не получает одно и то же каждые пять минут; после разбора и новой проблемы — получает.
export const hasWorsened = (previous: AlertCounts, current: AlertCounts): boolean => (
    ALERT_SIGNALS.some((signal) => current[signal] > previous[signal])
);

const SIGNAL_TITLES: Record<AlertSignal, string> = {
    needsReview: 'Заказы на ручном разборе',
    stuckRefunds: 'Возвраты без подтверждения платёжной системы',
    paidWithoutTickets: 'Оплаченные заказы без билетов',
    failedEmails: 'Письма покупателям не доставлены',
    orphanHeldSeats: 'Места удерживаются без действующей брони',
};

// В сообщении только числа: оно уходит в общую группу, данные покупателей остаются в CRM.
export const buildAlertRows = (counts: AlertCounts): string[] => (
    ALERT_SIGNALS.filter((signal) => counts[signal] > 0).map((signal) => `${SIGNAL_TITLES[signal]}: ${counts[signal]}`)
);

export const ALERT_TITLE = 'Билеты: требуется внимание';
export const ATTENTION_PATH = '/ticketing/attention';
export const ATTENTION_LINK_LABEL = 'Открыть «Требуют внимания»';
