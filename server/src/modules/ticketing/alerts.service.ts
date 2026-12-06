import type { PrismaClient } from '@prisma/client';
import { crmLink, joinRows } from '../communication/telegram/notification-message.utils';
import { TELEGRAM_NOTIFICATION_KEYS } from '../communication/telegram/notification-settings.types';
import { canSendNotification, sendTelegramMessage } from '../communication/telegram/telegram.service';
import {
    ALERT_TITLE, ATTENTION_LINK_LABEL, ATTENTION_PATH, buildAlertRows, hasWorsened, NO_ALERTS, type AlertCounts,
} from './alerts.policy';
import { stuckRefundFilter } from './attention.service';

// Периодическая проверка состояния Ticketing: то, что без человека само не исправится.

// Билеты выпускаются в транзакции оплаты; заказ без них дольше двух минут — сбой, а не гонка.
const TICKETS_GRACE_MS = 2 * 60_000;

const countPaidWithoutTickets = (prisma: PrismaClient, now: Date) => prisma.ticketOrder.count({
    where: {
        status: { in: ['PAID', 'PARTIALLY_REFUNDED'] },
        paidAt: { lt: new Date(now.getTime() - TICKETS_GRACE_MS) },
        items: { some: { status: 'ACTIVE', ticket: null } },
    },
});

// Удержание закончилось или снято, а место так и осталось HELD: его никто не сможет купить.
const countOrphanHeldSeats = (prisma: PrismaClient) => prisma.ticketSessionSeat.count({
    where: { status: 'HELD', hold: { status: { in: ['RELEASED', 'EXPIRED'] } } },
});

export const collectAlertCounts = async (prisma: PrismaClient, now: Date): Promise<AlertCounts> => {
    const [needsReview, stuckRefunds, paidWithoutTickets, failedEmails, orphanHeldSeats] = await Promise.all([
        prisma.ticketOrder.count({ where: { status: 'NEEDS_REVIEW' } }),
        prisma.ticketRefund.count({ where: stuckRefundFilter(now) }),
        countPaidWithoutTickets(prisma, now),
        prisma.ticketDelivery.count({ where: { status: 'FAILED' } }),
        countOrphanHeldSeats(prisma),
    ]);
    return { needsReview, stuckRefunds, paidWithoutTickets, failedEmails, orphanHeldSeats };
};

export const buildAlertMessage = (counts: AlertCounts): string => joinRows([
    `<b>${ALERT_TITLE}</b>`,
    '',
    ...buildAlertRows(counts),
    crmLink(ATTENTION_PATH, ATTENTION_LINK_LABEL),
]);

// Переключатель типа уведомления проверяется здесь: выключенный тип не отправляется.
export const notifyTicketingAttention = async (counts: AlertCounts): Promise<boolean> => {
    if (!(await canSendNotification(TELEGRAM_NOTIFICATION_KEYS.TICKETING_ATTENTION))) return false;
    await sendTelegramMessage(buildAlertMessage(counts));
    return true;
};

export interface AlertDeps {
    prisma: PrismaClient;
    notify: (counts: AlertCounts) => Promise<boolean>;
    now?: () => Date;
}

export interface AlertRun {
    counts: AlertCounts;
    notified: boolean;
}

// previous — числа прошлой проверки (в памяти процесса). После перезапуска сервера о текущих
// проблемах сообщается один раз заново: это дешевле, чем молчать о них.
export const runTicketingAlerts = async (deps: AlertDeps, previous: AlertCounts = NO_ALERTS): Promise<AlertRun> => {
    const counts = await collectAlertCounts(deps.prisma, deps.now ? deps.now() : new Date());
    const notified = hasWorsened(previous, counts) ? await deps.notify(counts) : false;
    return { counts, notified };
};
