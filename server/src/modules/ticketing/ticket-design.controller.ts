import type { NextFunction, Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import prisma from '../../../prisma/prisma-client';
import { buildTicketPreview } from './ticket-design.service';
import { removeEventTicketImage, saveEventTicketImage, TICKET_IMAGE_MAX_BYTES } from './ticket-image.service';
import { ticketPdfBuffer } from './ticket.pdf.service';
import { parsePositiveId } from './venue.schema';

// Дизайн билета события: картинка 200×200 и предпросмотр готового билета.

const HTTP_NOT_FOUND = 404;
const HTTP_TOO_LARGE = 413;
const HTTP_UNPROCESSABLE = 422;

// Файл остаётся в памяти: его тип и размеры проверяются по содержимому до записи на диск.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: TICKET_IMAGE_MAX_BYTES, files: 1 } });

export const receiveTicketImage = (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (error) => {
        if (!error) return next();
        const isTooLarge = error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE';
        return res.status(isTooLarge ? HTTP_TOO_LARGE : 400).json({ message: 'Ticket image was not accepted', reason: isTooLarge ? 'TOO_LARGE' : 'INVALID_UPLOAD' });
    });
};

const eventNotFound = (res: Response) => res.status(HTTP_NOT_FOUND).json({ message: 'Event not found', reason: 'EVENT_NOT_FOUND' });

export const uploadTicketImageController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    if (!eventId || !req.file) return res.status(400).json({ message: 'Invalid request', reason: 'INVALID_UPLOAD' });

    const outcome = await saveEventTicketImage(prisma, eventId, req.file.buffer);
    if (outcome.kind === 'saved') return res.status(204).end();
    if (outcome.reason === 'EVENT_NOT_FOUND') return eventNotFound(res);
    return res.status(HTTP_UNPROCESSABLE).json({ message: 'Ticket image was not accepted', reason: outcome.reason });
};

export const removeTicketImageController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    const removed = eventId ? await removeEventTicketImage(prisma, eventId) : false;
    return removed ? res.status(204).end() : eventNotFound(res);
};

export const ticketPreviewController = async (req: Request, res: Response) => {
    const eventId = parsePositiveId(req.params.eventId);
    const preview = eventId ? await buildTicketPreview(prisma, eventId) : null;
    if (!preview) return eventNotFound(res);
    res.setHeader('Cache-Control', 'no-store');
    return res.type('application/pdf').send(await ticketPdfBuffer(preview));
};
