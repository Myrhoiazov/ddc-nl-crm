// Сигнал «счётчики в меню устарели». Страница, которая только что что-то решила, сообщает об этом,
// а боковое меню перечитывает число — без общего состояния между страницей и виджетом.

const REFRESH_EVENT = 'ddc:sidebar-badge-refresh';

export const refreshSidebarBadges = (): void => {
    window.dispatchEvent(new Event(REFRESH_EVENT));
};

// Возвращает функцию отписки — её удобно вернуть из useEffect.
export const onSidebarBadgeRefresh = (listener: () => void): (() => void) => {
    window.addEventListener(REFRESH_EVENT, listener);
    return () => window.removeEventListener(REFRESH_EVENT, listener);
};
