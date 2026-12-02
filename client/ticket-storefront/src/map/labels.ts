import { fill, formatPrice } from '../format';
import type { Messages } from '../i18n';
import type { Locale, PublicCategory, PublicSeat, PublicSession } from '../types';

// Подписи мест: статус читается словами, а не только цветом.

export type SeatState = 'available' | 'taken' | 'selected';

export const seatStateOf = (seat: PublicSeat, selected: number[]): SeatState => {
    if (selected.includes(seat.id)) return 'selected';
    return seat.status === 'AVAILABLE' ? 'available' : 'taken';
};

export const seatName = (seat: PublicSeat, messages: Messages): string => {
    const values = { section: seat.sectionLabel, row: seat.rowLabel, seat: seat.seatLabel };
    return fill(seat.sectionLabel ? messages.seatNameWithSection : messages.seatName, values);
};

export const seatStateText = (state: SeatState, messages: Messages): string => (
    { available: messages.seatAvailable, taken: messages.seatTaken, selected: messages.seatSelected }[state]
);

export interface LabelContext {
    locale: Locale;
    messages: Messages;
    session: PublicSession;
}

const priceText = (category: PublicCategory | undefined, context: LabelContext): string | null => (
    category && category.priceCents !== null ? formatPrice(category.priceCents, context.session.currency, context.locale) : null
);

// «Ряд 3, место 7, VIP, € 45,00, свободно» — полная метка для экранного диктора.
export const seatAccessibleLabel = (seat: PublicSeat, state: SeatState, context: LabelContext): string => {
    const category = context.session.categories.find((item) => item.id === seat.categoryId);
    return [seatName(seat, context.messages), category?.name, priceText(category, context), seatStateText(state, context.messages)]
        .filter(Boolean)
        .join(', ');
};
