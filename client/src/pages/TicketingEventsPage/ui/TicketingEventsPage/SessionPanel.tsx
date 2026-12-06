import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SeatMapCanvas, type SeatState } from '@/entities/TicketSeatMap';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { SessionBuyers } from './SessionBuyers';
import { SessionEditForm } from './SessionEditForm';
import { SessionSalesReport } from './SessionSalesReport';
import { SeatBlockForm, useSeatSelection } from './SessionSeatBlocking';
import s from './TicketingEventsPage.module.scss';
import { SessionStatusBadge } from './SessionStatusBadge';
import type { ManualSessionStatus, SessionChanges, SessionDetail } from './ticketingEventsApi';
import { formatDateTime, formatMoney } from './ticketingFormat';

interface SessionActionsProps {
    session: SessionDetail;
    onPublish: (sessionId: number) => void;
    onChangeStatus: (sessionId: number, status: ManualSessionStatus) => void;
}

const SessionActions = memo(({ session, onPublish, onChangeStatus }: SessionActionsProps) => {
    const { t } = useTranslation();
    const { id, status } = session;

    return (
        <div className={s.actions}>
            {status === 'DRAFT' && (
                <Button theme={ButtonTheme.BACKGROUND} onClick={() => onPublish(id)}>{t('Открыть продажу')}</Button>
            )}
            {status === 'ON_SALE' && <Button onClick={() => onChangeStatus(id, 'PAUSED')}>{t('Поставить на паузу')}</Button>}
            {status === 'PAUSED' && (
                <Button theme={ButtonTheme.BACKGROUND} onClick={() => onChangeStatus(id, 'ON_SALE')}>{t('Возобновить продажу')}</Button>
            )}
            {(status === 'ON_SALE' || status === 'PAUSED') && (
                <Button theme={ButtonTheme.OUTLINE_RED} onClick={() => onChangeStatus(id, 'CLOSED')}>{t('Закрыть продажу')}</Button>
            )}
            {(status === 'ON_SALE' || status === 'PAUSED' || status === 'CLOSED') && (
                <ConfirmButton
                    label={t('Отменить сеанс')}
                    question={t('Отменить сеанс? Продажа и вход закроются навсегда. Деньги покупателям возвращаются отдельно, по каждому заказу.')}
                    confirmLabel={t('Да, отменить сеанс')}
                    onConfirm={() => onChangeStatus(id, 'CANCELLED')}
                />
            )}
        </div>
    );
});

const SessionPrices = memo(({ session }: { session: SessionDetail }) => (
    <ul className={s.priceList}>
        {session.seatMap.categories.map((category) => {
            const price = session.prices.find((item) => item.categoryId === category.id);
            return (
                <li key={category.id} className={s.priceItem}>
                    {category.name}
                    {': '}
                    {price ? formatMoney(price.priceCents, session.currency) : '—'}
                </li>
            );
        })}
    </ul>
));

interface SessionPanelProps extends SessionActionsProps {
    session: SessionDetail;
    onEdit: (sessionId: number, changes: SessionChanges) => Promise<boolean>;
    onDelete: (sessionId: number) => void;
    // Перечитать сеанс: после возврата меняются его места.
    onRefresh: (sessionId: number) => void;
}

type SessionManageProps = Pick<SessionPanelProps, 'session' | 'onEdit' | 'onDelete'>;

// Правка времени, окна продаж и лимита, удаление сеанса.
const SessionManage = memo(({ session, onEdit, onDelete }: SessionManageProps) => {
    const { t } = useTranslation();
    const [isEditing, setIsEditing] = useState(false);
    const closeForm = useCallback(() => setIsEditing(false), []);
    const handleEdit = useCallback((changes: SessionChanges) => onEdit(session.id, changes), [onEdit, session.id]);

    return (
        <>
            {isEditing && <SessionEditForm key={session.id} session={session} onSubmit={handleEdit} onCancel={closeForm} />}
            <div className={s.actions}>
                {!isEditing && <Button onClick={() => setIsEditing(true)}>{t('Изменить сеанс')}</Button>}
                <ConfirmButton label={t('Удалить сеанс')} question={t('Удалить этот сеанс?')} onConfirm={() => onDelete(session.id)} />
            </div>
        </>
    );
});

export const SessionPanel = memo((props: SessionPanelProps) => {
    const { session, onPublish, onChangeStatus, onEdit, onDelete, onRefresh } = props;
    const { t } = useTranslation();
    const seatStates = useMemo(
        () => Object.fromEntries(session.seats.map((seat) => [seat.seatId, seat.status])) as Record<number, SeatState>,
        [session.seats],
    );
    const hasInventory = session.seats.length > 0;
    const blocking = useSeatSelection(session.id);
    // Список покупателей перечитывается, когда меняется число проданных мест.
    const soldSeatsKey = String(session.seats.filter((seat) => seat.status === 'SOLD').length);
    // Отчёт считает места во всех состояниях: он перечитывается и после блокировки.
    const seatStatesKey = session.seats.map((seat) => seat.status[0]).join('');

    return (
        <section className={s.card}>
            <div className={s.cardHeader}>
                <div>
                    <h2 className={s.cardTitle}>{session.event.title}</h2>
                    <span className={s.muted}>{formatDateTime(session.startsAt)}</span>
                </div>
                <SessionStatusBadge status={session.status} />
            </div>
            <SessionPrices session={session} />
            {!hasInventory && (
                <span className={s.muted}>{t('Места появятся в продаже после открытия продажи.')}</span>
            )}
            <SeatMapCanvas
                canvas={session.seatMap.canvas}
                categories={session.seatMap.categories}
                seats={session.seatMap.seats}
                seatStates={hasInventory ? seatStates : undefined}
                selectedSeatIds={blocking.isOn ? blocking.selected : undefined}
                onSeatToggle={blocking.isOn ? blocking.toggle : undefined}
            />
            {hasInventory && <SeatBlockForm session={session} selection={blocking} onChanged={onRefresh} />}
            <SessionActions session={session} onPublish={onPublish} onChangeStatus={onChangeStatus} />
            {hasInventory && <SessionBuyers sessionId={session.id} currency={session.currency} refreshKey={soldSeatsKey} onChanged={onRefresh} />}
            {hasInventory && <SessionSalesReport sessionId={session.id} refreshKey={seatStatesKey} />}
            <SessionManage session={session} onEdit={onEdit} onDelete={onDelete} />
        </section>
    );
});
