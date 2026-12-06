import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '@/widgets/Page/Page';
import { Text } from '@/shared/ui/Text/Text';
import { VStack } from '@/shared/ui/Stack';
import { ReviewOrderCard } from './ReviewOrderCard';
import { StuckRefundCard } from './StuckRefundCard';
import s from './TicketingAttentionPage.module.scss';
import type { AttentionList } from './ticketingAttentionApi';
import { useAttention } from './useAttention';

interface SectionProps {
    list: AttentionList;
    onChanged: () => void;
}

const ReviewOrders = memo(({ list, onChanged }: SectionProps) => {
    const { t } = useTranslation();
    if (list.orders.length === 0) return null;

    return (
        <section className={s.section} aria-label={t('Заказы на разборе')}>
            <Text title={t('Заказы на разборе')} size="m" bold />
            <ul className={s.list}>
                {list.orders.map((order) => <ReviewOrderCard key={order.id} order={order} onChanged={onChanged} />)}
            </ul>
        </section>
    );
});

const StuckRefunds = memo(({ list, onChanged }: SectionProps) => {
    const { t } = useTranslation();
    if (list.refunds.length === 0) return null;

    return (
        <section className={s.section} aria-label={t('Возвраты без подтверждения')}>
            <Text title={t('Возвраты без подтверждения')} size="m" bold />
            <ul className={s.list}>
                {list.refunds.map((refund) => <StuckRefundCard key={refund.id} refund={refund} onChanged={onChanged} />)}
            </ul>
        </section>
    );
});

const AttentionContent = () => {
    const { t } = useTranslation();
    const { list, hasFailed, reload } = useAttention();

    if (hasFailed && !list) return <span className={s.error} role="alert">{t('Не удалось загрузить список.')}</span>;
    if (!list) return <span className={s.muted}>{t('Загрузка…')}</span>;
    if (list.orders.length === 0 && list.refunds.length === 0) {
        return <p className={s.empty} role="status">{t('Всё в порядке: нет заказов и возвратов, которые ждут вашего решения.')}</p>;
    }

    return (
        <>
            <ReviewOrders list={list} onChanged={reload} />
            <StuckRefunds list={list} onChanged={reload} />
        </>
    );
};

const TicketingAttentionPage = memo(() => {
    const { t } = useTranslation();

    return (
        <Page>
            <VStack max gap="16" className={s.page}>
                <div>
                    <Text title={t('Требуют внимания')} size="l" bold />
                    <Text text={t('Заказы и возвраты, которые система не решает сама: деньги получены без билетов или не вернулись покупателю.')} size="s" className={s.subtitle} />
                </div>
                <AttentionContent />
            </VStack>
        </Page>
    );
});

export default TicketingAttentionPage;
