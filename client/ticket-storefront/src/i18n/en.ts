import type { Messages } from './nl';

export const en: Messages = {
    documentTitle: 'Tickets',
    loading: 'Loading…',
    retry: 'Try again',
    errorTitle: 'Something went wrong',
    errorNetwork: 'Check your connection and try again.',
    errorBusy: 'It is very busy right now. Please try again in a minute.',
    eventMissingTitle: 'Event not found',
    eventMissingText: 'This event does not exist or ticket sales have not started yet.',
    salesUnavailableTitle: 'Ticket sales are unavailable',
    salesUnavailableText: 'Please try again later.',
    sessionsHeading: 'Performances',
    doorsOpen: 'Doors open at {time}',
    priceFrom: 'From {price}',
    soldOut: 'Sold out',
    salesClosed: 'Sales closed',
    seatsLeft: { one: '{count} seat left', other: '{count} seats left' },
};
