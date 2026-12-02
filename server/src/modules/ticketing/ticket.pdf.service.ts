import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { formatEventDate, formatSeatLine, ticketMessagesFor, type TicketMessages } from './ticket.messages';
import { shortCodeFromToken } from './ticket.policy';
import type { TicketBundle } from './ticket.types';

// PDF билетов собирается на лету из уже проверенного комплекта. В QR уходит только
// непрозрачный токен: никаких имён, адресов и номеров заказа внутри изображения.

const MARGIN = 55;
const CONTENT_WIDTH = 595 - MARGIN * 2;
const PAGE_BOTTOM = 700;
const TICKET_BLOCK_HEIGHT = 190;

const bundledFontDir = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const findFont = (candidates: string[], fallback: string) => candidates.find(fs.existsSync) ?? fallback;
const regularFont = findFont([
    path.join(bundledFontDir, 'DejaVuSans.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
], 'Helvetica');
const boldFont = findFont([
    path.join(bundledFontDir, 'DejaVuSans-Bold.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
], 'Helvetica-Bold');

const renderHeader = (doc: PDFKit.PDFDocument, bundle: TicketBundle, messages: TicketMessages): number => {
    let y = MARGIN;
    doc.font(boldFont).fontSize(22).text(messages.pdfTitle, MARGIN, y, { width: CONTENT_WIDTH });
    y += 32;
    doc.font(boldFont).fontSize(14).text(bundle.event.title, MARGIN, y, { width: CONTENT_WIDTH });
    y += 23;
    doc.font(regularFont).fontSize(10).text(`${messages.order} ${bundle.orderNumber}`, MARGIN, y, { width: CONTENT_WIDTH });
    y += 16;
    const venue = [bundle.event.venueName, bundle.event.venueCity].filter(Boolean).join(', ');
    doc.font(regularFont).fontSize(10).text(`${venue} · ${formatEventDate(bundle.event.startsAt, messages)}`, MARGIN, y, { width: CONTENT_WIDTH });
    return y + 32;
};

interface TicketBlock {
    ticket: TicketBundle['tickets'][number];
    number: number;
    total: number;
    y: number;
}

const renderTicket = async (doc: PDFKit.PDFDocument, block: TicketBlock, messages: TicketMessages) => {
    const { ticket, number, total, y } = block;
    doc.font(boldFont).fontSize(12).text(messages.pdfTicketOf(number, total), MARGIN, y, { width: CONTENT_WIDTH });
    doc.font(regularFont).fontSize(10).text(formatSeatLine(ticket.seat, messages), MARGIN, y + 19, { width: CONTENT_WIDTH });
    const qr = await QRCode.toDataURL(ticket.token, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
    doc.image(qr, MARGIN, y + 40, { width: 120 });
    doc.font(regularFont).fontSize(9).text(messages.pdfShowCode, MARGIN + 135, y + 45, { width: 250 });
    // Короткий код выводится из токена: контролёр вводит его вручную, если QR не читается.
    doc.font(boldFont).fontSize(13).text(`${messages.pdfCode}: ${shortCodeFromToken(ticket.token)}`, MARGIN + 135, y + 66, { width: 250 });
};

// PDF пишется на языке заказа; шрифт DejaVu покрывает латиницу и кириллицу.
export const createTicketPdf = async (bundle: TicketBundle): Promise<PDFKit.PDFDocument> => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN });
    const messages = ticketMessagesFor(bundle.locale);
    let y = renderHeader(doc, bundle, messages);
    for (let index = 0; index < bundle.tickets.length; index += 1) {
        const ticket = bundle.tickets[index];
        if (y + TICKET_BLOCK_HEIGHT > PAGE_BOTTOM) {
            doc.addPage();
            y = MARGIN;
        }
        await renderTicket(doc, { ticket, number: index + 1, total: bundle.tickets.length, y }, messages);
        y += TICKET_BLOCK_HEIGHT;
    }
    return doc;
};

// Тот же PDF в виде буфера — для вложения в письмо.
export const ticketPdfBuffer = async (bundle: TicketBundle): Promise<Buffer> => {
    const document = await createTicketPdf(bundle);
    return new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        document.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        document.on('end', () => resolve(Buffer.concat(chunks)));
        document.on('error', reject);
        document.end();
    });
};
