import { useCallback, useEffect, useState } from 'react';
import {
    fetchCheckInSessions, fetchCheckInStats, postScan, postUndoCheckIn, type CheckInOutcome, type CheckInSession, type CheckInStats,
} from './ticketingCheckInApi';

const VIBRATE_OK_MS = 80;
const VIBRATE_REFUSED_MS = [200, 80, 200];

// Телефон в руке контролёра подтверждает итог вибрацией: короткой — проход, двойной — отказ.
const signal = (outcome: CheckInOutcome) => {
    navigator.vibrate?.(outcome.result === 'OK' ? VIBRATE_OK_MS : VIBRATE_REFUSED_MS);
};

const useSessions = () => {
    const [sessions, setSessions] = useState<CheckInSession[]>([]);
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        fetchCheckInSessions().then(setSessions).catch(() => setLoadError(true));
    }, []);

    return { sessions, loadError };
};

export const useCheckIn = () => {
    const { sessions, loadError } = useSessions();
    const [sessionId, setSessionId] = useState<number | null>(null);
    const [stats, setStats] = useState<CheckInStats | null>(null);
    const [outcome, setOutcome] = useState<CheckInOutcome | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);

    const refreshStats = useCallback(async (id: number) => {
        setStats(await fetchCheckInStats(id).catch(() => null));
    }, []);

    const selectSession = useCallback((id: number) => {
        setSessionId(id);
        setOutcome(null);
        setStats(null);
        void refreshStats(id);
    }, [refreshStats]);

    // Любое обращение к серверу: один запрос за раз, сбой связи показан отдельно от отказа по билету.
    const run = useCallback(async (action: () => Promise<CheckInOutcome | null>) => {
        if (sessionId === null) return;
        setIsBusy(true);
        setHasFailed(false);
        try {
            setOutcome(await action());
            await refreshStats(sessionId);
        } catch {
            setHasFailed(true);
        }
        setIsBusy(false);
    }, [sessionId, refreshStats]);

    const scan = useCallback((code: string) => run(async () => {
        const result = await postScan(sessionId ?? 0, code);
        signal(result);
        return result;
    }), [run, sessionId]);

    const undo = useCallback((ticketId: number) => run(async () => {
        await postUndoCheckIn(ticketId);
        return null;
    }), [run]);

    return { sessions, loadError, sessionId, stats, outcome, isBusy, hasFailed, selectSession, scan, undo };
};
