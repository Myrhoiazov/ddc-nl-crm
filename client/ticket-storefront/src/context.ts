import type { Messages } from './i18n';
import type { HoldRef } from './cart/hold-ref';
import type { Locale } from './types';

// Адреса экранов витрины: язык и тема сохраняются при переходах.
export interface StorefrontLinks {
    event(): string;
    session(sessionId: number): string;
    cart(sessionId: number, hold: HoldRef): string;
    order(orderToken: string): string;
    pay(orderToken: string): string;
}

export interface NavigateOptions {
    // Объяснение, которое следующий экран покажет покупателю (например, «бронь истекла»).
    notice?: string;
    // Заменить запись истории: «назад» не должен возвращать на экран, которого больше нет.
    replace?: boolean;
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
    navigate(url: string, options?: NavigateOptions): void;
    takeNotice(): string | null;
    // Уход с витрины на внешнюю страницу (оплата) в том же окне.
    leaveTo(url: string): void;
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
        // Экран уже покинут: уборка выполняется сразу, а не откладывается на никогда.
        onDispose: (dispose) => (alive ? void disposers.push(dispose) : dispose()),
        dispose: () => {
            alive = false;
            disposers.splice(0).forEach((dispose) => dispose());
        },
    };
};
