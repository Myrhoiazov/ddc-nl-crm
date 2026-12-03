import { useCallback, useEffect, useState } from 'react';
import { fetchAttention, type AttentionList } from './ticketingAttentionApi';

// Список проблемных заказов и возвратов; reload вызывается после каждого действия.
export const useAttention = () => {
    const [list, setList] = useState<AttentionList | null>(null);
    const [hasFailed, setHasFailed] = useState(false);

    const reload = useCallback(async () => {
        try {
            setList(await fetchAttention());
            setHasFailed(false);
        } catch {
            setHasFailed(true);
        }
    }, []);

    useEffect(() => {
        reload();
    }, [reload]);

    return { list, hasFailed, reload };
};
