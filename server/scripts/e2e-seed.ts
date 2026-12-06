import { PrismaClient, UserRole } from '@prisma/client';
import { hashPassword } from '../src/modules/auth/auth.password.service';
import { createEvent, createSession, publishSession } from '../src/modules/ticketing/event.service';
import { updateSeats } from '../src/modules/ticketing/seat-map-edit.service';
import { createSeatMap, createVenue, getSeatMap, publishSeatMap } from '../src/modules/ticketing/venue.service';

const prisma = new PrismaClient();

const DAY_MS = 86_400_000;
const TICKET_PRICE_CENTS = 2500;

const seedTicketHall = async () => {
    const venue = await createVenue(prisma, { name: 'E2E Hall' });
    const created = await createSeatMap(prisma, venue.id, {
        name: 'Main hall',
        categories: ['Standard'],
        rows: [
            { label: '1', categoryIndex: 0, slots: ['1', '2', '3', '4', '5'] },
            { label: '0', categoryIndex: 0, slots: ['2', '4', null, '3', '1'] },
        ],
        stageEdge: 'BOTTOM',
    });
    if (created.kind !== 'created') throw new Error('E2E seat map was not created');
    const seatMap = await getSeatMap(prisma, created.seatMapId);
    if (!seatMap) throw new Error('E2E seat map was not found');
    const blockedSeat = seatMap.seats.find((seat) => seat.rowLabel === '0' && seat.seatLabel === '4');
    if (!blockedSeat) throw new Error('E2E seat to block was not found');
    const blocked = await updateSeats(prisma, seatMap.id, { seatIds: [blockedSeat.id], isDefaultBlocked: true });
    if (blocked.kind !== 'updated') throw new Error('E2E seat was not blocked');
    await publishSeatMap(prisma, seatMap.id);
    return { seatMapId: created.seatMapId, categoryId: seatMap.categories[0].id };
};

// Событие с сеансом в продаже. Slug фиксированный: по нему спека открывает витрину.
const seedTicketEvent = async () => {
    const { seatMapId, categoryId } = await seedTicketHall();
    const event = await createEvent(prisma, { title: 'E2E Gala' });
    await prisma.ticketEvent.update({ where: { id: event.id }, data: { slug: 'e2e-gala' } });
    const session = await createSession(prisma, event.id, {
        seatMapId, startsAt: new Date(Date.now() + 14 * DAY_MS).toISOString(), prices: [{ categoryId, priceCents: TICKET_PRICE_CENTS }],
    });
    if (session.kind !== 'created') throw new Error('E2E session was not created');
    await publishSession(prisma, session.sessionId);
};

const main = async () => {
    const branch = await prisma.branch.create({
        data: { name: 'E2E Central', city: 'Amsterdam' },
    });

    await prisma.user.create({
        data: {
            firstName: 'E2E',
            lastName: 'Admin',
            email: 'e2e.admin@example.test',
            password: await hashPassword('e2e-password-2026'),
            role: UserRole.ADMIN,
            isActive: true,
            isEnabled: true,
        },
    });

    await prisma.client.create({
        data: {
            firstName: 'E2E',
            lastName: 'Seed Client',
            email: 'seed.client@example.test',
            branchId: branch.id,
        },
    });

    await seedTicketEvent();
};

main()
    .then(() => prisma.$disconnect())
    .catch(async (error: unknown) => {
        console.error(error);
        await prisma.$disconnect();
        process.exitCode = 1;
    });
