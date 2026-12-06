import type { TicketOrder } from '@/entities/TicketOrder';
import { $apiPrivate } from '@/shared/api/api';

// Поиск заказа по всем событиям и карточка заказа с лентой событий.

export interface FoundOrder extends TicketOrder {
    session: { id: number; startsAt: string; event: { title: string } };
}

export type OrderHistoryKind =
    | 'ORDER_CREATED' | 'PAYMENT_STARTED' | 'PAID' | 'CANCELLED'
    | 'EMAIL_QUEUED' | 'EMAIL_SENT' | 'EMAIL_FAILED'
    | 'REFUND_REQUESTED' | 'REFUND_FAILED' | 'REFUND_COMPLETED'
    | 'CHECKED_IN' | 'CHECK_IN_UNDONE';

export interface OrderHistoryEvent {
    at: string;
    kind: OrderHistoryKind;
    paymentId?: string | null;
    emailType?: 'TICKETS' | 'RESEND' | 'REFUND_NOTICE' | 'RECOVERY_LINK';
    amountCents?: number;
    reason?: string;
    ticketCode?: string;
    error?: string | null;
}

export interface OrderPayment {
    molliePaymentId: string | null;
    status: string;
    method: string | null;
    amountCents: number;
    mollieMode: 'TEST' | 'LIVE';
    createdAt: string;
}

export interface OrderDetails {
    order: FoundOrder & { subtotalCents: number; feeCents: number; locale: string; reviewReason: string | null; payments: OrderPayment[] };
    history: OrderHistoryEvent[];
}

const BASE = '/ticketing/admin';

export const MIN_QUERY_LENGTH = 3;

export const fetchOrders = async (query: string): Promise<FoundOrder[]> => {
    const { data } = await $apiPrivate.get<{ items: FoundOrder[] }>(`${BASE}/orders`, { params: { q: query } });
    return data.items;
};

export const fetchOrderDetails = async (orderId: number): Promise<OrderDetails> => {
    const { data } = await $apiPrivate.get<OrderDetails>(`${BASE}/orders/${orderId}`);
    return data;
};
