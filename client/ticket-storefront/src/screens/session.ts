import { fetchSession } from '../api';
import type { ScreenContext } from '../context';
import { h, replaceContent, routeLink } from '../dom';
import { fill, formatPrice, formatSessionDate, formatSessionTime, pluralize } from '../format';
import { attachGestures } from '../map/gestures';
import { seatAccessibleLabel, seatName, type LabelContext } from '../map/labels';
import { startPolling, type PollOutcome } from '../map/polling';
import {
    colorSlotClass, createSeatMap, resolveGeometry, seatIdFromEvent, type MapGeometry, type SeatMap,
} from '../map/seat-map';
import { reconcileSelection, selectionTotalCents, toggleSeat } from '../map/selection';
import { fitView, viewCenter, zoomAt, ZOOM_STEP, type View } from '../map/viewport';
import type { PublicCategory, PublicSeat, PublicSession } from '../types';
import { describeFailure, renderFailure, renderLoading } from './state';

// Экран сеанса: карта зала, легенда категорий, выбор мест и периодическое обновление занятости.

interface SessionState {
    session: PublicSession;
    selected: number[];
    view: View;
}

interface SessionScreen {
    context: ScreenContext;
    state: SessionState;
    geometry: MapGeometry;
    map: SeatMap;
    notice: HTMLElement;
    summary: HTMLElement;
}

const labelContext = (screen: Pick<SessionScreen, 'context' | 'state'>): LabelContext => ({
    locale: screen.context.locale, messages: screen.context.messages, session: screen.state.session,
});

const seatNames = (seatIds: number[], screen: SessionScreen): string => screen.state.session.seats
    .filter((seat) => seatIds.includes(seat.id))
    .map((seat) => seatName(seat, screen.context.messages))
    .join('; ');

const setView = (screen: SessionScreen, view: View) => {
    screen.state.view = view;
    screen.map.setView(view);
};

const renderSelectedSeat = (seat: PublicSeat, screen: SessionScreen): HTMLElement => {
    const name = seatName(seat, screen.context.messages);
    return h('li', { class: 'selection__seat' }, name, h(
        'button',
        {
            class: 'selection__remove',
            attrs: { type: 'button', 'aria-label': fill(screen.context.messages.removeSeat, { seat: name }) },
            onClick: () => chooseSeat(screen, seat.id),
        },
        '×',
    ));
};

const renderSummary = (screen: SessionScreen) => {
    const { messages, locale } = screen.context;
    const { session, selected } = screen.state;
    if (selected.length === 0) {
        replaceContent(screen.summary, h('p', { class: 'selection__empty' }, messages.selectionEmpty));
        return;
    }
    const total = formatPrice(selectionTotalCents(selected, session), session.currency, locale);
    const seats = session.seats.filter((seat) => selected.includes(seat.id));
    replaceContent(
        screen.summary,
        h('ul', { class: 'selection__seats' }, ...seats.map((seat) => renderSelectedSeat(seat, screen))),
        h(
            'p',
            { class: 'selection__total' },
            h('span', {}, pluralize(selected.length, messages.selectionCount, locale)),
            h('strong', {}, fill(messages.selectionTotal, { price: total })),
        ),
    );
};

const refreshView = (screen: SessionScreen) => {
    screen.map.update(screen.state.session.seats, screen.state.selected);
    renderSummary(screen);
};

const NOTICE_BY_OUTCOME = {
    added: null,
    removed: null,
    taken: null,
    limit: (screen: SessionScreen) => pluralize(
        screen.state.session.maxSeatsPerOrder, screen.context.messages.limitReached, screen.context.locale,
    ),
};

function chooseSeat(screen: SessionScreen, seatId: number) {
    const { session, selected } = screen.state;
    const seat = session.seats.find((item) => item.id === seatId);
    if (!seat || !session.salesOpen) return;
    const result = toggleSeat(selected, seat, session.maxSeatsPerOrder);
    screen.state.selected = result.selected;
    screen.notice.textContent = NOTICE_BY_OUTCOME[result.outcome]?.(screen) ?? '';
    refreshView(screen);
}

// Места, занятые другим покупателем, снимаются с выбора с объяснением.
const applyFreshSession = (screen: SessionScreen, fresh: PublicSession) => {
    const { selected, lostSeatIds } = reconcileSelection(screen.state.selected, fresh.seats);
    const lostNames = seatNames(lostSeatIds, screen);
    screen.state.session = fresh;
    screen.state.selected = selected;
    if (lostSeatIds.length > 0) screen.notice.textContent = fill(screen.context.messages.seatsLost, { seats: lostNames });
    refreshView(screen);
};

const pollSession = async (screen: SessionScreen): Promise<PollOutcome> => {
    try {
        const fresh = await fetchSession(screen.state.session.id);
        if (screen.context.scope.alive) applyFreshSession(screen, fresh);
        return 'ok';
    } catch {
        return 'failed';
    }
};

const renderLegendItem = (category: PublicCategory, screen: SessionScreen): HTMLElement => {
    const { session } = screen.state;
    const price = category.priceCents === null ? null : formatPrice(category.priceCents, session.currency, screen.context.locale);
    return h(
        'li',
        { class: 'legend__item' },
        h('span', { class: `legend__swatch ${colorSlotClass(category.colorSlot)}`, attrs: { 'aria-hidden': 'true' } }),
        h('span', {}, category.name),
        price && h('strong', {}, price),
    );
};

const renderLegend = (screen: SessionScreen): HTMLElement => {
    const { messages } = screen.context;
    const mark = (modifier: string, symbol: string, text: string) => h(
        'li',
        { class: 'legend__item' },
        h('span', { class: `legend__swatch legend__swatch--${modifier}`, attrs: { 'aria-hidden': 'true' } }, symbol),
        h('span', {}, text),
    );
    return h(
        'ul',
        { class: 'legend', attrs: { 'aria-label': messages.legendHeading } },
        ...screen.state.session.categories.map((category) => renderLegendItem(category, screen)),
        mark('selected', '✓', messages.legendSelected),
        mark('taken', '×', messages.legendTaken),
    );
};

const renderZoomControls = (screen: SessionScreen): HTMLElement => {
    const { messages } = screen.context;
    const zoom = (factor: number) => () => setView(
        screen, zoomAt(screen.state.view, screen.geometry, factor, viewCenter(screen.state.view)),
    );
    const control = (symbol: string, label: string, onClick: () => void) => h(
        'button', { class: 'button button--icon', attrs: { type: 'button', 'aria-label': label, title: label }, onClick }, symbol,
    );
    return h(
        'div',
        { class: 'map-toolbar' },
        control('+', messages.zoomIn, zoom(ZOOM_STEP)),
        control('−', messages.zoomOut, zoom(1 / ZOOM_STEP)),
        control('⤢', messages.zoomReset, () => setView(screen, fitView(screen.geometry))),
    );
};

const renderHeader = (session: PublicSession, context: ScreenContext): HTMLElement => h(
    'header',
    { class: 'session-header' },
    routeLink(context.links.event(), context.navigate, { class: 'back-link' }, `← ${context.messages.backToEvent}`),
    h('h1', { class: 'event__title' }, session.eventTitle),
    h(
        'p',
        { class: 'session-header__when' },
        `${formatSessionDate(session.startsAt, context.locale)}, ${formatSessionTime(session.startsAt, context.locale)}`,
    ),
    h('p', { class: 'session__venue' }, [session.venue.name, session.venue.city].filter(Boolean).join(', ')),
);

const buildScreen = (session: PublicSession, context: ScreenContext): SessionScreen => {
    const geometry = resolveGeometry(session);
    const state: SessionState = { session, selected: [], view: fitView(geometry) };
    const map = createSeatMap({
        session,
        geometry,
        mapLabel: context.messages.mapLabel,
        labelFor: (seat, seatState) => seatAccessibleLabel(seat, seatState, labelContext({ context, state })),
    });
    return {
        context, state, geometry, map,
        notice: h('p', { class: 'notice', attrs: { role: 'status', 'aria-live': 'polite' } }),
        summary: h('section', { class: 'selection' }),
    };
};

const connectMap = (screen: SessionScreen) => {
    const gestures = attachGestures({
        element: screen.map.element,
        canvas: screen.geometry,
        getView: () => screen.state.view,
        setView: (view) => setView(screen, view),
    });
    screen.map.element.addEventListener('click', (event) => {
        const seatId = seatIdFromEvent(event);
        if (seatId !== null && !gestures.wasDragged()) chooseSeat(screen, seatId);
    });
    const poller = startPolling({ poll: () => pollSession(screen), isHidden: () => document.hidden });
    screen.context.scope.onDispose(() => {
        gestures.detach();
        poller.stop();
    });
};

export const showSession = (container: HTMLElement, context: ScreenContext, session: PublicSession): SessionScreen => {
    const screen = buildScreen(session, context);
    const { messages } = context;
    if (!session.salesOpen) screen.notice.textContent = messages.sessionSalesClosed;
    replaceContent(
        container,
        renderHeader(session, context),
        renderLegend(screen),
        h('div', { class: 'map-bar' }, h('p', { class: 'map-hint' }, messages.mapHint), renderZoomControls(screen)),
        h('div', { class: 'map-frame' }, screen.map.element),
        screen.notice,
        screen.summary,
    );
    refreshView(screen);
    connectMap(screen);
    return screen;
};

export const renderSessionScreen = async (container: HTMLElement, context: ScreenContext, sessionId: number): Promise<void> => {
    renderLoading(container, context);
    try {
        const session = await fetchSession(sessionId);
        if (context.scope.alive) showSession(container, context, session);
    } catch (error) {
        if (!context.scope.alive) return;
        const missing = { title: context.messages.sessionMissingTitle, text: context.messages.sessionMissingText };
        const retry = () => { void renderSessionScreen(container, context, sessionId); };
        renderFailure(container, context, describeFailure(error, context.messages, missing), retry);
    }
};
