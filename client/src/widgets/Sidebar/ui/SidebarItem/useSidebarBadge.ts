import { useEffect, useState } from 'react';
import { $apiPrivate } from '@/shared/api/api';
import { onSidebarBadgeRefresh } from '@/shared/lib/sidebarBadge/sidebarBadge';
import type { SidebarBadge } from '../../model/types/sidebar';

const BADGE_URLS: Record<SidebarBadge, string> = {
    ticketingAttention: '/ticketing/admin/attention/count',
};

// Сбой запроса не должен ломать меню: счётчик просто не показывается.
const fetchBadgeCount = async (badge: SidebarBadge): Promise<number> => {
    try {
        const { data } = await $apiPrivate.get<{ count: number }>(BADGE_URLS[badge]);
        return data.count;
    } catch {
        return 0;
    }
};

// Счётчик пункта меню. Обновляется при переходе между страницами и по сигналу страницы,
// которая только что что-то решила: число меняется без перезагрузки CRM.
export const useSidebarBadge = (badge: SidebarBadge | undefined, pathname: string): number => {
    const [count, setCount] = useState(0);
    const [refreshes, setRefreshes] = useState(0);

    useEffect(() => onSidebarBadgeRefresh(() => setRefreshes((current) => current + 1)), []);

    useEffect(() => {
        if (!badge) return undefined;
        let isCurrent = true;
        fetchBadgeCount(badge).then((value) => {
            if (isCurrent) setCount(value);
        });
        return () => {
            isCurrent = false;
        };
    }, [badge, pathname, refreshes]);

    return count;
};
