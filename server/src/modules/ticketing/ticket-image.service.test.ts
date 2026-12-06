import assert from 'node:assert/strict';
import test from 'node:test';
import { Jimp } from 'jimp';
import {
    detectImageMime, isSquare, prepareTicketImage, readImageSize, ticketImagePath, TICKET_IMAGES_DIR,
} from './ticket-image.service';

const picture = (width: number, height: number, mime: 'image/png' | 'image/jpeg' = 'image/png') => (
    new Jimp({ width, height, color: 0xd6336cff }).getBuffer(mime)
);

const sideOf = async (bytes: Buffer) => (await Jimp.read(bytes)).bitmap.width;

test('the file type is read from its bytes, not from its name', async () => {
    assert.equal(detectImageMime(await picture(200, 200)), 'image/png');
    assert.equal(detectImageMime(await picture(200, 200, 'image/jpeg')), 'image/jpeg');
    assert.equal(detectImageMime(Buffer.from('%PDF-1.7 not a picture')), null);
    assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectImageMime(Buffer.alloc(0)), null);
});

test('a square picture is accepted in PNG and JPEG and keeps its format', async () => {
    const png = await prepareTicketImage(await picture(800, 800));
    const jpeg = await prepareTicketImage(await picture(800, 800, 'image/jpeg'));

    assert.deepEqual([png.kind, 'extension' in png && png.extension], ['ok', 'png']);
    assert.deepEqual([jpeg.kind, 'extension' in jpeg && jpeg.extension], ['ok', 'jpg']);
    assert.equal('bytes' in png && await sideOf(png.bytes), 800);
});

test('a very large picture is stored smaller: more pixels only make the PDF heavier', async () => {
    const prepared = await prepareTicketImage(await picture(2000, 2000));

    assert.equal('bytes' in prepared && await sideOf(prepared.bytes), 1600);
});

test('a picture that is not square, too small or not a picture at all is refused', async () => {
    assert.deepEqual(await prepareTicketImage(await picture(800, 600)), { kind: 'rejected', reason: 'NOT_SQUARE' });
    assert.deepEqual(await prepareTicketImage(await picture(1080, 1920)), { kind: 'rejected', reason: 'NOT_SQUARE' });
    assert.deepEqual(await prepareTicketImage(await picture(599, 599)), { kind: 'rejected', reason: 'TOO_SMALL' });
    assert.equal((await prepareTicketImage(await picture(600, 600))).kind, 'ok');
    assert.deepEqual(await prepareTicketImage(Buffer.from('plain text')), { kind: 'rejected', reason: 'NOT_AN_IMAGE' });
    // Заголовок PNG без самой картинки.
    assert.deepEqual(await prepareTicketImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])), { kind: 'rejected', reason: 'NOT_AN_IMAGE' });
});

test('a pixel or two of difference still counts as square', () => {
    assert.equal(isSquare(1000, 1000), true);
    assert.equal(isSquare(1000, 995), true);
    assert.equal(isSquare(1000, 980), false);
});

test('a stored file name never leads outside the pictures folder', () => {
    assert.equal(ticketImagePath(null), null);
    assert.equal(ticketImagePath('abc.png')?.startsWith(TICKET_IMAGES_DIR), true);
    assert.equal(ticketImagePath('../../etc/passwd'), `${TICKET_IMAGES_DIR}/passwd`);
});

test('the size is read from the file header, in PNG and JPEG alike', async () => {
    assert.deepEqual(readImageSize(await picture(640, 480), 'image/png'), { width: 640, height: 480 });
    assert.deepEqual(readImageSize(await picture(640, 480, 'image/jpeg'), 'image/jpeg'), { width: 640, height: 480 });
    assert.equal(readImageSize(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png'), null);
    assert.equal(readImageSize(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg'), null);
});

// Настоящий маленький PNG, в заголовке которого заявлен огромный размер: так выглядит «бомба».
const claimSize = (png: Buffer, side: number): Buffer => {
    const forged = Buffer.from(png);
    forged.writeUInt32BE(side, 16);
    forged.writeUInt32BE(side, 20);
    return forged;
};

test('a picture that claims a huge size is refused before it is decoded', async (t) => {
    const read = t.mock.method(Jimp, 'read');

    assert.deepEqual(await prepareTicketImage(claimSize(await picture(200, 200), 30_000)), { kind: 'rejected', reason: 'TOO_MANY_PIXELS' });
    assert.deepEqual(await prepareTicketImage(claimSize(await picture(200, 200), 6_001)), { kind: 'rejected', reason: 'TOO_MANY_PIXELS' });
    assert.deepEqual(await prepareTicketImage(claimSize(await picture(200, 200), 0)), { kind: 'rejected', reason: 'NOT_AN_IMAGE' });
    assert.equal(read.mock.callCount(), 0);
});
