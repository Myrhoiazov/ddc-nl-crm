import type { SeatCanvasSize, SeatCategory, SeatPosition, StageEdge } from '@/entities/TicketSeatMap';
import { $apiPrivate } from '@/shared/api/api';

export type SeatMapStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface SeatMapSummary {
    id: number;
    version: number;
    status: SeatMapStatus;
    name: string;
    publishedAt: string | null;
    _count: { seats: number };
}

export interface Venue {
    id: number;
    name: string;
    address: string | null;
    city: string | null;
    isActive: boolean;
    seatMaps: SeatMapSummary[];
}

export interface SeatMapDetail {
    id: number;
    venueId: number;
    version: number;
    status: SeatMapStatus;
    name: string;
    canvas: SeatCanvasSize | null;
    publishedAt: string | null;
    categories: SeatCategory[];
    seats: SeatPosition[];
}

export interface SeatBlock {
    categoryName: string;
    rows: number;
    seatsPerRow: number;
}

export interface NewVenue {
    name: string;
    address?: string;
    city?: string;
}

interface SeatMapHeader {
    name: string;
    stageEdge?: StageEdge;
}

export interface ManualSeatRow {
    label: string;
    categoryIndex: number;
    slots: (string | null)[];
}

export type NewSeatMap = SeatMapHeader & (
    { blocks: SeatBlock[] } | { categories: string[]; rows: ManualSeatRow[] }
);

// Правка выбранных мест черновика: хотя бы одно из двух изменений.
export interface SeatChange {
    categoryId?: number;
    isDefaultBlocked?: boolean;
}

const BASE = '/ticketing/admin';

export const fetchVenues = async () => {
    const { data } = await $apiPrivate.get<{ items: Venue[] }>(`${BASE}/venues`);
    return data.items;
};

export const postVenue = async (venue: NewVenue) => {
    await $apiPrivate.post(`${BASE}/venues`, venue);
};

export const postSeatMap = async (venueId: number, seatMap: NewSeatMap) => {
    const { data } = await $apiPrivate.post<SeatMapDetail>(`${BASE}/venues/${venueId}/seat-maps`, seatMap);
    return data;
};

export const fetchSeatMap = async (seatMapId: number) => {
    const { data } = await $apiPrivate.get<SeatMapDetail>(`${BASE}/seat-maps/${seatMapId}`);
    return data;
};

export const postPublishSeatMap = async (seatMapId: number) => {
    const { data } = await $apiPrivate.post<SeatMapDetail>(`${BASE}/seat-maps/${seatMapId}/publish`);
    return data;
};

export const postSeatChange = async (seatMapId: number, seatIds: number[], change: SeatChange) => {
    const { data } = await $apiPrivate.post<SeatMapDetail>(`${BASE}/seat-maps/${seatMapId}/seats`, { seatIds, ...change });
    return data;
};

export const postCloneSeatMap = async (seatMapId: number) => {
    const { data } = await $apiPrivate.post<SeatMapDetail>(`${BASE}/seat-maps/${seatMapId}/clone`);
    return data;
};

export interface VenueChanges {
    name: string;
    city: string;
    address: string;
}

export const patchVenue = async (venueId: number, changes: VenueChanges) => {
    await $apiPrivate.patch(`${BASE}/venues/${venueId}`, changes);
};

export const deleteVenue = async (venueId: number) => {
    await $apiPrivate.delete(`${BASE}/venues/${venueId}`);
};

export const patchSeatMapName = async (seatMapId: number, name: string) => {
    const { data } = await $apiPrivate.patch<SeatMapDetail>(`${BASE}/seat-maps/${seatMapId}`, { name });
    return data;
};

export const deleteSeatMap = async (seatMapId: number) => {
    await $apiPrivate.delete(`${BASE}/seat-maps/${seatMapId}`);
};

// Причина отказа сервера (IN_USE, NOT_FOUND) или null для сбоя без причины.
export const readRejectionReason = (error: unknown): string | null => {
    const reason = (error as { response?: { data?: { reason?: unknown } } })?.response?.data?.reason;
    return typeof reason === 'string' ? reason : null;
};
