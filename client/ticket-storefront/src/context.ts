import type { Messages } from './i18n';
import type { Locale } from './types';

// Адреса экранов витрины: язык и тема сохраняются при переходах.
export interface StorefrontLinks {
    event(): string;
    session(sessionId: number): string;
}

// Жизнь одного показа экрана. После перехода экран не должен трогать страницу и держать таймеры.
export interface ScreenScope {
    readonly alive: boolean;
    onDispose(dispose: () => void): void;
}

// Что нужно каждому экрану: язык покупателя, словарь, навигация.
export interface ScreenContext {
    locale: Locale;
    messages: Messages;
    links: StorefrontLinks;
    navigate(url: string): void;
    // Экран сообщает, что его содержимое на странице: после перехода фокус уходит на заголовок.
    onShown(container: HTMLElement): void;
    scope: ScreenScope;
}

export interface DisposableScope extends ScreenScope {
    dispose(): void;
}

export const createScope = (): DisposableScope => {
    const disposers: (() => void)[] = [];
    let alive = true;
    return {
        get alive() { return alive; },
        onDispose: (dispose) => { disposers.push(dispose); },
        dispose: () => {
            alive = false;
            disposers.splice(0).forEach((dispose) => dispose());
        },
    };
};
