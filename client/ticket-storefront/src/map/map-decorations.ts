import { svg } from '../dom';
import { groupSeatsByRow } from '../list/grouping';
import type { PublicCanvas, PublicSeat } from '../types';

const STAGE_INSET = 4;
const STAGE_HEIGHT = 32;
const STAGE_WIDTH_RATIO = 0.8;

// Wide halls scale down further on a phone. Keep the stage name legible in the fit view.
const stageFontSize = (canvas: PublicCanvas): number => Math.min(36, Math.max(15, canvas.width / 26));

export const buildStage = (canvas: PublicCanvas | null, label: string): SVGGElement | null => {
    if (!canvas?.stageEdge) return null;
    // Both stage positions use the outer canvas padding reserved by the seat-map generator.
    const width = canvas.width * STAGE_WIDTH_RATIO;
    const x = (canvas.width - width) / 2;
    const y = canvas.stageEdge === 'TOP' ? STAGE_INSET : canvas.height - STAGE_INSET - STAGE_HEIGHT;
    return svg(
        'g',
        { class: 'map-stage', role: 'img', 'aria-label': label },
        svg('title', {}, document.createTextNode(label)),
        svg('rect', { x, y, width, height: STAGE_HEIGHT, rx: 4 }),
        svg(
            'text',
            { x: canvas.width / 2, y: y + STAGE_HEIGHT / 2, 'font-size': stageFontSize(canvas), 'aria-hidden': 'true' },
            document.createTextNode(label),
        ),
    );
};

const fitNumber = (label: string, width: number): Record<string, string | number> => (
    label.length > 3 ? { textLength: width, lengthAdjust: 'spacingAndGlyphs' } : {}
);

export const buildSeatNumber = (seat: PublicSeat, size: number): SVGTextElement => svg(
    'text',
    {
        class: 'seat__number',
        x: seat.x + size / 2,
        y: seat.y + size / 2,
        'aria-hidden': 'true',
        ...fitNumber(seat.seatLabel, size * 0.8),
    },
    document.createTextNode(seat.seatLabel),
);

export const buildRowNumbers = (seats: PublicSeat[], size: number): SVGTextElement[] => (
    groupSeatsByRow(seats).map((row) => {
        const leftmost = row.seats.reduce((first, seat) => (seat.x < first.x ? seat : first));
        return svg(
            'text',
            {
                class: 'map-row-number',
                x: Math.max(size / 2, leftmost.x - size * 0.6),
                y: leftmost.y + size / 2,
                'aria-hidden': 'true',
                ...fitNumber(row.rowLabel, size * 0.8),
            },
            document.createTextNode(row.rowLabel),
        );
    })
);
