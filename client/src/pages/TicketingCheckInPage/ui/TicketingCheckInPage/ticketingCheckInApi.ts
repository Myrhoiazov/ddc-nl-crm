import { $apiPrivate } from '@/shared/api/api';

export type CheckInResult = 'OK' | 'ALREADY_USED' | 'VOID' | 'WRONG_SESSION' | 'NOT_FOUND';

export interface CheckInTicket {
    id: number;
    shortCode: string;
    usedAt: string | null;
    seat: { sectionLabel: string; rowLabel: string; seatLabel: string; categoryName: string };
    orderNumber: string;
    buyerName: string;
}

export interface CheckInOutcome {
    result: CheckInResult;
    // Пуст, когда код не опознан или билет от другого сеанса.
    ticket: CheckInTicket | null;
}

export interface CheckInStats {
    total: number;
    used: number;
}

export interface CheckInSession {
    id: number;
    label: string;
}

interface EventWithSessions {
    title: string;
    sessions: { id: number; startsAt: string; status: string }[];
}

const BASE = '/ticketing/admin';
// У черновика билетов ещё нет, отменённый сеанс не проводится.
const WITHOUT_ENTRANCE = ['DRAFT', 'CANCELLED'];

const formatSessionTime = (iso: string) => new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso));

export const toCheckInSessions = (events: EventWithSessions[]): CheckInSession[] => events.flatMap((event) => event.sessions
    .filter((session) => !WITHOUT_ENTRANCE.includes(session.status))
    .map((session) => ({ id: session.id, label: `${event.title} — ${formatSessionTime(session.startsAt)}` })));

export const fetchCheckInSessions = async (): Promise<CheckInSession[]> => {
    const { data } = await $apiPrivate.get<{ items: EventWithSessions[] }>(`${BASE}/events`);
    return toCheckInSessions(data.items);
};

export const fetchCheckInStats = async (sessionId: number) => {
    const { data } = await $apiPrivate.get<CheckInStats>(`${BASE}/check-in/sessions/${sessionId}/stats`);
    return data;
};

// Отказ — тоже обычный ответ с кодом результата; исключение означает сбой связи.
export const postScan = async (sessionId: number, code: string) => {
    const { data } = await $apiPrivate.post<CheckInOutcome>(`${BASE}/check-in/scan`, { sessionId, code });
    return data;
};

export const postUndoCheckIn = async (ticketId: number) => {
    await $apiPrivate.post(`${BASE}/check-in/tickets/${ticketId}/undo`);
};
