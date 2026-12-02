import type { Messages } from './nl';

export const ru: Messages = {
    documentTitle: 'Билеты',
    loading: 'Загрузка…',
    retry: 'Повторить',
    errorTitle: 'Что-то пошло не так',
    errorNetwork: 'Проверьте соединение и попробуйте снова.',
    errorBusy: 'Сейчас очень много запросов. Попробуйте через минуту.',
    eventMissingTitle: 'Событие не найдено',
    eventMissingText: 'Такого события нет или продажа билетов ещё не началась.',
    salesUnavailableTitle: 'Продажа билетов недоступна',
    salesUnavailableText: 'Попробуйте позже.',
    sessionsHeading: 'Сеансы',
    doorsOpen: 'Вход с {time}',
    priceFrom: 'От {price}',
    soldOut: 'Билеты распроданы',
    salesClosed: 'Продажа закрыта',
    seatsLeft: {
        one: 'Осталось {count} место', few: 'Осталось {count} места', many: 'Осталось {count} мест', other: 'Осталось {count} места',
    },
};
