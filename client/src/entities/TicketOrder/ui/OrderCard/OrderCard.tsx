import { memo, ReactNode, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { classNames } from '@/shared/lib/classNames/classNames';
import { postResendTickets } from '../../api/ticketOrderApi';
import { formatDateTime, formatMoney, seatLabel } from '../../lib/orderFormat';
import type { OrderStatus, TicketOrder, TicketOrderItem } from '../../model/types/ticketOrder';
import s from './OrderCard.module.scss';
import { canRefundOrder, RefundForm, RefundList } from './OrderRefund';

// Заказ для персонала: покупатель, места, билеты, возвраты и действия. Одна и та же карточка
// в списке покупателей сеанса и в поиске заказов.

const STATUS_CLASS: Partial<Record<OrderStatus, string>> = {
    PAID: s.statusOk,
    PARTIALLY_REFUNDED: s.statusOk,
    REFUNDED: s.statusClosed,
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

const TicketMark = memo(({ ticket }: { ticket: TicketOrderItem['ticket'] }) => {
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

const OrderSeats = memo(({ order }: { order: TicketOrder }) => {
    const { t } = useTranslation();

    return (
        <ul className={s.seats}>
            {order.items.map((item) => (
                <li key={`${item.rowLabel}-${item.seatLabel}-${item.sectionLabel}`} className={s.seat}>
                    <span>{seatLabel(item, t('ряд'), t('место'))}</span>
                    <span className={s.muted}>{`${item.categoryName} · ${formatMoney(item.priceCents, order.currency)}`}</span>
                    {item.status === 'REFUNDED'
                        ? <span className={classNames(s.status, {}, [s.statusClosed])}>{t('возвращён')}</span>
                        : <TicketMark ticket={item.ticket} />}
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

// Покупатель — тот, у кого остались оплаченные места: заказ оплачен целиком или возвращён частично.
export const hasTickets = (order: TicketOrder): boolean => order.status === 'PAID' || order.status === 'PARTIALLY_REFUNDED';

interface OrderActionsProps {
    order: TicketOrder;
    // После возврата данные заказа перечитываются.
    onChanged: () => void;
}

const OrderActions = memo(({ order, onChanged }: OrderActionsProps) => {
    const { t } = useTranslation();
    const [isRefunding, setIsRefunding] = useState(false);
    const finish = useCallback(() => {
        setIsRefunding(false);
        onChanged();
    }, [onChanged]);

    if (isRefunding) return <RefundForm order={order} onDone={finish} onCancel={() => setIsRefunding(false)} />;

    return (
        <div className={s.actions}>
            {hasTickets(order) && <ResendButton orderId={order.id} />}
            {canRefundOrder(order) && <Button onClick={() => setIsRefunding(true)}>{t('Оформить возврат')}</Button>}
        </div>
    );
});

interface OrderCardProps extends OrderActionsProps {
    // Дополнение страницы под шапкой заказа: например, событие и сеанс в поиске по всем заказам.
    children?: ReactNode;
    // Дополнение под действиями: например, история заказа.
    footer?: ReactNode;
}

export const OrderCard = memo(({ order, onChanged, children, footer }: OrderCardProps) => (
    <li className={s.order}>
        <div className={s.head}>
            <div>
                <strong className={s.buyerName}>{order.buyerName}</strong>
                <span className={s.muted}>{[order.buyerEmail, order.buyerPhone].filter(Boolean).join(' · ')}</span>
            </div>
            <div className={s.orderFacts}>
                <span className={s.muted}>{`${order.number} · ${formatDateTime(order.paidAt ?? order.createdAt)}`}</span>
                <strong>{formatMoney(order.totalCents, order.currency)}</strong>
                <OrderStatusBadge status={order.status} />
            </div>
        </div>
        {children}
        <OrderSeats order={order} />
        <RefundList order={order} onChanged={onChanged} />
        <OrderActions order={order} onChanged={onChanged} />
        {footer}
    </li>
));
