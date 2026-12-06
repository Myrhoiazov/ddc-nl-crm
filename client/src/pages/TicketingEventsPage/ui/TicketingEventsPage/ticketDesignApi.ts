import { $apiPrivate } from '@/shared/api/api';

// Дизайн билета события: квадратная картинка и предпросмотр готового билета.

const BASE = '/ticketing/admin';

export const TICKET_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const TICKET_IMAGE_ACCEPT = 'image/png,image/jpeg';

export const postTicketImage = async (eventId: number, file: File) => {
    const body = new FormData();
    body.append('file', file);
    await $apiPrivate.post(`${BASE}/events/${eventId}/ticket-image`, body);
};

export const deleteTicketImage = async (eventId: number) => {
    await $apiPrivate.delete(`${BASE}/events/${eventId}/ticket-image`);
};

// Образец билета — PDF с тем же макетом, что получит покупатель.
export const fetchTicketPreviewUrl = async (eventId: number): Promise<string> => {
    const response = await $apiPrivate.get(`${BASE}/events/${eventId}/ticket-preview.pdf`, { responseType: 'blob' });
    return URL.createObjectURL(response.data);
};
