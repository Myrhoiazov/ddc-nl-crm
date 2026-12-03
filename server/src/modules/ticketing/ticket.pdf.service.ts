import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { ROOT_DIR } from '../../common/utils/paths';
import { formatEventDate, formatSeatLine, ticketMessagesFor, type TicketMessages } from './ticket.messages';
import { shortCodeFromToken } from './ticket.policy';
import type { TicketBundle } from './ticket.types';

// PDF билетов собирается на лету из уже проверенного комплекта. В QR уходит только
// непрозрачный токен: никаких имён, адресов и номеров заказа внутри изображения. Имя и почта
// покупателя и номер заказа напечатаны на билете текстом.

// Билет — лист A4, один билет на страницу. Вверху три колонки: слева логотип, короткий код, QR
// и покупатель; по центру событие, место, дата и адрес; справа рамка со сведениями о заказе.
// Ниже — квадратная картинка события во всю ширину, внизу подвал.
const PAGE_WIDTH = 595.28;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const LEFT_WIDTH = 150;
const QR_SIDE = 120;
const MIDDLE_X = MARGIN + LEFT_WIDTH + 25;
const BOX_WIDTH = 125;
const BOX_X = PAGE_WIDTH - MARGIN - BOX_WIDTH;
const MIDDLE_WIDTH = BOX_X - MIDDLE_X - 15;
const IMAGE_Y = 268;
const FOOTER_Y = 796;
const MUTED = '#666666';
const INK = '#000000';
const LOGO_PATH = path.join(ROOT_DIR, 'assets/ticket/ddc-logo.png');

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

interface TicketPage {
    ticket: Ticket;
    number: number;
    total: number;
}

// Логотип — файл на сервере; если его нет, вместо картинки печатается название.
const renderLogo = (doc: Doc, x: number, y: number, height: number) => {
    if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, x, y, { fit: [LEFT_WIDTH, height] });
    else doc.font(boldFont).fontSize(height * 0.6).fillColor(INK).text('DDC', x, y, { lineBreak: false });
};

// Левая колонка: логотип, короткий код (его вводят вручную, если QR не читается), QR, покупатель.
const renderIdentity = async (doc: Doc, bundle: TicketBundle, ticket: Ticket) => {
    renderLogo(doc, MARGIN, MARGIN, 36);
    doc.font(regularFont).fontSize(8.5).fillColor(INK).text(shortCodeFromToken(ticket.token), MARGIN, MARGIN + 44, { width: QR_SIDE, align: 'center', characterSpacing: 1 });
    const qr = await QRCode.toDataURL(ticket.token, { errorCorrectionLevel: 'M', margin: 0, width: 480 });
    doc.image(qr, MARGIN, MARGIN + 58, { width: QR_SIDE });
    const nameY = MARGIN + 58 + QR_SIDE + 12;
    doc.font(boldFont).fontSize(12).text(bundle.buyerName, MARGIN, nameY, { width: LEFT_WIDTH + 15, height: 15, ellipsis: true });
    doc.font(regularFont).fontSize(7.5).text(bundle.buyerEmail, MARGIN, nameY + 16, { width: LEFT_WIDTH + 15, height: 10, ellipsis: true });
};

// Средняя колонка: событие, место с категорией, дата и адрес.
const renderEvent = (doc: Doc, bundle: TicketBundle, ticket: Ticket, messages: TicketMessages) => {
    const title = bundle.event.title.toUpperCase();
    const options = { width: MIDDLE_WIDTH };
    doc.font(boldFont).fontSize(15).fillColor(INK);
    const titleHeight = Math.min(58, doc.heightOfString(title, options));
    doc.text(title, MIDDLE_X, MARGIN + 2, { ...options, height: 58, ellipsis: true });
    const seatY = MARGIN + 2 + titleHeight + 12;
    doc.font(boldFont).fontSize(10).text(formatSeatLine(ticket.seat, messages), MIDDLE_X, seatY, options);
    const place = [bundle.event.venueName, bundle.event.venueAddress, bundle.event.venueCity].filter(Boolean).join(', ');
    doc.font(regularFont).fontSize(8.5).text(formatEventDate(bundle.event.startsAt, messages), MIDDLE_X, seatY + 18, options);
    doc.text(place, MIDDLE_X, seatY + 31, { ...options, height: 34, ellipsis: true });
};

// Правая колонка: рамка со сведениями о заказе, строки разделены линиями.
const renderOrderBox = (doc: Doc, bundle: TicketBundle, page: TicketPage, messages: TicketMessages) => {
    const x = BOX_X + 9;
    const width = BOX_WIDTH - 18;
    doc.font(boldFont).fontSize(10).fillColor(INK).text(messages.pdfOrderInfo, x, MARGIN + 9, { width, height: 26, ellipsis: true });
    const rows = [`${messages.order}: ${bundle.orderNumber}`, messages.pdfTicketOf(page.number, page.total), messages.pdfShowCode];
    let y = MARGIN + 42;
    rows.forEach((row, index) => {
        if (index > 0) doc.moveTo(x, y - 5).lineTo(x + width, y - 5).lineWidth(0.6).stroke(INK);
        doc.font(regularFont).fontSize(8).text(row, x, y, { width });
        y += doc.heightOfString(row, { width }) + 11;
    });
    doc.rect(BOX_X, MARGIN, BOX_WIDTH, y - MARGIN - 2).lineWidth(1).stroke(INK);
};

// Картинка события — квадрат во всю ширину листа. Если файла на диске нет, билет остаётся
// действительным и просто выходит без картинки.
const renderImage = (doc: Doc, imagePath: string | null | undefined) => {
    if (!imagePath || !fs.existsSync(imagePath)) return;
    doc.image(imagePath, MARGIN, IMAGE_Y, { fit: [CONTENT_WIDTH, CONTENT_WIDTH], align: 'center', valign: 'center' });
};

const renderFooter = (doc: Doc, bundle: TicketBundle, page: TicketPage, messages: TicketMessages) => {
    renderLogo(doc, MARGIN, FOOTER_Y, 20);
    const line = `${bundle.event.title} · ${messages.order} ${bundle.orderNumber} · ${messages.pdfTicketOf(page.number, page.total)}`;
    doc.font(regularFont).fontSize(7.5).fillColor(MUTED).text(line, MARGIN + 80, FOOTER_Y + 7, { width: CONTENT_WIDTH - 80, height: 10, ellipsis: true, align: 'right' });
    doc.fillColor(INK);
};

const renderTicketPage = async (doc: Doc, bundle: TicketBundle, page: TicketPage, messages: TicketMessages) => {
    await renderIdentity(doc, bundle, page.ticket);
    renderEvent(doc, bundle, page.ticket, messages);
    renderOrderBox(doc, bundle, page, messages);
    renderImage(doc, bundle.ticketImagePath);
    renderFooter(doc, bundle, page, messages);
};

// PDF пишется на языке заказа; шрифт DejaVu покрывает латиницу и кириллицу. Нижнее поле меньше
// остальных: подвал стоит у края листа и не должен переноситься на новую страницу.
export const createTicketPdf = async (bundle: TicketBundle): Promise<PDFKit.PDFDocument> => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 16 }, autoFirstPage: false });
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
