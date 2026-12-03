import { PrismaClient, UserRole } from '@prisma/client';
import { hashPassword } from '../src/modules/auth/auth.password.service';
import { createEvent, createSession, publishSession } from '../src/modules/ticketing/event.service';
import { createSeatMap, createVenue, getSeatMap, publishSeatMap } from '../src/modules/ticketing/venue.service';

const prisma = new PrismaClient();

const DAY_MS = 86_400_000;
const TICKET_PRICE_CENTS = 2500;

// Зал на десять мест с опубликованной схемой: его хватает на покупку, возврат и проход.
const seedTicketHall = async () => {
    const venue = await createVenue(prisma, { name: 'E2E Hall' });
    const created = await createSeatMap(prisma, venue.id, { name: 'Main hall', blocks: [{ categoryName: 'Standard', rows: 2, seatsPerRow: 5 }] });
    if (created.kind !== 'created') throw new Error('E2E seat map was not created');
    await publishSeatMap(prisma, created.seatMapId);
    const seatMap = await getSeatMap(prisma, created.seatMapId);
    if (!seatMap) throw new Error('E2E seat map was not found');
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
