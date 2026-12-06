import { createHold, fetchConfig, fetchSession, releaseHold } from '../api';
import { describeHoldFailure } from '../cart/hold-outcome';
import type { HoldRef } from '../cart/hold-ref';
import { crossedMark, formatCountdown, remainingSeconds } from '../cart/timer';
import { createCheckoutForm } from '../checkout/form';
import type { ScreenContext } from '../context';
import { h, replaceContent } from '../dom';
import { fill, formatPrice, formatSessionDate, formatSessionTime, pluralize } from '../format';
import { seatName } from '../map/labels';
import { selectionTotalCents } from '../map/selection';
import type { PublicSeat, PublicSession, SeatHold, StorefrontConfig } from '../types';
import { describeFailure, renderFailure, renderLoading } from './state';

// Корзина: места удержаны за покупателем, идёт таймер. Экран всегда восстанавливается из
// ссылки на удержание в адресе — после перезагрузки фрейма покупатель получает те же места.

export interface CartParams {
    sessionId: number;
    holdRef: HoldRef | null;
}

interface Cart {
    session: PublicSession;
    hold: SeatHold;
    config: StorefrontConfig;
}

const TICK_MS = 1000;

// Удержания больше нет: покупатель возвращается к карте с объяснением, «назад» сюда не ведёт.
const returnToSeats = (context: ScreenContext, sessionId: number) => {
    context.navigate(context.links.session(sessionId), { notice: context.messages.holdExpired, replace: true });
};

const renderSeatLine = (seat: PublicSeat, cart: Cart, context: ScreenContext): HTMLElement => {
    const category = cart.session.categories.find((item) => item.id === seat.categoryId);
    const price = category?.priceCents ?? null;
    return h(
        'li',
        { class: 'cart__line' },
        h('span', {}, seatName(seat, context.messages)),
        h('span', { class: 'cart__category' }, category?.name ?? ''),
        price !== null && h('strong', {}, formatPrice(price, cart.session.currency, context.locale)),
    );
};

const sumLine = (label: string, value: string, total = false): HTMLElement => h(
    'p', { class: total ? 'order__sum order__sum--total' : 'order__sum' }, h('span', {}, label), h('strong', {}, value),
);

// Сбор за заказ виден до оформления: в заказе покупателя не должна ждать другая сумма.
const renderTotals = (cart: Cart, context: ScreenContext): HTMLElement => {
    const { messages, locale } = context;
    const subtotal = selectionTotalCents(cart.hold.seatIds, cart.session);
    const fee = cart.config.feeCents;
    const money = (cents: number) => formatPrice(cents, cart.session.currency, locale);
    return h(
        'div',
        { class: 'order__totals' },
        fee > 0 && sumLine(messages.orderSubtotal, money(subtotal)),
        fee > 0 && sumLine(messages.orderFee, money(fee)),
        sumLine(messages.orderTotal, money(subtotal + fee), true),
    );
};

const renderSeats = (cart: Cart, context: ScreenContext): HTMLElement => {
    const seats = cart.session.seats.filter((seat) => cart.hold.seatIds.includes(seat.id));
    return h(
        'section',
        { class: 'cart' },
        h('h2', { class: 'cart__heading' }, context.messages.cartHeading),
        h('ul', { class: 'cart__lines' }, ...seats.map((seat) => renderSeatLine(seat, cart, context))),
        renderTotals(cart, context),
    );
};

const renderHeader = ({ session }: Cart, context: ScreenContext): HTMLElement => h(
    'header',
    { class: 'session-header' },
    h('h1', { class: 'event__title' }, session.eventTitle),
    h(
        'p',
        { class: 'session-header__when' },
        `${formatSessionDate(session.startsAt, context.locale)}, ${formatSessionTime(session.startsAt, context.locale)}`,
    ),
    h('p', { class: 'session__venue' }, [session.venue.name, session.venue.city].filter(Boolean).join(', ')),
);

const announcementFor = (mark: number, context: ScreenContext): string => (
    mark >= 60
        ? pluralize(mark / 60, context.messages.timerMinutesLeft, context.locale)
        : fill(context.messages.timerSecondsLeft, { count: String(mark) })
);

interface Countdown {
    display: HTMLElement;
    announcer: HTMLElement;
    onExpire: () => void;
}

// Остаток пересчитывается от срока сервера на каждом тике; диктору он объявляется по отметкам.
const startCountdown = (cart: Cart, context: ScreenContext, { display, announcer, onExpire }: Countdown) => {
    let previous = remainingSeconds(cart.hold, Date.now());
    const tick = () => {
        const current = remainingSeconds(cart.hold, Date.now());
        const mark = crossedMark(previous, current);
        previous = current;
        display.textContent = formatCountdown(current);
        if (mark !== null) announcer.textContent = announcementFor(mark, context);
        if (current === 0) onExpire();
    };
    tick();
    // Первый же пересчёт мог увести с экрана (удержание уже истекло): таймер тогда не заводится.
    if (!context.scope.alive) return;
    const timer = setInterval(tick, TICK_MS);
    context.scope.onDispose(() => clearInterval(timer));
};

export const showCart = (container: HTMLElement, context: ScreenContext, cart: Cart) => {
    const { messages } = context;
    // settled — удержание уже освобождено или истекло, уход с экрана отпускать его не должен.
    let settled = false;
    const leave = (action: () => void) => {
        settled = true;
        action();
    };
    const cancel = h('button', { class: 'button button--secondary', attrs: { type: 'button' } }, messages.cartCancel);
    cancel.addEventListener('click', async () => {
        // Пока заказ оформляется, отказ не принимается: иначе созданный заказ остался бы без экрана.
        if (form.isSubmitting()) return;
        cancel.disabled = true;
        // Истёкшее или уже снятое удержание сервер считает освобождённым: ошибку показывать незачем.
        await releaseHold(cart.hold.holdToken).catch(() => undefined);
        if (context.scope.alive) leave(() => context.navigate(context.links.session(cart.session.id), { replace: true }));
    });
    const display = h('strong', { class: 'cart-timer__time', attrs: { role: 'timer' } });
    const announcer = h('p', { class: 'visually-hidden', attrs: { role: 'status' } });

    const form = createCheckoutForm({
        context,
        config: cart.config,
        holdToken: cart.hold.holdToken,
        refundPolicyUrl: cart.session.refundPolicyUrl ?? cart.config.refundPolicyUrl ?? null,
        // Заказ создан: удержание стало заказом, отпускать его при уходе с экрана нельзя.
        onOrdered: ({ orderToken }) => leave(() => context.navigate(context.links.order(orderToken), { replace: true })),
        onHoldGone: () => leave(() => returnToSeats(context, cart.session.id)),
    });

    replaceContent(
        container,
        renderHeader(cart, context),
        h('p', { class: 'cart-timer' }, h('span', {}, messages.cartTimer), display),
        renderSeats(cart, context),
        form.element,
        cancel,
        announcer,
    );
    // Таймер дошёл до нуля во время оформления: решает ответ сервера. Он либо создаст заказ,
    // либо сообщит, что удержание истекло, — тогда форма сама вернёт покупателя к карте.
    const expire = () => {
        if (settled || form.isSubmitting()) return;
        leave(() => returnToSeats(context, cart.session.id));
    };
    startCountdown(cart, context, { display, announcer, onExpire: expire });
    // Уход кнопкой «назад» — отказ от мест: иначе покупатель увидел бы их занятыми на карте.
    context.scope.onDispose(() => { if (!settled) void releaseHold(cart.hold.holdToken).catch(() => undefined); });
    context.onShown(container);
};

const HOLD_IS_GONE = ['ended', 'unavailable', 'closed'];

const showCartFailure = (container: HTMLElement, context: ScreenContext, failure: { params: CartParams; error: unknown }) => {
    const { params, error } = failure;
    if (HOLD_IS_GONE.includes(describeHoldFailure(error).kind)) {
        returnToSeats(context, params.sessionId);
        return;
    }
    const retry = () => { void renderCartScreen(container, context, params); };
    renderFailure(container, context, describeFailure(error, context.messages), retry);
};

export const renderCartScreen = async (container: HTMLElement, context: ScreenContext, params: CartParams): Promise<void> => {
    const { sessionId, holdRef } = params;
    if (!holdRef) {
        returnToSeats(context, sessionId);
        return;
    }
    renderLoading(container, context);
    try {
        const [session, hold, config] = await Promise.all([
            fetchSession(sessionId), createHold({ sessionId, ...holdRef }), fetchConfig(),
        ]);
        if (context.scope.alive) showCart(container, context, { session, hold, config });
        // Покупатель ушёл, пока корзина загружалась: подтверждённое удержание отпускается.
        else void releaseHold(hold.holdToken).catch(() => undefined);
    } catch (error) {
        if (context.scope.alive) showCartFailure(container, context, { params, error });
    }
};
