import { ApiError } from '../api';
import { createTestContext, mockFetch } from '../context.testHelpers';
import type { PublicEvent, PublicEventSession } from '../types';
import { availabilityLabel, buildEventView, renderEventScreen } from './event';
import { describeFailure } from './state';

let context = createTestContext('en');

beforeEach(() => { context = createTestContext('en'); });

const session = (overrides: Partial<PublicEventSession> = {}): PublicEventSession => ({
    id: 7,
    startsAt: '2027-03-20T18:00:00.000Z',
    doorsAt: '2027-03-20T17:15:00.000Z',
    venue: { name: 'Theater', address: null, city: 'Amsterdam' },
    salesOpen: true,
    currency: 'EUR',
    minPriceCents: 2500,
    availableSeats: 12,
    ...overrides,
});

const event = (overrides: Partial<PublicEvent> = {}): PublicEvent => ({
    slug: 'spring-gala-1a2b3c4d',
    title: 'Spring Gala',
    description: 'An evening of dance.',
    posterUrl: null,
    sessions: [session()],
    ...overrides,
});

test('the event page shows title, venue, venue-local time, price and free seats', () => {
    const view = buildEventView(event(), context);

    expect(view.querySelector('h1')?.textContent).toBe('Spring Gala');
    expect(view.querySelector('.session__venue')?.textContent).toBe('Theater, Amsterdam');
    expect(view.querySelector('.session__time')?.textContent).toBe('19:00');
    expect(view.querySelector('.session__doors')?.textContent).toBe('Doors open at 18:15');
    expect(view.querySelector('.session__price')?.textContent).toBe('From €25.00');
    expect(view.querySelector('.badge')?.textContent).toBe('12 seats left');
});

test('only a bookable session links to its seating plan', () => {
    const view = buildEventView(event({ sessions: [session(), session({ id: 8, availableSeats: 0 })] }), context);
    const links = [...view.querySelectorAll('a')];

    expect(links.map((link) => link.getAttribute('href'))).toEqual(['?event=spring-gala&session=7']);
    links[0].click();
    expect(context.navigate).toHaveBeenCalledWith('?event=spring-gala&session=7');
});

test('availability distinguishes sold out from closed sales', () => {
    expect(availabilityLabel(session({ availableSeats: 0 }), context)).toBe('Sold out');
    expect(availabilityLabel(session({ salesOpen: false }), context)).toBe('Sales closed');
    expect(availabilityLabel(session({ availableSeats: 1 }), context)).toBe('1 seat left');
});

test('event text is rendered as text and a non-https poster is dropped', () => {
    const view = buildEventView(event({
        title: '<img src=x onerror=alert(1)>',
        description: '<script>alert(1)</script>',
        posterUrl: 'javascript:alert(1)',
    }), context);

    expect(view.querySelector('img')).toBeNull();
    expect(view.querySelector('script')).toBeNull();
    expect(view.querySelector('h1')?.textContent).toBe('<img src=x onerror=alert(1)>');

    const withPoster = buildEventView(event({ posterUrl: 'https://cdn.example/poster.jpg' }), context);
    expect(withPoster.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/poster.jpg');
});

test('the screen loads the event by slug from the public API', async () => {
    const fetchMock = mockFetch(200, event());
    const container = document.createElement('main');

    await renderEventScreen(container, context, 'spring-gala-1a2b3c4d');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ticketing/public/events/spring-gala-1a2b3c4d');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'omit' });
    expect(container.querySelector('h1')?.textContent).toBe('Spring Gala');
});

test('a missing event explains itself without a retry button', async () => {
    mockFetch(404, { message: 'Event not found' });
    const container = document.createElement('main');

    await renderEventScreen(container, context, 'no-such-event');

    expect(container.querySelector('[role="alert"] h1')?.textContent).toBe('Event not found');
    expect(container.querySelector('button')).toBeNull();
});

test('a temporary failure offers a retry that reloads the event', async () => {
    mockFetch(503, {});
    const container = document.createElement('main');
    await renderEventScreen(container, context, 'spring-gala-1a2b3c4d');
    expect(container.querySelector('h1')?.textContent).toBe('Ticket sales are unavailable');

    mockFetch(200, event());
    container.querySelector('button')?.click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(container.querySelector('h1')?.textContent).toBe('Spring Gala');
});

test('failures map to buyer-facing text', () => {
    expect(describeFailure(new ApiError(429), context.messages)).toMatchObject({ canRetry: true, text: context.messages.errorBusy });
    expect(describeFailure(new TypeError('Failed to fetch'), context.messages)).toMatchObject({
        canRetry: true, text: context.messages.errorNetwork,
    });
});
