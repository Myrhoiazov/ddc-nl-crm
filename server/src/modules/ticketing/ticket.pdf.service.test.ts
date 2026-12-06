import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Jimp } from 'jimp';
import QRCode from 'qrcode';
import { createTicketPdf } from './ticket.pdf.service';
import { formatEventDate, ticketMessagesFor } from './ticket.messages';
import type { TicketBundle } from './ticket.types';

const bundle: TicketBundle = {
    orderNumber: 'DDC-2027-0001',
    buyerName: 'Anna de Vries',
    buyerEmail: 'anna@example.com',
    event: {
        title: 'Spring Gala',
        startsAt: '2027-03-01T20:00:00.000Z',
        doorsAt: null,
        venueName: 'Club Amsterdam',
        venueAddress: 'Damrak 1',
        venueCity: 'Amsterdam',
        seatMapName: 'Main hall',
    },
    tickets: [{
        token: 'v1.AbcDef123',
        status: 'VALID',
        issuedAt: new Date('2027-02-01T10:00:00.000Z'),
        seat: { sectionLabel: '', rowLabel: '1', seatLabel: '2', categoryName: 'Standard', priceCents: 2500 },
    }],
};

const collectPdf = async (document: PDFKit.PDFDocument) => {
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
        document.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        document.on('end', () => resolve());
        document.on('error', reject);
        document.end();
    });
    return Buffer.concat(chunks);
};

test('a ticket PDF renders a QR containing only the opaque ticket token', async (t) => {
    const png = await QRCode.toDataURL('fixture');
    const encoded: string[] = [];
    t.mock.method(QRCode, 'toDataURL', async (text: string) => {
        encoded.push(text);
        return png;
    });

    const pdf = await collectPdf(await createTicketPdf(bundle));

    assert.deepEqual(encoded, [bundle.tickets[0].token]);
    // Имя и почта напечатаны на билете текстом; в QR — только токен.
    assert.equal(encoded.some((text) => text.includes('anna') || text.includes('Anna')), false);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('every ticket language has all its texts and formats the date for the venue', () => {
    const reference = Object.keys(ticketMessagesFor('en')).sort();
    (['nl', 'en', 'ru', 'uk'] as const).forEach((locale) => {
        const messages = ticketMessagesFor(locale);
        assert.deepEqual(Object.keys(messages).sort(), reference);
        assert.ok(messages.pdfTicketOf(1, 2).includes('1') && messages.pdfTicketOf(1, 2).includes('2'));
        assert.match(formatEventDate('2027-07-20T22:30:00.000Z', messages), /21/);
    });
    assert.equal(formatEventDate('not a date', ticketMessagesFor('nl')), 'not a date');
});

test('a ticket PDF is produced in each order language', async () => {
    for (const locale of ['nl', 'ru', 'uk', undefined]) {
        const pdf = await collectPdf(await createTicketPdf({ ...bundle, locale }));
        assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    }
});

const countPages = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

test('every ticket gets its own A4 page', async () => {
    const second = { ...bundle.tickets[0], token: 'v1.SecondTicket', seat: { ...bundle.tickets[0].seat, seatLabel: '3' } };
    const pdf = await collectPdf(await createTicketPdf({ ...bundle, tickets: [bundle.tickets[0], second, second] }));

    assert.equal(countPages(pdf), 3);
    assert.equal(pdf.toString('latin1').includes('/MediaBox [0 0 595.28 841.89]'), true);
});

test('the event picture is put on the ticket when the event has one, and a missing file does not break the ticket', async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ticket-image-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const imagePath = path.join(directory, 'picture.png');
    await fs.writeFile(imagePath, await new Jimp({ width: 800, height: 800, color: 0xd6336cff }).getBuffer('image/png'));
    const imagesIn = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;

    const plain = await collectPdf(await createTicketPdf(bundle));
    const withPicture = await collectPdf(await createTicketPdf({ ...bundle, ticketImagePath: imagePath }));
    const lostFile = await collectPdf(await createTicketPdf({ ...bundle, ticketImagePath: path.join(directory, 'gone.png') }));

    assert.equal(imagesIn(withPicture) > imagesIn(plain), true);
    assert.equal(imagesIn(lostFile), imagesIn(plain));
    assert.equal(countPages(lostFile), 1);
});
