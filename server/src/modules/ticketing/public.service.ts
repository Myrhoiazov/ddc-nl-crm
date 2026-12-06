import type { PrismaClient } from '@prisma/client';
import {
    buildPublicEvent, buildPublicSession, isSessionPublic, type PublicEventSource, type PublicSessionSource,
} from './public.policy';

const publicSessionSelect = {
    id: true,
    status: true,
    startsAt: true,
    doorsAt: true,
    salesStartAt: true,
    salesEndAt: true,
    holdTtlSeconds: true,
    maxSeatsPerOrder: true,
    currency: true,
    event: { select: { title: true, description: true, refundPolicyUrl: true, status: true } },
    prices: { select: { categoryId: true, priceCents: true } },
    seats: { select: { seatId: true, status: true } },
    seatMap: {
        select: {
            name: true,
            canvas: true,
            venue: { select: { name: true, address: true, city: true } },
            categories: { select: { id: true, name: true, colorSlot: true }, orderBy: { sortOrder: 'asc' } },
            seats: {
                select: { id: true, categoryId: true, sectionLabel: true, rowLabel: true, seatLabel: true, x: true, y: true },
                orderBy: { id: 'asc' },
            },
        },
    },
} as const;

// Карта сеанса для витрины: схема, цены и занятость мест. Скрытый сеанс неотличим от несуществующего.
export const getPublicSession = async (prisma: PrismaClient, sessionId: number, now: Date) => {
    const session = await prisma.ticketSession.findUnique({ where: { id: sessionId }, select: publicSessionSelect });
    // Сеанс скрытого события наружу не отдаётся, даже если сам сеанс в продаже.
    if (!session || !isSessionPublic(session.status) || session.event.status !== 'PUBLISHED') return null;
    return buildPublicSession(session as PublicSessionSource, now);
};

const publicEventSelect = {
    slug: true,
    title: true,
    description: true,
    posterUrl: true,
    status: true,
    sessions: {
        select: {
            id: true,
            status: true,
            startsAt: true,
            doorsAt: true,
            salesStartAt: true,
            salesEndAt: true,
            currency: true,
            prices: { select: { priceCents: true } },
            seatMap: { select: { venue: { select: { name: true, address: true, city: true } } } },
        },
        orderBy: { startsAt: 'asc' },
    },
} as const;

const countAvailableSeats = async (prisma: PrismaClient, sessionIds: number[]) => {
    const groups = await prisma.ticketSessionSeat.groupBy({
        by: ['sessionId'],
        where: { sessionId: { in: sessionIds }, status: 'AVAILABLE' },
        _count: true,
    });
    return new Map(groups.map((group) => [group.sessionId, group._count]));
};

// Страница события: по slug из шорткода сайта витрина узнаёт сеансы, цены «от» и остаток мест.
export const getPublicEvent = async (prisma: PrismaClient, slug: string, now: Date) => {
    const event = await prisma.ticketEvent.findUnique({ where: { slug }, select: publicEventSelect });
    if (!event) return null;
    const available = await countAvailableSeats(prisma, event.sessions.map((session) => session.id));
    return buildPublicEvent(event as PublicEventSource, available, now);
};
