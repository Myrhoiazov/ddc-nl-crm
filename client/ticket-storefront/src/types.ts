// Контракт публичного API Ticketing (server/src/modules/ticketing/public.policy.ts).

export type Locale = 'nl' | 'en' | 'ru' | 'uk';

export interface PublicVenue {
    name: string;
    address: string | null;
    city: string | null;
}

export interface PublicEventSession {
    id: number;
    startsAt: string;
    doorsAt: string | null;
    venue: PublicVenue;
    salesOpen: boolean;
    currency: string;
    minPriceCents: number | null;
    availableSeats: number;
}

export interface PublicEvent {
    slug: string;
    title: string;
    description: string | null;
    posterUrl: string | null;
    sessions: PublicEventSession[];
}

export interface PublicCategory {
    id: number;
    name: string;
    colorSlot: number;
    priceCents: number | null;
}

export interface PublicSeat {
    id: number;
    categoryId: number;
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
    x: number;
    y: number;
    status: 'AVAILABLE' | 'TAKEN';
}

export interface PublicSession {
    id: number;
    eventTitle: string;
    eventDescription: string | null;
    startsAt: string;
    doorsAt: string | null;
    venue: PublicVenue;
    salesOpen: boolean;
    currency: string;
    maxSeatsPerOrder: number;
    holdTtlSeconds: number;
    canvas: { width: number; height: number; seatSize: number } | null;
    categories: PublicCategory[];
    seats: PublicSeat[];
}

export interface SeatHold {
    holdToken: string;
    expiresAt: string;
    seatIds: number[];
    // Насколько часы сервера впереди часов устройства.
    clockOffsetMs: number;
}

export interface StorefrontConfig {
    // null — captcha на оформлении не требуется (Turnstile не настроен).
    captchaSiteKey: string | null;
    termsVersion: string;
    // Сервисный сбор за заказ; окончательную сумму всё равно считает сервер.
    feeCents: number;
    termsUrl: string | null;
    locales: string[];
}

export interface OrderItem {
    seatId: number;
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
    categoryName: string;
    priceCents: number;
}

export interface PublicOrder {
    number: string;
    status: string;
    subtotalCents: number;
    feeCents: number;
    totalCents: number;
    currency: string;
    paymentDeadlineAt: string;
    checkoutUrl: string | null;
    items: OrderItem[];
}

export interface CheckoutRequest {
    holdToken: string;
    buyer: { name: string; email: string; locale: Locale };
    captchaToken: string | null;
}

export interface CheckoutResult {
    order: PublicOrder;
    orderToken: string;
}
