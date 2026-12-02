import type { Messages } from './i18n';
import type { Locale } from './types';

// Что нужно каждому экрану: язык покупателя и его словарь.
export interface ScreenContext {
    locale: Locale;
    messages: Messages;
}
