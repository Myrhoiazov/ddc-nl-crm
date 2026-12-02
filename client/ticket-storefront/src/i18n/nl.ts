import type { PluralForms } from '../format';

// Нидерландский словарь — эталон: его форма задаёт тип Messages для остальных языков.
export const nl = {
    documentTitle: 'Tickets',
    loading: 'Laden…',
    retry: 'Opnieuw proberen',
    errorTitle: 'Er ging iets mis',
    errorNetwork: 'Controleer je verbinding en probeer het opnieuw.',
    errorBusy: 'Het is erg druk. Probeer het over een minuut opnieuw.',
    eventMissingTitle: 'Evenement niet gevonden',
    eventMissingText: 'Dit evenement bestaat niet of de kaartverkoop is nog niet gestart.',
    salesUnavailableTitle: 'Kaartverkoop is niet beschikbaar',
    salesUnavailableText: 'Probeer het later opnieuw.',
    sessionsHeading: 'Voorstellingen',
    doorsOpen: 'Deuren open om {time}',
    priceFrom: 'Vanaf {price}',
    soldOut: 'Uitverkocht',
    salesClosed: 'Verkoop gesloten',
    seatsLeft: { one: 'Nog {count} plaats', other: 'Nog {count} plaatsen' } as PluralForms,
};

export type Messages = typeof nl;
