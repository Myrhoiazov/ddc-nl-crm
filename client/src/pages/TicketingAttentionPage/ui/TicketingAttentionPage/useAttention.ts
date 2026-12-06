import { useCallback, useEffect, useState } from 'react';
import { refreshSidebarBadges } from '@/shared/lib/sidebarBadge/sidebarBadge';
import { fetchAttention, type AttentionList } from './ticketingAttentionApi';

// Список проблемных заказов и возвратов; reloadAfterAction вызывается после каждого действия.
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

    // После действия меняется и число в боковом меню.
    const reloadAfterAction = useCallback(async () => {
        await reload();
        refreshSidebarBadges();
    }, [reload]);

    return { list, hasFailed, reload: reloadAfterAction };
};
