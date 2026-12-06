import { h } from '../dom';
import { fill } from '../format';
import type { Messages } from '../i18n';
import { seatStateOf, type SeatState } from '../map/labels';
import { colorSlotClass } from '../map/seat-map';
import type { PublicSeat, PublicSession } from '../types';
import { groupSeatsByRow, type SeatRow } from './grouping';

// Альтернатива карте: те же места обычными кнопками по рядам. Весь выбор проходится клавишами
// Tab и Enter, без мыши и без карты. Кнопки создаются один раз и только обновляются, поэтому
// фокус не теряется при выборе и при обновлении занятости.

export interface SeatListOptions {
    session: PublicSession;
    messages: Messages;
    labelFor: (seat: PublicSeat, state: SeatState) => string;
    onChoose: (seatId: number) => void;
}

export interface SeatList {
    element: HTMLElement;
    update(seats: PublicSeat[], selected: number[]): void;
}

const MARK_BY_STATE: Record<SeatState, string> = { available: '', taken: '×', selected: '✓' };

const rowHeading = (row: SeatRow, messages: Messages): string => fill(
    row.sectionLabel ? messages.rowHeadingWithSection : messages.rowHeading,
    { section: row.sectionLabel, row: row.rowLabel },
);

const applyState = (button: HTMLButtonElement, seat: PublicSeat, state: SeatState, label: string) => {
    button.className = `seat-chip seat-chip--${state} ${button.dataset.slot}`;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(state === 'selected'));
    // Занятое место выключено и выпадает из порядка Tab: путь по списку короче.
    button.disabled = state === 'taken';
    button.replaceChildren(seat.seatLabel, h('span', { class: 'seat-chip__mark', attrs: { 'aria-hidden': 'true' } }, MARK_BY_STATE[state]));
};

export const createSeatList = ({ session, messages, labelFor, onChoose }: SeatListOptions): SeatList => {
    const slotByCategory = new Map(session.categories.map((category) => [category.id, colorSlotClass(category.colorSlot)]));
    const buttons = new Map<number, HTMLButtonElement>();
    const renderSeat = (seat: PublicSeat): HTMLElement => {
        const button = h('button', { attrs: { type: 'button', 'data-slot': slotByCategory.get(seat.categoryId) ?? 'slot-1' }, onClick: () => onChoose(seat.id) });
        buttons.set(seat.id, button);
        return h('li', {}, button);
    };
    const renderRow = (row: SeatRow): HTMLElement => h(
        'section',
        { class: 'seat-row' },
        h('h3', { class: 'seat-row__heading' }, rowHeading(row, messages)),
        h('ul', { class: 'seat-row__seats' }, ...row.seats.map(renderSeat)),
    );

    return {
        element: h('div', { class: 'seat-list' }, ...groupSeatsByRow(session.seats).map(renderRow)),
        update: (seats, selected) => seats.forEach((seat) => {
            const button = buttons.get(seat.id);
            const state = seatStateOf(seat, selected);
            if (button) applyState(button, seat, state, labelFor(seat, state));
        }),
    };
};
