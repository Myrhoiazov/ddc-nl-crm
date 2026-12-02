import { ApiError } from './api';
import { createScope, type DisposableScope, type ScreenContext } from './context';
import { messagesFor } from './i18n';
import { buildStorefrontQuery, isDarkTheme, readStorefrontParams, type StorefrontParams } from './params';
import { renderEventScreen } from './screens/event';
import { renderSessionScreen } from './screens/session';
import { describeFailure, renderFailure } from './screens/state';

const DARK_THEME_CLASS = 'app_dark_theme';
const HTTP_NOT_FOUND = 404;

const app = document.getElementById('app');
let scope: DisposableScope | null = null;

// При первой загрузке фокус не трогаем: витрина встроена в чужую страницу. После перехода внутри
// витрины он ставится на заголовок нового экрана, иначе клавиатура и диктор остаются в пустоте.
let focusNextScreen = false;

const focusHeading = (container: HTMLElement) => {
    const heading = container.querySelector('h1');
    if (!focusNextScreen || !heading) return;
    focusNextScreen = false;
    heading.setAttribute('tabindex', '-1');
    heading.focus();
};

const navigate = (url: string) => {
    window.history.pushState(null, '', url);
    focusNextScreen = true;
    showCurrentScreen();
    window.scrollTo(0, 0);
};

const createContext = (params: StorefrontParams, screenScope: DisposableScope): ScreenContext => ({
    locale: params.locale,
    messages: messagesFor(params.locale),
    links: {
        event: () => buildStorefrontQuery(params, null),
        session: (sessionId) => buildStorefrontQuery(params, sessionId),
    },
    navigate,
    onShown: focusHeading,
    scope: screenScope,
});

const applyDocumentSettings = (params: StorefrontParams, context: ScreenContext) => {
    document.documentElement.lang = params.locale;
    document.title = context.messages.documentTitle;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.classList.toggle(DARK_THEME_CLASS, isDarkTheme(params.theme, prefersDark));
};

function showCurrentScreen() {
    if (!app) return;
    scope?.dispose();
    scope = createScope();
    const params = readStorefrontParams(window.location.search);
    const context = createContext(params, scope);
    applyDocumentSettings(params, context);

    if (params.sessionId !== null) {
        void renderSessionScreen(app, context, params.sessionId);
    } else if (params.eventSlug) {
        void renderEventScreen(app, context, params.eventSlug);
    } else {
        // Без корректного slug запрос не отправляется: ответ был бы тем же «не найдено».
        renderFailure(app, context, describeFailure(new ApiError(HTTP_NOT_FOUND), context.messages), () => {});
    }
}

window.addEventListener('popstate', showCurrentScreen);
showCurrentScreen();
