import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney, hasTickets, OrderCard, type TicketOrder as SessionOrder } from '@/entities/TicketOrder';
import { Button } from '@/shared/ui/Button';
import s from './TicketingEventsPage.module.scss';
import { fetchSessionOrders } from './ticketingEventsApi';

// Покупатели сеанса: заказ, места и выпущенные билеты. Оплаченные заказы показаны сразу,
// остальные (ждут оплаты, истекли, отменены) — по кнопке.

type LoadState = 'loading' | 'ready' | 'failed';

const useSessionOrders = (sessionId: number, refreshKey: string) => {
    const [orders, setOrders] = useState<SessionOrder[]>([]);
    const [state, setState] = useState<LoadState>('loading');

    useEffect(() => {
        let isCurrent = true;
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
    const paid = orders.filter(hasTickets);
    return {
        paid,
        other: orders.filter((order) => !hasTickets(order)),
        // Возвращённые места и возвращённые деньги в итог не входят.
        tickets: paid.reduce((total, order) => total + order.items.filter((item) => item.status === 'ACTIVE').length, 0),
        totalCents: paid.reduce((total, order) => total + order.totalCents - order.refundedCents, 0),
    };
};

interface BuyersListProps {
    orders: SessionOrder[];
    currency: string;
    onChanged: () => void;
}

const BuyersList = memo(({ orders, currency, onChanged }: BuyersListProps) => {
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
            <ul className={s.buyerList}>{visible.map((order) => <OrderCard key={order.id} order={order} onChanged={onChanged} />)}</ul>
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
    // Возврат меняет места сеанса: панель сеанса перечитывается.
    onChanged: (sessionId: number) => void;
}

export const SessionBuyers = memo(({ sessionId, currency, refreshKey, onChanged }: SessionBuyersProps) => {
    const { t } = useTranslation();
    const [version, setVersion] = useState(0);
    const { orders, state } = useSessionOrders(sessionId, `${refreshKey}:${version}`);
    const handleChanged = useCallback(() => {
        setVersion((current) => current + 1);
        onChanged(sessionId);
    }, [onChanged, sessionId]);

    return (
        <section className={s.buyers} aria-label={t('Покупатели')}>
            <h3 className={s.buyersTitle}>{t('Покупатели')}</h3>
            {state === 'loading' && <span className={s.muted}>{t('Загружаем заказы…')}</span>}
            {state === 'failed' && <span className={s.error} role="alert">{t('Не удалось загрузить заказы.')}</span>}
            {state === 'ready' && <BuyersList orders={orders} currency={currency} onChanged={handleChanged} />}
        </section>
    );
});
