import { ApiError } from './api';
import { createScope, type DisposableScope, type NavigateOptions, type ScreenContext } from './context';
import { messagesFor } from './i18n';
import { formatHoldRef, parseHoldRef } from './cart/hold-ref';
import { buildStorefrontQuery, isDarkTheme, readStorefrontParams, type StorefrontParams } from './params';
import { renderCartScreen } from './screens/cart';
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

let pendingNotice: string | null = null;

const takeNotice = (): string | null => {
    const notice = pendingNotice;
    pendingNotice = null;
    return notice;
};

const navigate = (url: string, options: NavigateOptions = {}) => {
    if (options.replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    pendingNotice = options.notice ?? null;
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
        cart: (sessionId, hold) => `${buildStorefrontQuery(params, sessionId, 'cart')}${formatHoldRef(hold)}`,
    },
    navigate,
    takeNotice,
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

    if (params.sessionId !== null && params.step === 'cart') {
        void renderCartScreen(app, context, { sessionId: params.sessionId, holdRef: parseHoldRef(window.location.hash) });
    } else if (params.sessionId !== null) {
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
