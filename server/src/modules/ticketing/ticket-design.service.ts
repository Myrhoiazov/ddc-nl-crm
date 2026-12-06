import type { PrismaClient } from '@prisma/client';
import { ticketImagePath } from './ticket-image.service';
import type { TicketBundle } from './ticket.types';

// Образец билета события для предпросмотра в CRM: тот же макет, что получит покупатель, с
// ненастоящими покупателем, местом и кодом. QR образца не открывает вход: такого билета нет.

const PREVIEW_TOKEN = 'preview.not-a-ticket';

const previewSelect = {
    title: true,
    ticketImageFile: true,
    sessions: {
        orderBy: { startsAt: 'asc' },
        take: 1,
        select: { startsAt: true, seatMap: { select: { name: true, venue: { select: { name: true, address: true, city: true } } } } },
    },
} as const;

// null — события нет. У события без сеансов образец показывает сегодняшнюю дату и пустую площадку.
export const buildTicketPreview = async (prisma: PrismaClient, eventId: number, now: Date = new Date()): Promise<TicketBundle | null> => {
    const event = await prisma.ticketEvent.findUnique({ where: { id: eventId }, select: previewSelect });
    if (!event) return null;
    const session = event.sessions[0];
    return {
        orderNumber: 'T-EXAMPLE1',
        locale: 'ru',
        buyerName: 'Имя покупателя',
        buyerEmail: 'buyer@example.com',
        ticketImagePath: ticketImagePath(event.ticketImageFile),
        event: {
            title: event.title,
            startsAt: (session?.startsAt ?? now).toISOString(),
            doorsAt: null,
            venueName: session?.seatMap.venue.name ?? '',
            venueAddress: session?.seatMap.venue.address ?? null,
            venueCity: session?.seatMap.venue.city ?? null,
            seatMapName: session?.seatMap.name ?? '',
        },
        tickets: [{
            token: PREVIEW_TOKEN, status: 'VALID', issuedAt: now,
            seat: { sectionLabel: '', rowLabel: '1', seatLabel: '1', categoryName: 'VIP', priceCents: 0 },
        }],
    };
};
