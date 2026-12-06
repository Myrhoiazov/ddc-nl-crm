import { $apiPrivate } from '@/shared/api/api';
import type { RefundRequest } from '../model/types/ticketOrder';

const BASE = '/ticketing/admin';

// Причина отказа сервера (HAS_ORDERS, TICKET_USED, ...) или null для сбоя без причины.
export const readRejectionReason = (error: unknown): string | null => {
    const reason = (error as { response?: { data?: { reason?: unknown } } })?.response?.data?.reason;
    return typeof reason === 'string' ? reason : null;
};

// Возврат всегда ручной: менеджер выбирает места и указывает причину.
export const postRefund = async (orderId: number, request: RefundRequest) => {
    await $apiPrivate.post(`${BASE}/orders/${orderId}/refunds`, request);
};

export const postRefundRetry = async (refundId: number) => {
    await $apiPrivate.post(`${BASE}/refunds/${refundId}/retry`);
};

// Письмо с билетами ставится в очередь и уходит на адрес из заказа.
export const postResendTickets = async (orderId: number) => {
    await $apiPrivate.post(`${BASE}/orders/${orderId}/resend`);
};
