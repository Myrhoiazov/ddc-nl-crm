export type OrderStatus = 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'NEEDS_REVIEW';

export interface TicketOrderItem {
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

export interface TicketOrderRefund {
    id: number;
    // FAILED — места и билеты сняты, но платёжный провайдер деньги не вернул: возврат нужно повторить.
    status: 'PENDING' | 'COMPLETED' | 'FAILED';
    amountCents: number;
    reason: string;
    createdAt: string;
    completedAt: string | null;
}

export interface TicketOrder {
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
    items: TicketOrderItem[];
    refunds: TicketOrderRefund[];
}

export interface RefundRequest {
    // Пусто — весь заказ.
    itemIds: number[];
    reason: string;
}
