import { useEffect, useState } from 'react';
import { $apiPrivate } from '@/shared/api/api';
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

// Счётчик пункта меню. Обновляется при переходе между страницами: после разбора заказа
// число уменьшается без перезагрузки CRM.
export const useSidebarBadge = (badge: SidebarBadge | undefined, pathname: string): number => {
    const [count, setCount] = useState(0);

    useEffect(() => {
        if (!badge) return undefined;
        let isCurrent = true;
        fetchBadgeCount(badge).then((value) => {
            if (isCurrent) setCount(value);
        });
        return () => {
            isCurrent = false;
        };
    }, [badge, pathname]);

    return count;
};
