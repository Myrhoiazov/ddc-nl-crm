import { svg } from '../dom';
import type { PublicSeat, PublicSession } from '../types';
import { seatStateOf, type SeatState } from './labels';
import { buildRowNumbers, buildSeatNumber, buildStage } from './map-decorations';
import type { CanvasSize, View } from './viewport';

// SVG-карта зала. Места создаются один раз; обновление занятости и выбора меняет только
// классы и подписи, поэтому зум и положение карты при опросе не сбрасываются.

const DEFAULT_SEAT_SIZE = 28;
const CANVAS_PADDING = 40;
const COLOR_SLOTS = 8;
const MAX_MAP_HEIGHT_REM = 34;

export interface MapGeometry extends CanvasSize {
    seatSize: number;
}

// Схема без сохранённого холста получает его по границам мест.
export const resolveGeometry = (session: PublicSession): MapGeometry => {
    if (session.canvas) return session.canvas;
    const right = Math.max(0, ...session.seats.map((seat) => seat.x)) + DEFAULT_SEAT_SIZE;
    const bottom = Math.max(0, ...session.seats.map((seat) => seat.y)) + DEFAULT_SEAT_SIZE;
    return { width: right + CANVAS_PADDING, height: bottom + CANVAS_PADDING, seatSize: DEFAULT_SEAT_SIZE };
};

export interface SeatMapOptions {
    session: PublicSession;
    geometry: MapGeometry;
    mapLabel: string;
    stageLabel: string;
    labelFor: (seat: PublicSeat, state: SeatState) => string;
}

export interface SeatMap {
    element: SVGSVGElement;
    update(seats: PublicSeat[], selected: number[]): void;
    setView(view: View): void;
    // Roving tabindex: в порядке Tab участвует одно место, остальные достижимы стрелками.
    focusSeat(seatId: number): void;
}

export const colorSlotClass = (colorSlot: number): string => `slot-${((Math.max(colorSlot, 1) - 1) % COLOR_SLOTS) + 1}`;

// Крест и галочка дублируют цвет: занятое и выбранное место различимы без него.
const buildSeatNode = (seat: PublicSeat, size: number, slotClass: string): SVGGElement => {
    const left = seat.x + size * 0.38;
    const right = seat.x + size * 0.62;
    const top = seat.y + size * 0.63;
    const bottom = seat.y + size * 0.85;
    const cross = `M${left} ${top}L${right} ${bottom}M${right} ${top}L${left} ${bottom}`;
    const check = `M${left} ${seat.y + size * 0.74}L${seat.x + size * 0.48} ${bottom}L${right} ${top}`;
    return svg(
        'g',
        { class: `seat ${slotClass}`, 'data-seat-id': seat.id, role: 'button', tabindex: -1 },
        svg('rect', { class: 'seat__box', x: seat.x, y: seat.y, width: size, height: size, rx: size * 0.22 }),
        buildSeatNumber(seat, size),
        svg('path', { class: 'seat__cross', d: cross }),
        svg('path', { class: 'seat__check', d: check }),
    );
};

const applySeatState = (node: SVGGElement, state: SeatState, label: string) => {
    node.classList.remove('seat--available', 'seat--taken', 'seat--selected');
    node.classList.add(`seat--${state}`);
    node.setAttribute('aria-label', label);
    node.setAttribute('aria-pressed', String(state === 'selected'));
    node.setAttribute('aria-disabled', String(state === 'taken'));
};

export const createSeatMap = ({ session, geometry, mapLabel, stageLabel, labelFor }: SeatMapOptions): SeatMap => {
    const slotByCategory = new Map(session.categories.map((category) => [category.id, colorSlotClass(category.colorSlot)]));
    const nodes = new Map(session.seats.map((seat) => (
        [seat.id, buildSeatNode(seat, geometry.seatSize, slotByCategory.get(seat.categoryId) ?? 'slot-1')] as const
    )));
    const element = svg(
        'svg',
        { class: 'seat-map', role: 'group', 'aria-label': mapLabel, viewBox: `0 0 ${geometry.width} ${geometry.height}` },
        buildStage(session.canvas, stageLabel),
        ...buildRowNumbers(session.seats, geometry.seatSize),
        ...nodes.values(),
    );
    // Ширина ограничена так, чтобы карта не была выше 70% экрана и сохраняла пропорции схемы:
    // от этого зависит линейный пересчёт координат экрана в координаты зала. Предел в rem нужен
    // во фрейме сайта: там высота «экрана» — это высота самого фрейма, и доля от неё ничего не ограничивает.
    element.style.aspectRatio = `${geometry.width} / ${geometry.height}`;
    element.style.width = `min(100%, calc(min(70vh, ${MAX_MAP_HEIGHT_REM}rem) * ${geometry.width / geometry.height}))`;
    let tabStop = session.seats[0]?.id;
    nodes.get(tabStop)?.setAttribute('tabindex', '0');

    return {
        element,
        update: (seats, selected) => seats.forEach((seat) => {
            const node = nodes.get(seat.id);
            const state = seatStateOf(seat, selected);
            if (node) applySeatState(node, state, labelFor(seat, state));
        }),
        setView: (view) => element.setAttribute('viewBox', `${view.x} ${view.y} ${view.width} ${view.height}`),
        focusSeat: (seatId) => {
            const node = nodes.get(seatId);
            if (!node) return;
            nodes.get(tabStop)?.setAttribute('tabindex', '-1');
            tabStop = seatId;
            node.setAttribute('tabindex', '0');
            node.focus({ preventScroll: true });
        },
    };
};

export const seatIdFromEvent = (event: Event): number | null => {
    const node = (event.target as Element | null)?.closest?.('[data-seat-id]');
    return node ? Number(node.getAttribute('data-seat-id')) : null;
};
