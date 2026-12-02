import { ApiError } from './api';
import type { ScreenContext } from './context';
import { messagesFor } from './i18n';
import { isDarkTheme, readStorefrontParams } from './params';
import { renderEventScreen } from './screens/event';
import { describeFailure, renderFailure } from './screens/state';

const DARK_THEME_CLASS = 'app_dark_theme';
const HTTP_NOT_FOUND = 404;

const params = readStorefrontParams(window.location.search);
const context: ScreenContext = { locale: params.locale, messages: messagesFor(params.locale) };

document.documentElement.lang = params.locale;
document.title = context.messages.documentTitle;
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.classList.toggle(DARK_THEME_CLASS, isDarkTheme(params.theme, prefersDark));

const app = document.getElementById('app');

if (app && params.eventSlug) {
    void renderEventScreen(app, context, params.eventSlug);
} else if (app) {
    // Без корректного slug запрос не отправляется: ответ был бы тем же «не найдено».
    renderFailure(app, context, describeFailure(new ApiError(HTTP_NOT_FOUND), context.messages), () => {});
}
