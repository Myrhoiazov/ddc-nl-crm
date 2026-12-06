import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/shared/ui/AppLink/AppLink';
import { Button } from '@/shared/ui/Button';
import s from './TicketingAttentionPage.module.scss';
import { formatDateTime, formatMoney, orderLink, postRefundRetry, sessionText, type StuckRefund } from './ticketingAttentionApi';

interface StuckRefundCardProps {
    refund: StuckRefund;
    onChanged: () => void;
}

// Возврат, который Mollie не подтвердила: билеты уже аннулированы, деньги покупателю не ушли.
export const StuckRefundCard = memo(({ refund, onChanged }: StuckRefundCardProps) => {
    const { t } = useTranslation();
    const [isRetrying, setIsRetrying] = useState(false);
    const [hasFailedAgain, setHasFailedAgain] = useState(false);

    const retry = useCallback(async () => {
        setIsRetrying(true);
        setHasFailedAgain(false);
        try {
            await postRefundRetry(refund.id);
        } catch {
            setHasFailedAgain(true);
        }
        setIsRetrying(false);
        onChanged();
    }, [refund.id, onChanged]);

    return (
        <li className={s.card}>
            <div className={s.cardHead}>
                <strong>
                    <AppLink to={orderLink(refund.order.number)}>{refund.order.number}</AppLink>
                    {` · ${formatMoney(refund.amountCents, refund.currency)}`}
                </strong>
                <span className={s.muted}>{formatDateTime(refund.createdAt)}</span>
            </div>
            <span>{sessionText(refund.order.session)}</span>
            <span className={s.muted}>{`${refund.order.buyerName} · ${refund.order.buyerEmail}`}</span>
            <p className={s.reason}>{t('Деньги не возвращены: платёжная система не подтвердила возврат.')}</p>
            <dl className={s.facts}>
                <dt>{t('Причина возврата')}</dt>
                <dd>{refund.reason}</dd>
                {refund.lastError && (
                    <>
                        <dt>{t('Ответ платёжной системы')}</dt>
                        <dd>{refund.lastError}</dd>
                    </>
                )}
            </dl>
            {hasFailedAgain && <span className={s.error} role="alert">{t('Возврат снова не подтверждён. Попробуйте позже.')}</span>}
            <div>
                <Button disabled={isRetrying} onClick={retry}>{t('Повторить возврат')}</Button>
            </div>
        </li>
    );
});
