import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { Input } from '@/shared/ui/Input';
import s from './TicketingEventsPage.module.scss';
import {
    postRefund, postRefundRetry, readRejectionReason, type OrderRefund as Refund, type SessionOrder, type SessionOrderItem,
} from './ticketingEventsApi';
import { formatMoney } from './ticketingFormat';

// Возврат по заказу: менеджер выбирает места и указывает причину. Автоматических возвратов нет.

const MIN_REASON_LENGTH = 3;
const HTTP_BAD_GATEWAY = 502;

// Вернуть можно место, которое ещё не возвращено и по билету которого не прошли на вход.
export const isRefundable = (item: SessionOrderItem): boolean => item.status === 'ACTIVE' && item.ticket?.status !== 'USED';

export const canRefundOrder = (order: SessionOrder): boolean => (
    (order.status === 'PAID' || order.status === 'PARTIALLY_REFUNDED') && order.items.some(isRefundable)
);

const seatText = (item: SessionOrderItem, rowWord: string, seatWord: string): string => (
    [item.sectionLabel, `${rowWord} ${item.rowLabel}`, `${seatWord} ${item.seatLabel}`].filter(Boolean).join(', ')
);

const isProviderFailure = (error: unknown): boolean => (
    (error as { response?: { status?: number } })?.response?.status === HTTP_BAD_GATEWAY
);

// Что пошло не так, словами для менеджера.
const useRefundErrorText = () => {
    const { t } = useTranslation();
    return useCallback((error: unknown): string => {
        if (isProviderFailure(error)) {
            return t('Платёжная система не подтвердила возврат. Билеты уже аннулированы, деньги не возвращены — повторите возврат ниже.');
        }
        const messages: Record<string, string> = {
            TICKET_USED: t('По одному из билетов уже прошли на вход: его вернуть нельзя.'),
            ITEM_NOT_REFUNDABLE: t('Одно из мест уже возвращено. Обновите список.'),
            ORDER_NOT_REFUNDABLE: t('Этот заказ нельзя вернуть: он не оплачен или уже возвращён.'),
            PAYMENT_NOT_FOUND: t('У заказа нет оплаченного платежа.'),
        };
        return messages[readRejectionReason(error) ?? ''] ?? t('Не удалось оформить возврат. Попробуйте ещё раз.');
    }, [t]);
};

interface SeatCheckboxProps {
    item: SessionOrderItem;
    currency: string;
    isChecked: boolean;
    onToggle: (itemId: number) => void;
}

const SeatCheckbox = memo(({ item, currency, isChecked, onToggle }: SeatCheckboxProps) => {
    const { t } = useTranslation();
    const refundable = isRefundable(item);

    return (
        <label className={s.refundSeat}>
            <input type="checkbox" checked={isChecked} disabled={!refundable} onChange={() => onToggle(item.id)} />
            <span>{`${seatText(item, t('ряд'), t('место'))} · ${formatMoney(item.priceCents, currency)}`}</span>
            {item.ticket?.status === 'USED' && <span className={s.muted}>{t('по билету уже прошли — вернуть нельзя')}</span>}
        </label>
    );
});

interface RefundFormProps {
    order: SessionOrder;
    onDone: () => void;
    onCancel: () => void;
}

export const RefundForm = memo(({ order, onDone, onCancel }: RefundFormProps) => {
    const { t } = useTranslation();
    const errorText = useRefundErrorText();
    const activeItems = order.items.filter((item) => item.status === 'ACTIVE');
    const [selected, setSelected] = useState<number[]>(() => activeItems.filter(isRefundable).map((item) => item.id));
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const toggle = useCallback((itemId: number) => {
        setSelected((current) => (current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]));
    }, []);

    const submit = useCallback(async () => {
        setIsSaving(true);
        setError('');
        try {
            await postRefund(order.id, { itemIds: selected, reason: reason.trim() });
            onDone();
        } catch (failure) {
            setError(errorText(failure));
            // Провайдер не ответил: возврат создан и ждёт повтора — список должен это показать.
            if (isProviderFailure(failure)) onDone();
        }
        setIsSaving(false);
    }, [order.id, selected, reason, onDone, errorText]);

    const isReady = selected.length > 0 && reason.trim().length >= MIN_REASON_LENGTH && !isSaving;

    return (
        <div className={s.refundForm} role="group" aria-label={t('Возврат по заказу')}>
            {activeItems.map((item) => (
                <SeatCheckbox key={item.id} item={item} currency={order.currency} isChecked={selected.includes(item.id)} onToggle={toggle} />
            ))}
            <Input label={t('Причина возврата')} value={reason} onChange={setReason} fullWidth />
            {error && <span className={s.error} role="alert">{error}</span>}
            <div className={s.actions}>
                <ConfirmButton
                    label={t('Вернуть деньги')}
                    question={t('Вернуть деньги покупателю? Билеты будут аннулированы.')}
                    confirmLabel={t('Да, вернуть')}
                    disabled={!isReady}
                    onConfirm={submit}
                />
                {/* «Закрыть», а не «Отмена»: рядом уже есть «Отмена» подтверждения возврата. */}
                <Button onClick={onCancel}>{t('Закрыть')}</Button>
            </div>
        </div>
    );
});

interface RefundListProps {
    order: SessionOrder;
    onChanged: () => void;
}

const RefundRow = memo(({ refund, currency, onChanged }: { refund: Refund; currency: string; onChanged: () => void }) => {
    const { t } = useTranslation();
    const [isRetrying, setIsRetrying] = useState(false);
    const retry = useCallback(async () => {
        setIsRetrying(true);
        await postRefundRetry(refund.id).catch(() => undefined);
        setIsRetrying(false);
        onChanged();
    }, [refund.id, onChanged]);
    const isDone = refund.status === 'COMPLETED';

    return (
        <li className={s.refundRow}>
            <span>{`${formatMoney(refund.amountCents, currency)} · ${refund.reason}`}</span>
            {isDone
                ? <span className={s.muted}>{t('возвращено')}</span>
                : <span className={s.error}>{t('деньги не возвращены')}</span>}
            {!isDone && <Button disabled={isRetrying} onClick={retry}>{t('Повторить возврат')}</Button>}
        </li>
    );
});

// Уже сделанные возвраты по заказу; незавершённый можно повторить.
export const RefundList = memo(({ order, onChanged }: RefundListProps) => {
    const { t } = useTranslation();
    if (order.refunds.length === 0) return null;

    return (
        <ul className={s.refundList} aria-label={t('Возвраты')}>
            {order.refunds.map((refund) => <RefundRow key={refund.id} refund={refund} currency={order.currency} onChanged={onChanged} />)}
        </ul>
    );
});
