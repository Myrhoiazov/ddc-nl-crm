import { useCallback, useEffect, useState } from 'react';
import {
    deleteSeatMap,
    deleteVenue,
    fetchSeatMap,
    fetchVenues,
    patchSeatMapName,
    patchVenue,
    postCloneSeatMap,
    postPublishSeatMap,
    postSeatChange,
    postSeatMap,
    postVenue,
    readRejectionReason,
    type NewSeatMap,
    type NewVenue,
    type SeatChange,
    type SeatMapDetail,
    type Venue,
    type VenueChanges,
} from './ticketingVenuesApi';

// Результат действия: открытая схема, null — закрыть панель схемы, ничего — оставить как есть.
type ActionResult = SeatMapDetail | null | void;
type RunAction = (action: () => Promise<ActionResult>) => Promise<boolean>;

const GENERIC_ERROR = 'GENERIC';

// Правка и удаление. Удаление закрывает панель схемы: открытой схемы может уже не быть.
const useManageActions = (runAction: RunAction) => {
    const editVenue = useCallback((venueId: number, changes: VenueChanges) => runAction(() => patchVenue(venueId, changes)), [runAction]);
    const removeVenue = useCallback((venueId: number) => runAction(async () => {
        await deleteVenue(venueId);
        return null;
    }), [runAction]);
    const renameSeatMap = useCallback((seatMapId: number, name: string) => runAction(() => patchSeatMapName(seatMapId, name)), [runAction]);
    const removeSeatMap = useCallback((seatMapId: number) => runAction(async () => {
        await deleteSeatMap(seatMapId);
        return null;
    }), [runAction]);

    return { editVenue, removeVenue, renameSeatMap, removeSeatMap };
};

const useVenueActions = (runAction: RunAction) => {
    const addVenue = useCallback((venue: NewVenue) => runAction(() => postVenue(venue)), [runAction]);
    const addSeatMap = useCallback(
        (venueId: number, input: NewSeatMap) => runAction(() => postSeatMap(venueId, input)),
        [runAction],
    );
    const openSeatMap = useCallback((seatMapId: number) => runAction(() => fetchSeatMap(seatMapId)), [runAction]);
    const publish = useCallback((seatMapId: number) => runAction(() => postPublishSeatMap(seatMapId)), [runAction]);
    const changeSeats = useCallback(
        (seatMapId: number, seatIds: number[], change: SeatChange) => runAction(() => postSeatChange(seatMapId, seatIds, change)),
        [runAction],
    );
    const clone = useCallback((seatMapId: number) => runAction(() => postCloneSeatMap(seatMapId)), [runAction]);

    return { addVenue, addSeatMap, openSeatMap, publish, changeSeats, clone };
};

export const useTicketingVenues = () => {
    const [venues, setVenues] = useState<Venue[]>([]);
    const [seatMap, setSeatMap] = useState<SeatMapDetail | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    // Причина отказа последнего действия: код сервера или GENERIC для сбоя без причины.
    const [actionError, setActionError] = useState<string | null>(null);

    const reload = useCallback(async () => {
        setVenues(await fetchVenues());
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
            if (result !== undefined) setSeatMap(result);
            await reload();
            return true;
        } catch (error) {
            setActionError(readRejectionReason(error) ?? GENERIC_ERROR);
            return false;
        }
    }, [reload]);

    const actions = useVenueActions(runAction);
    const manage = useManageActions(runAction);

    return { venues, seatMap, isLoading, loadError, actionError, ...actions, ...manage };
};
