import type { Messages } from './nl';

export const uk: Messages = {
    documentTitle: 'Квитки',
    loading: 'Завантаження…',
    retry: 'Спробувати знову',
    errorTitle: 'Щось пішло не так',
    errorNetwork: 'Перевірте з’єднання і спробуйте знову.',
    errorBusy: 'Зараз дуже багато запитів. Спробуйте за хвилину.',
    eventMissingTitle: 'Подію не знайдено',
    eventMissingText: 'Такої події немає або продаж квитків ще не розпочався.',
    salesUnavailableTitle: 'Продаж квитків недоступний',
    salesUnavailableText: 'Спробуйте пізніше.',
    sessionsHeading: 'Сеанси',
    doorsOpen: 'Вхід з {time}',
    priceFrom: 'Від {price}',
    soldOut: 'Квитки розпродано',
    salesClosed: 'Продаж закрито',
    seatsLeft: {
        one: 'Залишилось {count} місце', few: 'Залишилось {count} місця', many: 'Залишилось {count} місць', other: 'Залишилось {count} місця',
    },
};
