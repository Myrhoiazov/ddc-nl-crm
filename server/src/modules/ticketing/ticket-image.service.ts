import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { PrismaClient } from '@prisma/client';
import { Jimp } from 'jimp';
import { ROOT_DIR } from '../../common/utils/paths';

// Картинка для билета события. На билете она всегда квадрат 200×200, поэтому принимается только
// квадратная картинка. Файл лежит в закрытом каталоге: он виден только внутри PDF билета.

export const TICKET_IMAGES_DIR = path.resolve(ROOT_DIR, 'private-uploads/ticket-images');
export const TICKET_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

// Сторона квадрата на билете, в пунктах PDF.
export const TICKET_IMAGE_SIDE = 200;
// Хранится с запасом по чёткости для экранов телефонов и печати; больше — только лишний вес PDF.
const STORED_SIDE = 800;
// Допуск на «почти квадрат»: один-два пикселя разницы после экспорта из редактора.
const SQUARE_TOLERANCE = 0.01;

type ImageMime = 'image/png' | 'image/jpeg';

export type TicketImageRejection =
    | 'EVENT_NOT_FOUND'
    // Не PNG и не JPEG, либо файл повреждён.
    | 'NOT_AN_IMAGE'
    | 'NOT_SQUARE'
    // Меньше 200×200: на билете картинка была бы растянута.
    | 'TOO_SMALL';

export type PreparedImage =
    | { kind: 'ok'; bytes: Buffer; extension: 'png' | 'jpg' }
    | { kind: 'rejected'; reason: TicketImageRejection };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

const startsWith = (buffer: Buffer, signature: number[]): boolean => signature.every((byte, index) => buffer[index] === byte);

// Тип определяется по содержимому, а не по имени или заявленному типу файла.
export const detectImageMime = (buffer: Buffer): ImageMime | null => {
    if (startsWith(buffer, PNG_SIGNATURE)) return 'image/png';
    return startsWith(buffer, JPEG_SIGNATURE) ? 'image/jpeg' : null;
};

export const isSquare = (width: number, height: number): boolean => (
    Math.abs(width - height) <= Math.max(width, height) * SQUARE_TOLERANCE
);

const rejected = (reason: TicketImageRejection): PreparedImage => ({ kind: 'rejected', reason });

// Картинка перекодируется: так из файла уходят метаданные, а большой исходник уменьшается.
export const prepareTicketImage = async (buffer: Buffer): Promise<PreparedImage> => {
    const mime = detectImageMime(buffer);
    if (!mime) return rejected('NOT_AN_IMAGE');
    try {
        const image = await Jimp.read(buffer);
        const { width, height } = image.bitmap;
        if (!isSquare(width, height)) return rejected('NOT_SQUARE');
        if (Math.min(width, height) < TICKET_IMAGE_SIDE) return rejected('TOO_SMALL');
        if (width !== height || width > STORED_SIDE) image.resize({ w: Math.min(width, STORED_SIDE), h: Math.min(width, STORED_SIDE) });
        return { kind: 'ok', bytes: await image.getBuffer(mime), extension: mime === 'image/png' ? 'png' : 'jpg' };
    } catch {
        return rejected('NOT_AN_IMAGE');
    }
};

// Имя файла берётся только из базы и всё равно обрезается до базового: путь наружу не выйдет.
export const ticketImagePath = (fileName: string | null | undefined): string | null => (
    fileName ? path.join(TICKET_IMAGES_DIR, path.basename(fileName)) : null
);

// Удаление файла картинки; отсутствие файла — не ошибка.
export const removeTicketImageFile = async (fileName: string | null) => {
    const filePath = ticketImagePath(fileName);
    if (filePath) await fs.unlink(filePath).catch((): void => {});
};

export type SaveTicketImageOutcome =
    | { kind: 'saved' }
    | { kind: 'rejected'; reason: TicketImageRejection };

export const saveEventTicketImage = async (prisma: PrismaClient, eventId: number, buffer: Buffer): Promise<SaveTicketImageOutcome> => {
    const event = await prisma.ticketEvent.findUnique({ where: { id: eventId }, select: { ticketImageFile: true } });
    if (!event) return { kind: 'rejected', reason: 'EVENT_NOT_FOUND' };
    const prepared = await prepareTicketImage(buffer);
    if (prepared.kind === 'rejected') return prepared;

    const fileName = `${randomUUID()}.${prepared.extension}`;
    await fs.mkdir(TICKET_IMAGES_DIR, { recursive: true });
    await fs.writeFile(path.join(TICKET_IMAGES_DIR, fileName), prepared.bytes);
    await prisma.ticketEvent.update({ where: { id: eventId }, data: { ticketImageFile: fileName } });
    // Старый файл удаляется после того, как событие уже смотрит на новый.
    await removeTicketImageFile(event.ticketImageFile);
    return { kind: 'saved' };
};

// false — события нет. У события без картинки удаление ничего не меняет.
export const removeEventTicketImage = async (prisma: PrismaClient, eventId: number): Promise<boolean> => {
    const event = await prisma.ticketEvent.findUnique({ where: { id: eventId }, select: { ticketImageFile: true } });
    if (!event) return false;
    await prisma.ticketEvent.update({ where: { id: eventId }, data: { ticketImageFile: null } });
    await removeTicketImageFile(event.ticketImageFile);
    return true;
};
