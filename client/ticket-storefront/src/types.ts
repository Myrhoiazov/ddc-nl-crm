// Контракт публичного API Ticketing (server/src/modules/ticketing/public.policy.ts).

export type Locale = 'nl' | 'en' | 'ru' | 'uk';

export interface StorefrontConfig {
    captchaSiteKey: string | null;
    termsVersion: string;
    locales: string[];
}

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
