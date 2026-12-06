import { FormEvent, memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, OrderCard } from '@/entities/TicketOrder';
import { Page } from '@/widgets/Page/Page';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Text } from '@/shared/ui/Text/Text';
import { VStack } from '@/shared/ui/Stack';
import { OrderHistory } from './OrderHistory';
import s from './TicketingOrdersPage.module.scss';
import { MIN_QUERY_LENGTH, type FoundOrder } from './ticketingOrdersApi';
import { useOrderSearch, type SearchState } from './useOrderSearch';

interface SearchFormProps {
    query: string;
    onSearch: (query: string) => void;
}

const SearchForm = memo(({ query, onSearch }: SearchFormProps) => {
    const { t } = useTranslation();
    const [value, setValue] = useState(query);
    // Адрес мог смениться кнопкой «назад»: поле показывает тот запрос, по которому идёт поиск.
    useEffect(() => setValue(query), [query]);
    const handleSubmit = useCallback((event: FormEvent) => {
        event.preventDefault();
        onSearch(value.trim());
    }, [onSearch, value]);

    return (
        <form className={s.search} onSubmit={handleSubmit} role="search">
            <Input label={t('Номер заказа, email, имя покупателя или код билета')} value={value} onChange={setValue} fullWidth />
            <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={value.trim().length < MIN_QUERY_LENGTH}>
                {t('Найти')}
            </Button>
        </form>
    );
});

interface FoundOrderCardProps {
    order: FoundOrder;
    onChanged: () => void;
}

const FoundOrderCard = memo(({ order, onChanged }: FoundOrderCardProps) => {
    const [historyVersion, setHistoryVersion] = useState(0);
    const handleChanged = useCallback(() => {
        setHistoryVersion((current) => current + 1);
        onChanged();
    }, [onChanged]);

    return (
        <OrderCard order={order} onChanged={handleChanged} footer={<OrderHistory orderId={order.id} refreshKey={historyVersion} />}>
            <span className={s.session}>{`${order.session.event.title} — ${formatDateTime(order.session.startsAt)}`}</span>
        </OrderCard>
    );
});

interface ResultsProps {
    state: SearchState;
    orders: FoundOrder[];
    onChanged: () => void;
}

const Results = memo(({ state, orders, onChanged }: ResultsProps) => {
    const { t } = useTranslation();

    if (state === 'idle') return <span className={s.muted}>{t('Введите не меньше трёх символов.')}</span>;
    if (state === 'failed') return <span className={s.error} role="alert">{t('Не удалось выполнить поиск.')}</span>;
    if (state === 'loading' && orders.length === 0) return <span className={s.muted}>{t('Ищем заказы…')}</span>;
    if (orders.length === 0) return <span className={s.muted} role="status">{t('Заказы не найдены.')}</span>;

    return (
        <ul className={s.list} aria-label={t('Найденные заказы')}>
            {orders.map((order) => <FoundOrderCard key={order.id} order={order} onChanged={onChanged} />)}
        </ul>
    );
});

const TicketingOrdersPage = memo(() => {
    const { t } = useTranslation();
    const { query, orders, state, search, reload } = useOrderSearch();

    return (
        <Page>
            <VStack max gap="16" className={s.page}>
                <div>
                    <Text title={t('Заказы')} size="l" bold />
                    <Text text={t('Поиск заказа по всем событиям: покупатель, места, билеты, возвраты и история.')} size="s" className={s.subtitle} />
                </div>
                <SearchForm query={query} onSearch={search} />
                <Results state={state} orders={orders} onChanged={reload} />
            </VStack>
        </Page>
    );
});

export default TicketingOrdersPage;
