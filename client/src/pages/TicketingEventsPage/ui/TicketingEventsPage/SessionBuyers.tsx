import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { classNames } from '@/shared/lib/classNames/classNames';
import s from './TicketingEventsPage.module.scss';
import {
    fetchSessionOrders, postResendTickets, type OrderStatus, type SessionOrder, type SessionOrderItem,
} from './ticketingEventsApi';
import { formatDateTime, formatMoney } from './ticketingFormat';

// Покупатели сеанса: заказ, места и выпущенные билеты. Оплаченные заказы показаны сразу,
// остальные (ждут оплаты, истекли, отменены) — по кнопке.

export const seatLabel = (item: SessionOrderItem, rowWord: string, seatWord: string): string => (
    [item.sectionLabel, `${rowWord} ${item.rowLabel}`, `${seatWord} ${item.seatLabel}`].filter(Boolean).join(', ')
);

const STATUS_CLASS: Partial<Record<OrderStatus, string>> = {
    PAID: s.statusOnSale,
    CANCELLED: s.statusClosed,
    EXPIRED: s.statusClosed,
    NEEDS_REVIEW: s.statusClosed,
};

const OrderStatusBadge = memo(({ status }: { status: OrderStatus }) => {
    const { t } = useTranslation();
    const labels: Record<OrderStatus, string> = {
        PAID: t('Оплачен'),
        PENDING_PAYMENT: t('Ждёт оплаты'),
        CANCELLED: t('Отменён'),
        EXPIRED: t('Истёк'),
        REFUNDED: t('Возврат'),
        PARTIALLY_REFUNDED: t('Частичный возврат'),
        NEEDS_REVIEW: t('На проверке'),
    };

    return <span className={classNames(s.status, {}, [STATUS_CLASS[status]])}>{labels[status]}</span>;
});

const TicketMark = memo(({ ticket }: { ticket: SessionOrderItem['ticket'] }) => {
    const { t } = useTranslation();
    if (!ticket) return <span className={s.muted}>{t('билет не выпущен')}</span>;
    const notes = { VALID: null, USED: t('использован'), VOID: t('аннулирован') };

    return (
        <span className={s.ticketCode}>
            {ticket.shortCode}
            {notes[ticket.status] && ` · ${notes[ticket.status]}`}
        </span>
    );
});

const OrderSeats = memo(({ order }: { order: SessionOrder }) => {
    const { t } = useTranslation();

    return (
        <ul className={s.buyerSeats}>
            {order.items.map((item) => (
                <li key={`${item.rowLabel}-${item.seatLabel}-${item.sectionLabel}`} className={s.buyerSeat}>
                    <span>{seatLabel(item, t('ряд'), t('место'))}</span>
                    <span className={s.muted}>{`${item.categoryName} · ${formatMoney(item.priceCents, order.currency)}`}</span>
                    <TicketMark ticket={item.ticket} />
                </li>
            ))}
        </ul>
    );
});

type ResendState = 'idle' | 'sending' | 'queued' | 'failed';

const ResendButton = memo(({ orderId }: { orderId: number }) => {
    const { t } = useTranslation();
    const [state, setState] = useState<ResendState>('idle');
    const resend = useCallback(async () => {
        setState('sending');
        try {
            await postResendTickets(orderId);
            setState('queued');
        } catch {
            setState('failed');
        }
    }, [orderId]);

    if (state === 'queued') return <span className={s.muted} role="status">{t('Письмо с билетами поставлено в очередь')}</span>;

    return (
        <Button disabled={state === 'sending'} onClick={resend}>
            {state === 'failed' ? t('Не удалось — отправить ещё раз') : t('Отправить билеты ещё раз')}
        </Button>
    );
});

const BuyerCard = memo(({ order }: { order: SessionOrder }) => (
    <li className={s.buyer}>
        <div className={s.buyerHead}>
            <div>
                <strong className={s.buyerName}>{order.buyerName}</strong>
                <span className={s.muted}>{[order.buyerEmail, order.buyerPhone].filter(Boolean).join(' · ')}</span>
            </div>
            <div className={s.buyerOrder}>
                <span className={s.muted}>{`${order.number} · ${formatDateTime(order.paidAt ?? order.createdAt)}`}</span>
                <strong>{formatMoney(order.totalCents, order.currency)}</strong>
                <OrderStatusBadge status={order.status} />
            </div>
        </div>
        <OrderSeats order={order} />
        {order.status === 'PAID' && <ResendButton orderId={order.id} />}
    </li>
));

type LoadState = 'loading' | 'ready' | 'failed';

const useSessionOrders = (sessionId: number, refreshKey: string) => {
    const [orders, setOrders] = useState<SessionOrder[]>([]);
    const [state, setState] = useState<LoadState>('loading');

    useEffect(() => {
        let isCurrent = true;
        setState('loading');
        fetchSessionOrders(sessionId)
            .then((items) => {
                if (!isCurrent) return;
                setOrders(items);
                setState('ready');
            })
            .catch(() => { if (isCurrent) setState('failed'); });
        return () => { isCurrent = false; };
    }, [sessionId, refreshKey]);

    return { orders, state };
};

export const summarizePaid = (orders: SessionOrder[]) => {
    const paid = orders.filter((order) => order.status === 'PAID');
    return {
        paid,
        other: orders.filter((order) => order.status !== 'PAID'),
        tickets: paid.reduce((total, order) => total + order.items.length, 0),
        totalCents: paid.reduce((total, order) => total + order.totalCents, 0),
    };
};

interface BuyersListProps {
    orders: SessionOrder[];
    currency: string;
}

const BuyersList = memo(({ orders, currency }: BuyersListProps) => {
    const { t } = useTranslation();
    const [showOther, setShowOther] = useState(false);
    const summary = useMemo(() => summarizePaid(orders), [orders]);
    const visible = showOther ? orders : summary.paid;

    return (
        <>
            <span className={s.muted}>
                {t('Куплено билетов: {{tickets}} на {{total}} · покупателей: {{buyers}}', {
                    tickets: summary.tickets, total: formatMoney(summary.totalCents, currency), buyers: summary.paid.length,
                })}
            </span>
            {summary.paid.length === 0 && !showOther && <span className={s.muted}>{t('Оплаченных заказов пока нет.')}</span>}
            <ul className={s.buyerList}>{visible.map((order) => <BuyerCard key={order.id} order={order} />)}</ul>
            {summary.other.length > 0 && (
                <Button onClick={() => setShowOther((shown) => !shown)}>
                    {showOther ? t('Скрыть неоплаченные заказы') : t('Показать неоплаченные заказы: {{count}}', { count: summary.other.length })}
                </Button>
            )}
        </>
    );
});

interface SessionBuyersProps {
    sessionId: number;
    currency: string;
    // Меняется, когда на сеансе что-то произошло: список перечитывается.
    refreshKey: string;
}

export const SessionBuyers = memo(({ sessionId, currency, refreshKey }: SessionBuyersProps) => {
    const { t } = useTranslation();
    const { orders, state } = useSessionOrders(sessionId, refreshKey);

    return (
        <section className={s.buyers} aria-label={t('Покупатели')}>
            <h3 className={s.buyersTitle}>{t('Покупатели')}</h3>
            {state === 'loading' && <span className={s.muted}>{t('Загружаем заказы…')}</span>}
            {state === 'failed' && <span className={s.error} role="alert">{t('Не удалось загрузить заказы.')}</span>}
            {state === 'ready' && <BuyersList orders={orders} currency={currency} />}
        </section>
    );
});
