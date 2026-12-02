import { ApiError } from './api';
import { createScope, type DisposableScope, type NavigateOptions, type ScreenContext } from './context';
import { messagesFor } from './i18n';
import { formatHoldRef, parseHoldRef } from './cart/hold-ref';
import { connectToHost } from './embed/frame';
import { buildStorefrontQuery, isDarkTheme, readStorefrontParams, type StorefrontParams } from './params';
import { formatOrderRef, recallLocale, resolveOrderToken } from './order/order-ref';
import { renderCartScreen } from './screens/cart';
import { renderOrderScreen, renderPayScreen } from './screens/order';
import { renderEventScreen } from './screens/event';
import { renderSessionScreen } from './screens/session';
import { describeFailure, renderFailure } from './screens/state';

const DARK_THEME_CLASS = 'app_dark_theme';
const HTTP_NOT_FOUND = 404;

const app = document.getElementById('app');
const embed = connectToHost();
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
    embed.screenChanged();
};

const createContext = (params: StorefrontParams, screenScope: DisposableScope): ScreenContext => ({
    locale: params.locale,
    messages: messagesFor(params.locale),
    links: {
        event: () => buildStorefrontQuery(params, null),
        session: (sessionId) => buildStorefrontQuery(params, sessionId),
        cart: (sessionId, hold) => `${buildStorefrontQuery(params, sessionId, 'cart')}${formatHoldRef(hold)}`,
        order: (orderToken) => `${buildStorefrontQuery(params, null, 'order')}${formatOrderRef(orderToken)}`,
        pay: (orderToken) => `${buildStorefrontQuery(params, null, 'pay')}${formatOrderRef(orderToken)}`,
    },
    navigate,
    takeNotice,
    leaveTo: (url) => window.location.replace(url),
    onShown: focusHeading,
    scope: screenScope,
});

const applyDocumentSettings = (params: StorefrontParams, context: ScreenContext) => {
    document.documentElement.lang = params.locale;
    document.title = context.messages.documentTitle;
    const hints = { systemPrefersDark: window.matchMedia('(prefers-color-scheme: dark)').matches, framed: window.parent !== window };
    document.documentElement.classList.toggle(DARK_THEME_CLASS, isDarkTheme(params.theme, hints));
};

// Токен заказа: из фрагмента адреса или из first-party хранилища. На странице верхнего уровня
// сохранённый токен сразу убирается из адресной строки, чтобы не остаться в истории и закладках.
const takeOrderToken = (): string | null => {
    const { token, canHideFromAddress } = resolveOrderToken({ hash: window.location.hash, isTopLevel: window.top === window.self });
    if (canHideFromAddress) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    return token;
};

// Экран выбирается по шагу и параметрам адреса; токены читаются из фрагмента.
const renderRoute = (container: HTMLElement, context: ScreenContext, params: StorefrontParams): Promise<void> | void => {
    const { step, sessionId, eventSlug } = params;
    if (step === 'order') return renderOrderScreen(container, context, takeOrderToken());
    if (step === 'pay') return renderPayScreen(container, context, takeOrderToken());
    if (sessionId !== null && step === 'cart') {
        return renderCartScreen(container, context, { sessionId, holdRef: parseHoldRef(window.location.hash) });
    }
    if (sessionId !== null) return renderSessionScreen(container, context, sessionId);
    if (eventSlug) return renderEventScreen(container, context, eventSlug);
    // Без корректного slug запрос не отправляется: ответ был бы тем же «не найдено».
    return renderFailure(container, context, describeFailure(new ApiError(HTTP_NOT_FOUND), context.messages), () => {});
};

function showCurrentScreen() {
    if (!app) return;
    scope?.dispose();
    scope = createScope();
    const params = readStorefrontParams(window.location.search, recallLocale());
    const context = createContext(params, scope);
    applyDocumentSettings(params, context);
    void renderRoute(app, context, params);
}

window.addEventListener('popstate', showCurrentScreen);
showCurrentScreen();
