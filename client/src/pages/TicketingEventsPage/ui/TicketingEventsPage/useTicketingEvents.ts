import { useCallback, useEffect, useState } from 'react';
import {
    deleteEvent,
    deleteSession,
    fetchEvents,
    fetchPublishedSeatMaps,
    fetchSession,
    patchEvent,
    patchSession,
    postEvent,
    postEventVisibility,
    postPublishSession,
    postSession,
    postSessionStatus,
    readRejectionReason,
    type EventChanges,
    type ManualSessionStatus,
    type NewSession,
    type SeatMapOption,
    type SessionChanges,
    type SessionDetail,
    type TicketEvent,
} from './ticketingEventsApi';

const loadPageData = () => Promise.all([fetchEvents(), fetchPublishedSeatMaps()]);

// Результат действия: открытый сеанс, null — закрыть панель сеанса, ничего — оставить как есть.
type ActionResult = SessionDetail | null | void;
type RunAction = (action: () => Promise<ActionResult>) => Promise<boolean>;

const GENERIC_ERROR = 'GENERIC';

// Правка, скрытие и удаление. Удаление закрывает панель сеанса: открытого сеанса может уже не быть.
const useManageActions = (runAction: RunAction) => {
    const setEventHidden = useCallback(
        (eventId: number, hidden: boolean) => runAction(() => postEventVisibility(eventId, hidden)),
        [runAction],
    );
    const removeEvent = useCallback((eventId: number) => runAction(async () => {
        await deleteEvent(eventId);
        return null;
    }), [runAction]);
    const editSession = useCallback(
        (sessionId: number, changes: SessionChanges) => runAction(() => patchSession(sessionId, changes)),
        [runAction],
    );
    const removeSession = useCallback((sessionId: number) => runAction(async () => {
        await deleteSession(sessionId);
        return null;
    }), [runAction]);

    return { setEventHidden, removeEvent, editSession, removeSession };
};

const useEventActions = (runAction: RunAction) => {
    const addEvent = useCallback((title: string) => runAction(() => postEvent(title)), [runAction]);
    const addSession = useCallback(
        (eventId: number, input: NewSession) => runAction(() => postSession(eventId, input)),
        [runAction],
    );
    const openSession = useCallback((sessionId: number) => runAction(() => fetchSession(sessionId)), [runAction]);
    const publish = useCallback((sessionId: number) => runAction(() => postPublishSession(sessionId)), [runAction]);
    const changeStatus = useCallback(
        (sessionId: number, status: ManualSessionStatus) => runAction(() => postSessionStatus(sessionId, status)),
        [runAction],
    );

    return { addEvent, addSession, openSession, publish, changeStatus };
};

export const useTicketingEvents = () => {
    const [events, setEvents] = useState<TicketEvent[]>([]);
    const [seatMaps, setSeatMaps] = useState<SeatMapOption[]>([]);
    const [session, setSession] = useState<SessionDetail | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    // Причина отказа последнего действия: код сервера или GENERIC для сбоя без причины.
    const [actionError, setActionError] = useState<string | null>(null);

    const reload = useCallback(async () => {
        const [loadedEvents, loadedSeatMaps] = await loadPageData();
        setEvents(loadedEvents);
        setSeatMaps(loadedSeatMaps);
    }, []);

    useEffect(() => {
        reload()
            .catch(() => setLoadError(true))
            .finally(() => setIsLoading(false));
    }, [reload]);

    // Любое действие: сбросить прошлую ошибку, выполнить, обновить список; сбой — один флаг.
    const runAction = useCallback(async (action: () => Promise<ActionResult>) => {
        setActionError(null);
        try {
            const result = await action();
            if (result !== undefined) setSession(result);
            await reload();
            return true;
        } catch (error) {
            setActionError(readRejectionReason(error) ?? GENERIC_ERROR);
            return false;
        }
    }, [reload]);

    const actions = useEventActions(runAction);
    const manage = useManageActions(runAction);
    // Открытая панель сеанса несёт своё название события: после правки события она перечитывается.
    const openSessionId = session?.id ?? null;
    const editEvent = useCallback((eventId: number, changes: EventChanges) => runAction(async () => {
        await patchEvent(eventId, changes);
        return openSessionId === null ? undefined : fetchSession(openSessionId);
    }), [runAction, openSessionId]);

    // Перечитать список без действия: карточка события сама загрузила или убрала картинку билета.
    const refresh = useCallback(() => { runAction(async () => undefined); }, [runAction]);

    return { events, seatMaps, session, isLoading, loadError, actionError, ...actions, ...manage, editEvent, refresh };
};
