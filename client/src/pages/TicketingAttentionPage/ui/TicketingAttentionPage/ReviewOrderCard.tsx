import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/shared/ui/AppLink/AppLink';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { Input } from '@/shared/ui/Input';
import s from './TicketingAttentionPage.module.scss';
import {
    formatDateTime, formatMoney, isProviderFailure, orderLink, postFullRefund, sessionText, type AttentionPayment, type ReviewOrder,
} from './ticketingAttentionApi';

const MIN_REASON_LENGTH = 3;

// Причина разбора словами для менеджера: что произошло и что с билетами.
const useReasonText = () => {
    const { t } = useTranslation();
    return useCallback((reason: string | null): string => {
        const texts: Record<string, string> = {
            LATE_PAYMENT: t('Оплата пришла после того, как заказ истёк или был отменён, а места уже заняты. Билеты не выпущены.'),
            CHARGEBACK: t('Покупатель оспорил платёж через банк. Проверьте платёж в Mollie и решите, что делать с билетами.'),
            AMOUNT_MISMATCH: t('Сумма платежа в Mollie не совпала с суммой заказа. Заказ не подтверждён автоматически.'),
            CURRENCY_MISMATCH: t('Валюта платежа в Mollie не совпала с валютой заказа. Заказ не подтверждён автоматически.'),
            METADATA_MISMATCH: t('Платёж в Mollie не относится к этому заказу. Заказ не подтверждён автоматически.'),
            MODE_MISMATCH: t('Платёж сделан в другом режиме Mollie (тестовый или боевой). Заказ не подтверждён автоматически.'),
            TICKET_CONFIG_MISSING: t('Оплата получена, но билеты не выпущены: на сервере не задан секрет подписи билетов.'),
        };
        return texts[reason ?? ''] ?? t('Заказ требует ручной проверки.');
    }, [t]);
};

const PaymentFacts = memo(({ payment, currency }: { payment: AttentionPayment; currency: string }) => {
    const { t } = useTranslation();

    return (
        <dl className={s.facts}>
            <dt>{t('Статус в Mollie')}</dt>
            <dd>{payment.mollieMode === 'TEST' ? `${payment.status} · ${t('тестовый режим')}` : payment.status}</dd>
            <dt>{t('Платёж')}</dt>
            <dd>{payment.molliePaymentId ?? t('не создан')}</dd>
            <dt>{t('Сумма платежа')}</dt>
            <dd>{formatMoney(payment.amountCents, currency)}</dd>
            {payment.refundedCents > 0 && (
                <>
                    <dt>{t('Уже возвращено в Mollie')}</dt>
                    <dd>{formatMoney(payment.refundedCents, currency)}</dd>
                </>
            )}
            {payment.chargedBackCents > 0 && (
                <>
                    <dt>{t('Оспорено')}</dt>
                    <dd>{formatMoney(payment.chargedBackCents, currency)}</dd>
                </>
            )}
        </dl>
    );
});

interface LateRefundFormProps {
    order: ReviewOrder;
    onChanged: () => void;
}

// Возврат поздней оплаты: вся сумма заказа, с обязательной причиной и подтверждением.
const LateRefundForm = memo(({ order, onChanged }: LateRefundFormProps) => {
    const { t } = useTranslation();
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    const submit = useCallback(async () => {
        setIsSaving(true);
        setError('');
        try {
            await postFullRefund(order.id, reason.trim());
        } catch (failure) {
            setError(isProviderFailure(failure)
                ? t('Платёжная система не подтвердила возврат. Деньги не возвращены — повторите возврат в списке ниже.')
                : t('Не удалось оформить возврат. Обновите страницу и попробуйте ещё раз.'));
        }
        setIsSaving(false);
        onChanged();
    }, [order.id, reason, onChanged, t]);

    return (
        <div className={s.refundForm} role="group" aria-label={t('Возврат денег по заказу')}>
            <Input label={t('Причина возврата')} value={reason} onChange={setReason} fullWidth />
            {error && <span className={s.error} role="alert">{error}</span>}
            <ConfirmButton
                label={`${t('Вернуть')} ${formatMoney(order.totalCents, order.currency)}`}
                question={t('Вернуть покупателю всю сумму заказа?')}
                confirmLabel={t('Да, вернуть')}
                disabled={isSaving || reason.trim().length < MIN_REASON_LENGTH}
                onConfirm={submit}
            />
        </div>
    );
});

const NextStep = memo(({ order, onChanged }: LateRefundFormProps) => {
    const { t } = useTranslation();
    if (order.refundable) return <LateRefundForm order={order} onChanged={onChanged} />;
    if (order.refundStarted) return <p className={s.muted}>{t('Возврат уже начат — его состояние в списке возвратов ниже.')}</p>;
    return <p className={s.muted}>{t('Из CRM этот заказ не решается: разберите платёж в кабинете Mollie.')}</p>;
});

interface ReviewOrderCardProps {
    order: ReviewOrder;
    onChanged: () => void;
}

export const ReviewOrderCard = memo(({ order, onChanged }: ReviewOrderCardProps) => {
    const { t } = useTranslation();
    const reasonText = useReasonText();
    const payment = order.payments[0];

    return (
        <li className={s.card}>
            <div className={s.cardHead}>
                <strong>
                    <AppLink to={orderLink(order.number)}>{order.number}</AppLink>
                    {` · ${formatMoney(order.totalCents, order.currency)}`}
                </strong>
                <span className={s.muted}>{formatDateTime(order.updatedAt)}</span>
            </div>
            <span>{sessionText(order.session)}</span>
            <span className={s.muted}>{[order.buyerName, order.buyerEmail, order.buyerPhone].filter(Boolean).join(' · ')}</span>
            <p className={s.reason}>{reasonText(order.reviewReason)}</p>
            {payment
                ? <PaymentFacts payment={payment} currency={order.currency} />
                : <p className={s.muted}>{t('У заказа нет платежа.')}</p>}
            <NextStep order={order} onChanged={onChanged} />
        </li>
    );
});
