import type { PublicSeat, PublicSession } from '../types';

export const testSeat = (id: number, overrides: Partial<PublicSeat> = {}): PublicSeat => ({
    id, categoryId: id <= 2 ? 1 : 2, sectionLabel: '', rowLabel: '1', seatLabel: String(id), x: 40 * id, y: 40, status: 'AVAILABLE', ...overrides,
});

export const testSession = (overrides: Partial<PublicSession> = {}): PublicSession => ({
    id: 7,
    eventTitle: 'Spring Gala',
    eventDescription: null,
    refundPolicyUrl: null,
    startsAt: '2027-03-20T18:00:00.000Z',
    doorsAt: null,
    venue: { name: 'Theater', address: null, city: 'Amsterdam' },
    salesOpen: true,
    currency: 'EUR',
    maxSeatsPerOrder: 2,
    holdTtlSeconds: 600,
    canvas: { width: 240, height: 120, seatSize: 28 },
    categories: [{ id: 1, name: 'VIP', colorSlot: 1, priceCents: 4500 }, { id: 2, name: 'Standard', colorSlot: 2, priceCents: 2500 }],
    seats: [testSeat(1), testSeat(2), testSeat(3), testSeat(4, { status: 'TAKEN' })],
    ...overrides,
});
