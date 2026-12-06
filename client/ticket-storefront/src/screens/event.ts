import { fetchEvent } from '../api';
import type { ScreenContext } from '../context';
import { h, replaceContent, routeLink } from '../dom';
import { fill, formatPrice, formatSessionDate, formatSessionTime, pluralize } from '../format';
import type { PublicEvent, PublicEventSession, PublicVenue } from '../types';
import { describeFailure, renderFailure, renderLoading } from './state';

// Страница события: афиша, описание и список сеансов с ценой «от» и остатком мест.

const venueLine = (venue: PublicVenue): string => [venue.name, venue.address, venue.city].filter(Boolean).join(', ');

export const availabilityLabel = (session: PublicEventSession, context: ScreenContext): string => {
    if (!session.salesOpen) return context.messages.salesClosed;
    if (session.availableSeats === 0) return context.messages.soldOut;
    return pluralize(session.availableSeats, context.messages.seatsLeft, context.locale);
};

const isBookable = (session: PublicEventSession): boolean => session.salesOpen && session.availableSeats > 0;

const priceLabel = (session: PublicEventSession, context: ScreenContext): string | null => (
    session.minPriceCents === null
        ? null
        : fill(context.messages.priceFrom, { price: formatPrice(session.minPriceCents, session.currency, context.locale) })
);

const doorsLabel = (session: PublicEventSession, context: ScreenContext): string | null => (
    session.doorsAt ? fill(context.messages.doorsOpen, { time: formatSessionTime(session.doorsAt, context.locale) }) : null
);

const renderSession = (session: PublicEventSession, context: ScreenContext): HTMLElement => {
    const doors = doorsLabel(session, context);
    const price = priceLabel(session, context);
    return h(
        'li',
        { class: isBookable(session) ? 'session' : 'session session--closed' },
        h(
            'div',
            { class: 'session__when' },
            h('time', { class: 'session__date', attrs: { datetime: session.startsAt } }, formatSessionDate(session.startsAt, context.locale)),
            h('span', { class: 'session__time' }, formatSessionTime(session.startsAt, context.locale)),
        ),
        h('p', { class: 'session__venue' }, venueLine(session.venue)),
        doors && h('p', { class: 'session__doors' }, doors),
        h(
            'div',
            { class: 'session__offer' },
            price && h('span', { class: 'session__price' }, price),
            h('span', { class: isBookable(session) ? 'badge badge--open' : 'badge badge--closed' }, availabilityLabel(session, context)),
            isBookable(session) && routeLink(
                context.links.session(session.id), context.navigate, { class: 'button button--primary' }, context.messages.chooseSeats,
            ),
        ),
    );
};

// Афиша подставляется только с https: адрес задаёт персонал, но витрина открыта всем.
const renderPoster = (event: PublicEvent): HTMLElement | null => {
    if (!event.posterUrl?.startsWith('https://')) return null;
    return h('img', { class: 'event__poster', attrs: { src: event.posterUrl, alt: '', loading: 'lazy' } });
};

export const buildEventView = (event: PublicEvent, context: ScreenContext): HTMLElement => h(
    'article',
    { class: 'event' },
    renderPoster(event),
    h('h1', { class: 'event__title' }, event.title),
    event.description && h('p', { class: 'event__description' }, event.description),
    h('h2', { class: 'event__sessions-heading' }, context.messages.sessionsHeading),
    h('ul', { class: 'session-list' }, ...event.sessions.map((session) => renderSession(session, context))),
);

export const renderEventScreen = async (container: HTMLElement, context: ScreenContext, slug: string): Promise<void> => {
    renderLoading(container, context);
    try {
        const event = await fetchEvent(slug);
        if (!context.scope.alive) return;
        replaceContent(container, buildEventView(event, context));
        context.onShown(container);
    } catch (error) {
        if (!context.scope.alive) return;
        const retry = () => { void renderEventScreen(container, context, slug); };
        renderFailure(container, context, describeFailure(error, context.messages), retry);
    }
};
