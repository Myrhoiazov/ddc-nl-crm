import type { ScreenContext } from '../context';
import { h, routeLink } from '../dom';
import { formatPrice, formatSessionDate, formatSessionTime } from '../format';
import { colorSlotClass } from '../map/seat-map';
import type { PublicCategory, PublicSession } from '../types';

// Статичные части экрана сеанса: шапка и легенда. От выбора мест они не зависят.

export const renderSessionHeader = (session: PublicSession, context: ScreenContext): HTMLElement => h(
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

const renderCategory = (category: PublicCategory, session: PublicSession, context: ScreenContext): HTMLElement => {
    const price = category.priceCents === null ? null : formatPrice(category.priceCents, session.currency, context.locale);
    return h(
        'li',
        { class: 'legend__item' },
        h('span', { class: `legend__swatch ${colorSlotClass(category.colorSlot)}`, attrs: { 'aria-hidden': 'true' } }),
        h('span', {}, category.name),
        price && h('strong', {}, price),
    );
};

const renderMark = (modifier: string, symbol: string, text: string): HTMLElement => h(
    'li',
    { class: 'legend__item' },
    h('span', { class: `legend__swatch legend__swatch--${modifier}`, attrs: { 'aria-hidden': 'true' } }, symbol),
    h('span', {}, text),
);

export const renderLegend = (session: PublicSession, context: ScreenContext): HTMLElement => h(
    'ul',
    { class: 'legend', attrs: { 'aria-label': context.messages.legendHeading } },
    ...session.categories.map((category) => renderCategory(category, session, context)),
    renderMark('selected', '✓', context.messages.legendSelected),
    renderMark('taken', '×', context.messages.legendTaken),
);

export type ViewMode = 'map' | 'list';

export interface ViewSwitch {
    element: HTMLElement;
    show(mode: ViewMode): void;
}

// Переключатель «схема / список» прячет одну из панелей; выбор мест живёт отдельно и не теряется.
// mapOnly — то, что имеет смысл только рядом со схемой (кнопки зума): в режиме списка оно скрыто.
export const createViewSwitch = (
    context: ScreenContext,
    panels: Record<ViewMode, HTMLElement>,
    mapOnly: HTMLElement[] = [],
): ViewSwitch => {
    const { messages } = context;
    const buttons = {} as Record<ViewMode, HTMLButtonElement>;
    const show = (mode: ViewMode) => {
        (Object.keys(panels) as ViewMode[]).forEach((name) => {
            panels[name].hidden = name !== mode;
            buttons[name].setAttribute('aria-pressed', String(name === mode));
        });
        mapOnly.forEach((element) => { element.hidden = mode !== 'map'; });
    };
    const button = (mode: ViewMode, label: string) => {
        buttons[mode] = h('button', { class: 'view-switch__button', attrs: { type: 'button' }, onClick: () => show(mode) }, label);
        return buttons[mode];
    };
    const element = h(
        'div',
        { class: 'view-switch', attrs: { role: 'group', 'aria-label': messages.viewSwitchLabel } },
        button('map', messages.viewMap),
        button('list', messages.viewList),
    );
    show('map');
    return { element, show };
};
