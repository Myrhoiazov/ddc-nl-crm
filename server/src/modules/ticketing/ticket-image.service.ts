import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { PrismaClient } from '@prisma/client';
import { Jimp } from 'jimp';
import { ROOT_DIR } from '../../common/utils/paths';

// Картинка для билета события. На билете она всегда квадрат во всю ширину листа, поэтому
// принимается только квадратная картинка. Файл лежит в закрытом каталоге: он виден только внутри PDF билета.

export const TICKET_IMAGES_DIR = path.resolve(ROOT_DIR, 'private-uploads/ticket-images');
export const TICKET_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

// Наименьшая сторона в пикселях: меньшая картинка на листе A4 выйдет размытой.
export const TICKET_IMAGE_MIN_SIDE = 600;
// Хранится с запасом по чёткости для печати; больше — только лишний вес PDF.
const STORED_SIDE = 1600;
// Больше этой стороны файл не декодируется вовсе: сжатая картинка в несколько мегабайт может
// заявить десятки тысяч пикселей и при распаковке занять гигабайты памяти сервера.
export const TICKET_IMAGE_MAX_SIDE = 6000;
// Допуск на «почти квадрат»: один-два пикселя разницы после экспорта из редактора.
const SQUARE_TOLERANCE = 0.01;

type ImageMime = 'image/png' | 'image/jpeg';

export type TicketImageRejection =
    | 'EVENT_NOT_FOUND'
    // Не PNG и не JPEG, либо файл повреждён.
    | 'NOT_AN_IMAGE'
    | 'NOT_SQUARE'
    // Меньше 600×600: на билете картинка была бы размытой.
    | 'TOO_SMALL'
    // Больше 6000×6000 пикселей.
    | 'TOO_MANY_PIXELS';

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

export interface ImageSize {
    width: number;
    height: number;
}

// PNG: ширина и высота лежат в первом блоке IHDR сразу после подписи.
const PNG_IHDR_END = 24;
const readPngSize = (buffer: Buffer): ImageSize | null => (
    buffer.length >= PNG_IHDR_END && buffer.toString('latin1', 12, 16) === 'IHDR'
        ? { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
        : null
);

// Маркеры SOF0–SOF15, кроме DHT (C4), JPG (C8) и DAC (CC): в них записан размер кадра.
const isFrameMarker = (marker: number): boolean => (
    marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
);

// JPEG: сегменты идут друг за другом, размер кадра — в первом сегменте SOF.
const readJpegSize = (buffer: Buffer): ImageSize | null => {
    let offset = 2;
    while (offset + 9 <= buffer.length && buffer[offset] === 0xff) {
        const marker = buffer[offset + 1];
        if (isFrameMarker(marker)) return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
        offset += 2 + buffer.readUInt16BE(offset + 2);
    }
    return null;
};

// Размер читается из заголовка, без распаковки пикселей.
export const readImageSize = (buffer: Buffer, mime: ImageMime): ImageSize | null => (
    mime === 'image/png' ? readPngSize(buffer) : readJpegSize(buffer)
);

// Все проверки размера идут до декодирования: отклонённый файл память не занимает.
const checkSize = (size: ImageSize | null): TicketImageRejection | null => {
    if (!size || size.width < 1 || size.height < 1) return 'NOT_AN_IMAGE';
    if (Math.max(size.width, size.height) > TICKET_IMAGE_MAX_SIDE) return 'TOO_MANY_PIXELS';
    if (!isSquare(size.width, size.height)) return 'NOT_SQUARE';
    return Math.min(size.width, size.height) < TICKET_IMAGE_MIN_SIDE ? 'TOO_SMALL' : null;
};

// Картинка перекодируется: так из файла уходят метаданные, а большой исходник уменьшается.
export const prepareTicketImage = async (buffer: Buffer): Promise<PreparedImage> => {
    const mime = detectImageMime(buffer);
    if (!mime) return rejected('NOT_AN_IMAGE');
    const refusal = checkSize(readImageSize(buffer, mime));
    if (refusal) return rejected(refusal);
    try {
        const image = await Jimp.read(buffer);
        const { width, height } = image.bitmap;
        // Заголовок мог не совпасть с настоящими данными: решает то, что декодировалось.
        if (!isSquare(width, height)) return rejected('NOT_SQUARE');
        if (Math.min(width, height) < TICKET_IMAGE_MIN_SIDE) return rejected('TOO_SMALL');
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
