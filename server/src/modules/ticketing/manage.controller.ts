import type { Request, Response } from 'express';
import prisma from '../../../prisma/prisma-client';
import { deleteEvent, deleteSession, setEventHidden, updateEvent, updateSession, type ManageResult } from './event-manage.service';
import { getSessionDetail } from './event.service';
import {
    eventVisibilitySchema,
    renameSeatMapSchema,
    updateEventSchema,
    updateSessionSchema,
    updateVenueSchema,
    type UpdateEventInput,
    type UpdateSessionInput,
    type UpdateVenueInput,
} from './manage.schema';
import { deleteSeatMap, deleteVenue, renameSeatMap, updateVenue, type VenueManageResult } from './venue-manage.service';
import { getOrderCard, listSessionOrders, searchOrders } from './order-admin.service';
import { parseOrderQuery } from './order-history.policy';
import { parsePositiveId } from './venue.schema';
import { getSeatMap } from './venue.service';

// Правка и удаление в админке Ticketing. Отказ отвечает кодом причины: клиент объясняет её сам.

const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

type Outcome = ManageResult | VenueManageResult;

const invalidBody = (res: Response, details?: unknown) => res.status(400).json({ message: 'Invalid request', details });

// true — ответ уже отправлен (отказ), дальше контроллеру делать нечего.
const sendRejection = (res: Response, outcome: Outcome): boolean => {
    if (outcome.kind === 'ok') return false;
    const status = outcome.reason === 'NOT_FOUND' ? HTTP_NOT_FOUND : HTTP_CONFLICT;
    res.status(status).json({ message: 'Change rejected', reason: outcome.reason });
    return true;
};

const sendDone = (res: Response, outcome: Outcome) => (sendRejection(res, outcome) ? undefined : res.status(204).end());

export const updateEventController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    const parsed = updateEventSchema.safeParse(req.body);
    if (!eventId || !parsed.success) return invalidBody(res, parsed.success ? undefined : parsed.error.flatten());
    return sendDone(res, await updateEvent(prisma, eventId, parsed.data as UpdateEventInput));
};

export const setEventVisibilityController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    const parsed = eventVisibilitySchema.safeParse(req.body);
    if (!eventId || !parsed.success) return invalidBody(res);
    return sendDone(res, await setEventHidden(prisma, eventId, (parsed.data as { hidden: boolean }).hidden));
};

export const deleteEventController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    if (!eventId) return invalidBody(res);
    return sendDone(res, await deleteEvent(prisma, eventId));
};

export const updateSessionController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const parsed = updateSessionSchema.safeParse(req.body);
    if (!sessionId || !parsed.success) return invalidBody(res, parsed.success ? undefined : parsed.error.flatten());
    if (sendRejection(res, await updateSession(prisma, sessionId, parsed.data as UpdateSessionInput))) return undefined;
    return res.json(await getSessionDetail(prisma, sessionId));
};

export const deleteSessionController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return invalidBody(res);
    return sendDone(res, await deleteSession(prisma, sessionId));
};

export const updateVenueController = async (req: Request, res: Response) => {
    const venueId = parsePositiveId(req.params.venueId);
    const parsed = updateVenueSchema.safeParse(req.body);
    if (!venueId || !parsed.success) return invalidBody(res, parsed.success ? undefined : parsed.error.flatten());
    return sendDone(res, await updateVenue(prisma, venueId, parsed.data as UpdateVenueInput));
};

export const deleteVenueController = async (req: Request, res: Response) => {
    const venueId = parsePositiveId(req.params.venueId);
    if (!venueId) return invalidBody(res);
    return sendDone(res, await deleteVenue(prisma, venueId));
};

export const renameSeatMapController = async (req: Request, res: Response) => {
    const seatMapId = parsePositiveId(req.params.seatMapId);
    const parsed = renameSeatMapSchema.safeParse(req.body);
    if (!seatMapId || !parsed.success) return invalidBody(res, parsed.success ? undefined : parsed.error.flatten());
    if (sendRejection(res, await renameSeatMap(prisma, seatMapId, (parsed.data as { name: string }).name))) return undefined;
    return res.json(await getSeatMap(prisma, seatMapId));
};

export const deleteSeatMapController = async (req: Request, res: Response) => {
    const seatMapId = parsePositiveId(req.params.seatMapId);
    if (!seatMapId) return invalidBody(res);
    return sendDone(res, await deleteSeatMap(prisma, seatMapId));
};

export const listSessionOrdersController = async (req: Request, res: Response) => {
    const sessionId = parsePositiveId(req.params.sessionId);
    const orders = sessionId ? await listSessionOrders(prisma, sessionId) : null;
    return orders ? res.json({ items: orders }) : res.status(HTTP_NOT_FOUND).json({ message: 'Session not found' });
};

export const searchOrdersController = async (req: Request, res: Response) => {
    const query = parseOrderQuery(req.query.q);
    if (!query) return res.status(400).json({ message: 'Search query must be 3 to 100 characters' });
    return res.json({ items: await searchOrders(prisma, query) });
};

export const getOrderCardController = async (req: Request, res: Response) => {
    const orderId = parsePositiveId(req.params.orderId);
    const card = orderId ? await getOrderCard(prisma, orderId) : null;
    return card ? res.json(card) : res.status(HTTP_NOT_FOUND).json({ message: 'Order not found' });
};
