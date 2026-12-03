import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { formatEventDate, formatSeatLine, ticketMessagesFor, type TicketMessages } from './ticket.messages';
import { TICKET_IMAGE_SIDE } from './ticket-image.service';
import { shortCodeFromToken } from './ticket.policy';
import type { TicketBundle } from './ticket.types';

// PDF билетов собирается на лету из уже проверенного комплекта. В QR уходит только
// непрозрачный токен: никаких имён, адресов и номеров заказа внутри изображения. Имя покупателя
// и номер заказа напечатаны на билете текстом.

// Билет — страница в формате экрана телефона (9:16): его показывают на входе с телефона, а при
// печати принтер сам растянет страницу на лист. Один билет — одна страница.
const PAGE_WIDTH = 360;
const PAGE_HEIGHT = 640;
const MARGIN = 24;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const TITLE_MAX_HEIGHT = 44;
const QR_SIDE = 124;
const QR_GAP = 16;
const MUTED = '#666666';
const INK = '#000000';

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

type Doc = PDFKit.PDFDocument;
type Ticket = TicketBundle['tickets'][number];

// Мелкая подпись над значением. x по умолчанию — левый край страницы.
const caption = (doc: Doc, text: string, y: number, x = MARGIN) => {
    doc.font(regularFont).fontSize(8).fillColor(MUTED).text(text.toUpperCase(), x, y, { width: PAGE_WIDTH - MARGIN - x, characterSpacing: 0.6 });
    doc.fillColor(INK);
};

// Название события занимает не больше двух строк: остальное на странице не должно съезжать.
const renderHeader = (doc: Doc, bundle: TicketBundle, messages: TicketMessages): number => {
    caption(doc, messages.pdfTitle, MARGIN);
    doc.font(boldFont).fontSize(17);
    // Короткое название занимает одну строку, и дата поднимается к нему.
    const titleHeight = Math.min(TITLE_MAX_HEIGHT, doc.heightOfString(bundle.event.title, { width: CONTENT_WIDTH }));
    doc.text(bundle.event.title, MARGIN, MARGIN + 14, { width: CONTENT_WIDTH, height: TITLE_MAX_HEIGHT, ellipsis: true });
    const dateY = MARGIN + 14 + titleHeight + 6;
    const venue = [bundle.event.venueName, bundle.event.venueCity].filter(Boolean).join(', ');
    doc.font(regularFont).fontSize(9.5).text(formatEventDate(bundle.event.startsAt, messages), MARGIN, dateY, { width: CONTENT_WIDTH });
    doc.font(regularFont).fontSize(9.5).fillColor(MUTED).text(venue, MARGIN, dateY + 14, { width: CONTENT_WIDTH, height: 12, ellipsis: true });
    doc.fillColor(INK);
    return dateY + 36;
};

// Картинка события — всегда квадрат 200×200 по центру. Если файла на диске нет, билет остаётся
// действительным и просто выходит без картинки.
const renderImage = (doc: Doc, imagePath: string | null | undefined, y: number): number => {
    if (!imagePath || !fs.existsSync(imagePath)) return y;
    doc.image(imagePath, (PAGE_WIDTH - TICKET_IMAGE_SIDE) / 2, y, { fit: [TICKET_IMAGE_SIDE, TICKET_IMAGE_SIDE], align: 'center', valign: 'center' });
    return y + TICKET_IMAGE_SIDE + 16;
};

interface TicketPage {
    ticket: Ticket;
    number: number;
    total: number;
}

// QR слева, справа от него — номер билета и короткий код на случай, если QR не читается.
const renderCode = async (doc: Doc, page: TicketPage, messages: TicketMessages, y: number): Promise<number> => {
    const qr = await QRCode.toDataURL(page.ticket.token, { errorCorrectionLevel: 'M', margin: 1, width: 372 });
    doc.image(qr, MARGIN, y, { width: QR_SIDE });
    const x = MARGIN + QR_SIDE + QR_GAP;
    const width = CONTENT_WIDTH - QR_SIDE - QR_GAP;
    doc.font(boldFont).fontSize(11).text(messages.pdfTicketOf(page.number, page.total), x, y + 6, { width });
    doc.font(regularFont).fontSize(8.5).fillColor(MUTED).text(messages.pdfShowCode, x, y + 26, { width });
    doc.fillColor(INK);
    // Короткий код выводится из токена: контролёр вводит его вручную.
    caption(doc, messages.pdfCode, y + 72, x);
    doc.font(boldFont).fontSize(16).text(shortCodeFromToken(page.ticket.token), x, y + 84, { width });
    return y + QR_SIDE + 16;
};

const field = (doc: Doc, label: string, value: string, y: number): number => {
    caption(doc, label, y);
    doc.font(boldFont).fontSize(11.5).text(value, MARGIN, y + 11, { width: CONTENT_WIDTH, height: 15, ellipsis: true });
    return y + 36;
};

const renderFields = (doc: Doc, bundle: TicketBundle, ticket: Ticket, messages: TicketMessages, y: number) => {
    const afterSeat = field(doc, messages.seat, formatSeatLine(ticket.seat, messages), y);
    const afterBuyer = field(doc, messages.pdfBuyer, bundle.buyerName, afterSeat);
    field(doc, messages.order, bundle.orderNumber, afterBuyer);
};

const renderTicketPage = async (doc: Doc, bundle: TicketBundle, page: TicketPage, messages: TicketMessages) => {
    const afterHeader = renderHeader(doc, bundle, messages);
    const afterImage = renderImage(doc, bundle.ticketImagePath, afterHeader);
    const afterCode = await renderCode(doc, page, messages, afterImage);
    renderFields(doc, bundle, page.ticket, messages, afterCode);
};

// PDF пишется на языке заказа; шрифт DejaVu покрывает латиницу и кириллицу.
export const createTicketPdf = async (bundle: TicketBundle): Promise<PDFKit.PDFDocument> => {
    const doc = new PDFDocument({ size: [PAGE_WIDTH, PAGE_HEIGHT], margin: MARGIN, autoFirstPage: false });
    const messages = ticketMessagesFor(bundle.locale);
    for (let index = 0; index < bundle.tickets.length; index += 1) {
        doc.addPage();
        await renderTicketPage(doc, bundle, { ticket: bundle.tickets[index], number: index + 1, total: bundle.tickets.length }, messages);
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
