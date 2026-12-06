import { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, formatMoney } from '@/entities/TicketOrder';
import { Button } from '@/shared/ui/Button';
import s from './TicketingOrdersPage.module.scss';
import { fetchOrderDetails, type OrderDetails, type OrderHistoryEvent } from './ticketingOrdersApi';

// История заказа: суммы, платёж в Mollie и лента событий. Загружается по кнопке, а не для всего списка.

const useEventText = (currency: string) => {
    const { t } = useTranslation();
    return useCallback((event: OrderHistoryEvent): string => {
        const emails: Record<string, string> = {
            TICKETS: t('письмо с билетами'),
            RESEND: t('повторное письмо с билетами'),
            REFUND_NOTICE: t('письмо о возврате'),
            RECOVERY_LINK: t('письмо со ссылкой на заказ'),
        };
        const email = emails[event.emailType ?? ''] ?? t('письмо');
        const refund = `${formatMoney(event.amountCents ?? 0, currency)} · ${event.reason ?? ''}`;
        const texts: Record<OrderHistoryEvent['kind'], string> = {
            ORDER_CREATED: t('Заказ оформлен'),
            PAYMENT_STARTED: `${t('Создан платёж')} ${event.paymentId ?? ''}`.trim(),
            PAID: t('Заказ оплачен, билеты выпущены'),
            CANCELLED: t('Заказ отменён'),
            EMAIL_QUEUED: `${t('В очереди на отправку')}: ${email}`,
            EMAIL_SENT: `${t('Отправлено')}: ${email}`,
            EMAIL_FAILED: `${t('Не доставлено')}: ${email}${event.error ? ` — ${event.error}` : ''}`,
            REFUND_REQUESTED: `${t('Оформлен возврат')}: ${refund}`,
            REFUND_FAILED: `${t('Возврат не подтверждён, деньги не возвращены')}: ${refund}`,
            REFUND_COMPLETED: `${t('Деньги возвращены')}: ${refund}`,
            CHECKED_IN: `${t('Проход по билету')} ${event.ticketCode ?? ''}`.trim(),
            CHECK_IN_UNDONE: `${t('Проход отменён, билет')} ${event.ticketCode ?? ''}`.trim(),
        };
        return texts[event.kind];
    }, [t, currency]);
};

const Timeline = memo(({ details }: { details: OrderDetails }) => {
    const { t } = useTranslation();
    const eventText = useEventText(details.order.currency);

    return (
        <ol className={s.timeline} aria-label={t('История заказа')}>
            {details.history.map((event, index) => (
                // У событий нет своего id; лента между загрузками не переставляется.
                <li key={`${event.at}-${event.kind}-${index}`} className={s.timelineRow}>
                    <span className={s.muted}>{formatDateTime(event.at)}</span>
                    <span>{eventText(event)}</span>
                </li>
            ))}
        </ol>
    );
});

const MoneyFacts = memo(({ details }: { details: OrderDetails }) => {
    const { t } = useTranslation();
    const { order } = details;
    const payment = order.payments[order.payments.length - 1];

    return (
        <dl className={s.facts}>
            <dt>{t('Билеты')}</dt>
            <dd>{formatMoney(order.subtotalCents, order.currency)}</dd>
            <dt>{t('Сервисный сбор')}</dt>
            <dd>{formatMoney(order.feeCents, order.currency)}</dd>
            <dt>{t('Возвращено')}</dt>
            <dd>{formatMoney(order.refundedCents, order.currency)}</dd>
            <dt>{t('Платёж в Mollie')}</dt>
            <dd>{payment ? [payment.molliePaymentId, payment.status, payment.method].filter(Boolean).join(' · ') : t('не создан')}</dd>
        </dl>
    );
});

type LoadState = 'closed' | 'loading' | 'ready' | 'failed';

interface OrderHistoryProps {
    orderId: number;
    // Меняется после действия над заказом: открытая история перечитывается.
    refreshKey: number;
}

export const OrderHistory = memo(({ orderId, refreshKey }: OrderHistoryProps) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const [state, setState] = useState<LoadState>('closed');
    const [details, setDetails] = useState<OrderDetails | null>(null);

    useEffect(() => {
        if (!isOpen) return undefined;
        let isCurrent = true;
        setState('loading');
        fetchOrderDetails(orderId)
            .then((loaded) => {
                if (!isCurrent) return;
                setDetails(loaded);
                setState('ready');
            })
            .catch(() => { if (isCurrent) setState('failed'); });
        return () => { isCurrent = false; };
    }, [isOpen, orderId, refreshKey]);

    return (
        <div className={s.history}>
            <div>
                <Button onClick={() => setIsOpen((open) => !open)} aria-expanded={isOpen}>
                    {isOpen ? t('Скрыть историю') : t('История заказа')}
                </Button>
            </div>
            {isOpen && state === 'loading' && !details && <span className={s.muted}>{t('Загружаем историю…')}</span>}
            {isOpen && state === 'failed' && <span className={s.error} role="alert">{t('Не удалось загрузить историю заказа.')}</span>}
            {isOpen && details && state !== 'failed' && (
                <>
                    <MoneyFacts details={details} />
                    <Timeline details={details} />
                </>
            )}
        </div>
    );
});
