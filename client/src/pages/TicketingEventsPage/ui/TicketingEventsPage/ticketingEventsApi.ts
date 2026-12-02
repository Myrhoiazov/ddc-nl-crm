import type { SeatCanvasSize, SeatCategory, SeatPosition, SeatState } from '@/entities/TicketSeatMap';
import { $apiPrivate } from '@/shared/api/api';

export type SessionStatus = 'DRAFT' | 'ON_SALE' | 'PAUSED' | 'CLOSED' | 'CANCELLED';
export type ManualSessionStatus = 'ON_SALE' | 'PAUSED' | 'CLOSED' | 'CANCELLED';

export interface SessionSummary {
    id: number;
    startsAt: string;
    status: SessionStatus;
    currency: string;
    seatMap: { id: number; name: string; version: number; venue: { name: string } };
    seatCounts: Partial<Record<SeatState, number>>;
}

export interface TicketEvent {
    id: number;
    slug: string;
    title: string;
    description: string | null;
    status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
    sessions: SessionSummary[];
}

export interface SessionDetail {
    id: number;
    startsAt: string;
    doorsAt: string | null;
    salesStartAt: string | null;
    salesEndAt: string | null;
    maxSeatsPerOrder: number;
    status: SessionStatus;
    currency: string;
    event: { id: number; title: string };
    prices: { categoryId: number; priceCents: number }[];
    seats: { seatId: number; status: SeatState; priceCents: number }[];
    seatMap: {
        id: number;
        name: string;
        version: number;
        canvas: SeatCanvasSize | null;
        categories: SeatCategory[];
        seats: SeatPosition[];
    };
}

export interface SeatMapOption {
    id: number;
    label: string;
}

export interface NewSession {
    seatMapId: number;
    startsAt: string;
    prices: { categoryId: number; priceCents: number }[];
}

interface VenueWithSeatMaps {
    name: string;
    seatMaps: { id: number; name: string; version: number; status: string }[];
}

const BASE = '/ticketing/admin';

export const fetchEvents = async () => {
    const { data } = await $apiPrivate.get<{ items: TicketEvent[] }>(`${BASE}/events`);
    return data.items;
};

// Сеанс можно создать только на опубликованной схеме, поэтому черновики в список не попадают.
export const fetchPublishedSeatMaps = async (): Promise<SeatMapOption[]> => {
    const { data } = await $apiPrivate.get<{ items: VenueWithSeatMaps[] }>(`${BASE}/venues`);
    return data.items.flatMap((venue) => venue.seatMaps
        .filter((seatMap) => seatMap.status === 'PUBLISHED')
        .map((seatMap) => ({ id: seatMap.id, label: `${venue.name} — ${seatMap.name} (v${seatMap.version})` })));
};

export const fetchSeatMapCategories = async (seatMapId: number) => {
    const { data } = await $apiPrivate.get<{ categories: SeatCategory[] }>(`${BASE}/seat-maps/${seatMapId}`);
    return data.categories;
};

export const postEvent = async (title: string) => {
    await $apiPrivate.post(`${BASE}/events`, { title });
};

export const postSession = async (eventId: number, session: NewSession) => {
    const { data } = await $apiPrivate.post<SessionDetail>(`${BASE}/events/${eventId}/sessions`, session);
    return data;
};

export const fetchSession = async (sessionId: number) => {
    const { data } = await $apiPrivate.get<SessionDetail>(`${BASE}/sessions/${sessionId}`);
    return data;
};

export const postPublishSession = async (sessionId: number) => {
    const { data } = await $apiPrivate.post<SessionDetail>(`${BASE}/sessions/${sessionId}/publish`);
    return data;
};

export const postSessionStatus = async (sessionId: number, status: ManualSessionStatus) => {
    const { data } = await $apiPrivate.post<SessionDetail>(`${BASE}/sessions/${sessionId}/status`, { status });
    return data;
};

export interface EventChanges {
    title: string;
    description: string;
}

export interface SessionChanges {
    startsAt: string;
    doorsAt: string | null;
    salesStartAt: string | null;
    salesEndAt: string | null;
    maxSeatsPerOrder: number;
}

export const patchEvent = async (eventId: number, changes: EventChanges) => {
    await $apiPrivate.patch(`${BASE}/events/${eventId}`, changes);
};

// Скрытое событие для покупателей не существует; заказы и билеты при этом сохраняются.
export const postEventVisibility = async (eventId: number, hidden: boolean) => {
    await $apiPrivate.post(`${BASE}/events/${eventId}/visibility`, { hidden });
};

export const deleteEvent = async (eventId: number) => {
    await $apiPrivate.delete(`${BASE}/events/${eventId}`);
};

export const patchSession = async (sessionId: number, changes: SessionChanges) => {
    const { data } = await $apiPrivate.patch<SessionDetail>(`${BASE}/sessions/${sessionId}`, changes);
    return data;
};

export const deleteSession = async (sessionId: number) => {
    await $apiPrivate.delete(`${BASE}/sessions/${sessionId}`);
};

// Причина отказа сервера (HAS_ORDERS, INVALID_SALES_WINDOW, ...) или null для сбоя без причины.
export const readRejectionReason = (error: unknown): string | null => {
    const reason = (error as { response?: { data?: { reason?: unknown } } })?.response?.data?.reason;
    return typeof reason === 'string' ? reason : null;
};

export type OrderStatus = 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'NEEDS_REVIEW';

export interface SessionOrderItem {
    id: number;
    status: 'ACTIVE' | 'CANCELLED' | 'REFUNDED';
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
    categoryName: string;
    priceCents: number;
    // Билет выпускается при оплате; shortCode — код для сверки на входе.
    ticket: { shortCode: string; status: 'VALID' | 'USED' | 'VOID' } | null;
}

export interface SessionOrder {
    id: number;
    number: string;
    status: OrderStatus;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string | null;
    totalCents: number;
    refundedCents: number;
    currency: string;
    createdAt: string;
    paidAt: string | null;
    items: SessionOrderItem[];
    refunds: OrderRefund[];
}

export interface OrderRefund {
    id: number;
    // FAILED — места и билеты сняты, но платёжный провайдер деньги не вернул: возврат нужно повторить.
    status: 'PENDING' | 'COMPLETED' | 'FAILED';
    amountCents: number;
    reason: string;
    createdAt: string;
    completedAt: string | null;
}

export interface RefundRequest {
    // Пусто — весь заказ.
    itemIds: number[];
    reason: string;
}

// Возврат всегда ручной: менеджер выбирает места и указывает причину.
export const postRefund = async (orderId: number, request: RefundRequest) => {
    await $apiPrivate.post(`${BASE}/orders/${orderId}/refunds`, request);
};

export const postRefundRetry = async (refundId: number) => {
    await $apiPrivate.post(`${BASE}/refunds/${refundId}/retry`);
};

export const fetchSessionOrders = async (sessionId: number) => {
    const { data } = await $apiPrivate.get<{ items: SessionOrder[] }>(`${BASE}/sessions/${sessionId}/orders`);
    return data.items;
};

// Письмо с билетами ставится в очередь и уходит на адрес из заказа.
export const postResendTickets = async (orderId: number) => {
    await $apiPrivate.post(`${BASE}/orders/${orderId}/resend`);
};
