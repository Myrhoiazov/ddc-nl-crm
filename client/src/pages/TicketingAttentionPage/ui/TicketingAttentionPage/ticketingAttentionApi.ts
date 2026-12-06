import { $apiPrivate } from '@/shared/api/api';
import { RoutePath } from '@/shared/config/routeConfig/routeConfig';

// «Требуют внимания»: заказы на ручном разборе и возвраты, которые Mollie не подтвердила.

export interface AttentionSession {
    id: number;
    startsAt: string;
    event: { title: string };
}

export interface AttentionPayment {
    molliePaymentId: string | null;
    status: string;
    amountCents: number;
    method: string | null;
    paidAt: string | null;
    refundedCents: number;
    chargedBackCents: number;
    mollieMode: 'TEST' | 'LIVE';
}

export interface ReviewOrder {
    id: number;
    number: string;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string | null;
    totalCents: number;
    currency: string;
    reviewReason: string | null;
    createdAt: string;
    updatedAt: string;
    session: AttentionSession;
    // Последний платёж первым.
    payments: AttentionPayment[];
    // Сервер решает, можно ли вернуть деньги из CRM; правило здесь не дублируется.
    refundable: boolean;
    refundStarted: boolean;
}

export interface StuckRefund {
    id: number;
    status: 'PENDING' | 'FAILED';
    amountCents: number;
    currency: string;
    reason: string;
    lastError: string | null;
    createdAt: string;
    order: { id: number; number: string; status: string; buyerName: string; buyerEmail: string; session: AttentionSession };
}

export interface AttentionList {
    orders: ReviewOrder[];
    refunds: StuckRefund[];
}

const BASE = '/ticketing/admin';
const HTTP_BAD_GATEWAY = 502;

export const fetchAttention = async (): Promise<AttentionList> => {
    const { data } = await $apiPrivate.get<AttentionList>(`${BASE}/attention`);
    return data;
};

// Поздняя оплата возвращается только целиком, поэтому места не выбираются.
export const postFullRefund = async (orderId: number, reason: string) => {
    await $apiPrivate.post(`${BASE}/orders/${orderId}/refunds`, { itemIds: [], reason });
};

export const postRefundRetry = async (refundId: number) => {
    await $apiPrivate.post(`${BASE}/refunds/${refundId}/retry`);
};

// 502 — возврат создан, но платёжная система его не подтвердила: он появится в списке возвратов.
export const isProviderFailure = (error: unknown): boolean => (
    (error as { response?: { status?: number } })?.response?.status === HTTP_BAD_GATEWAY
);

export { formatMoney } from '@/entities/TicketOrder';

export const formatDateTime = (iso: string) => new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
}).format(new Date(iso));

export const sessionText = (session: AttentionSession): string => `${session.event.title} — ${formatDateTime(session.startsAt)}`;

// Заказ целиком — с местами, билетами и историей — открывается в поиске заказов по номеру.
export const orderLink = (orderNumber: string): string => `${RoutePath.ticketing_orders}?q=${encodeURIComponent(orderNumber)}`;
