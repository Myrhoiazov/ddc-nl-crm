import type { Locale } from '../types';

// Cloudflare Turnstile на оформлении заказа. Без site key (разработка) виджета нет вовсе.

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    reset(widgetId: string): void;
}

declare global {
    interface Window {
        turnstile?: TurnstileApi;
    }
}

export interface Captcha {
    required: boolean;
    element: HTMLElement | null;
    getToken(): string | null;
    // Токен одноразовый: после любой попытки оформить заказ нужен новый.
    reset(): void;
}

let scriptLoading: Promise<void> | null = null;

const loadScript = (): Promise<void> => {
    scriptLoading ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = SCRIPT_URL;
        script.async = true;
        script.addEventListener('load', () => resolve());
        script.addEventListener('error', () => {
            scriptLoading = null;
            reject(new Error('Turnstile failed to load'));
        });
        document.head.append(script);
    });
    return scriptLoading;
};

const NO_CAPTCHA: Captcha = { required: false, element: null, getToken: () => null, reset: () => {} };

export const createCaptcha = (siteKey: string | null, locale: Locale): Captcha => {
    if (!siteKey) return NO_CAPTCHA;
    const element = document.createElement('div');
    element.className = 'captcha';
    let token: string | null = null;
    let widgetId: string | null = null;
    const clear = () => { token = null; };

    void loadScript().then(() => {
        widgetId = window.turnstile?.render(element, {
            sitekey: siteKey,
            language: locale,
            callback: (value: string) => { token = value; },
            'expired-callback': clear,
            'error-callback': clear,
        }) ?? null;
    }).catch(clear);

    return {
        required: true,
        element,
        getToken: () => token,
        reset: () => {
            clear();
            if (widgetId !== null) window.turnstile?.reset(widgetId);
        },
    };
};
