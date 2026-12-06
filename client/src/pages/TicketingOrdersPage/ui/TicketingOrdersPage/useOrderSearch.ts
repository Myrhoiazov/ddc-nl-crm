import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchOrders, MIN_QUERY_LENGTH, type FoundOrder } from './ticketingOrdersApi';

export type SearchState = 'idle' | 'loading' | 'ready' | 'failed';

const QUERY_PARAM = 'q';

// Запрос живёт в адресе страницы: на найденный заказ можно дать ссылку, а «назад» возвращает к результату.
export const useOrderSearch = () => {
    const [params, setParams] = useSearchParams();
    const query = (params.get(QUERY_PARAM) ?? '').trim();
    const [orders, setOrders] = useState<FoundOrder[]>([]);
    const [state, setState] = useState<SearchState>('idle');
    // Растёт после действия над заказом: тот же запрос выполняется заново.
    const [version, setVersion] = useState(0);

    useEffect(() => {
        if (query.length < MIN_QUERY_LENGTH) {
            setState('idle');
            return undefined;
        }
        let isCurrent = true;
        setState('loading');
        fetchOrders(query)
            .then((items) => {
                if (!isCurrent) return;
                setOrders(items);
                setState('ready');
            })
            .catch(() => { if (isCurrent) setState('failed'); });
        return () => { isCurrent = false; };
    }, [query, version]);

    const search = useCallback((value: string) => setParams(value ? { [QUERY_PARAM]: value } : {}), [setParams]);
    const reload = useCallback(() => setVersion((current) => current + 1), []);

    return { query, orders, state, search, reload };
};
