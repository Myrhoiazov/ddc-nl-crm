import { fetchConfig, recoverOrder } from '../api';
import { createCaptcha, type Captcha } from '../checkout/captcha';
import type { ScreenContext } from '../context';
import { h } from '../dom';

// Восстановление заказа (B7): номер заказа и email. Ответ одинаков, существует заказ или нет, —
// по форме нельзя перебирать номера и адреса; ссылка уходит только письмом на адрес из заказа.

const ORDER_NUMBER_MIN = 3;
const ORDER_NUMBER_MAX = 16;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const isOrderNumberValid = (value: string): boolean => (
    value.trim().length >= ORDER_NUMBER_MIN && value.trim().length <= ORDER_NUMBER_MAX
);

interface RecoveryParts {
    form: HTMLFormElement;
    number: HTMLInputElement;
    email: HTMLInputElement;
    numberError: HTMLElement;
    emailError: HTMLElement;
    submit: HTMLButtonElement;
    result: HTMLElement;
    captchaSlot: HTMLElement;
    captcha: Captcha | null;
}

const input = (attrs: Record<string, string>): HTMLInputElement => h('input', { class: 'field__input', attrs: { required: '', ...attrs } });

const buildParts = (context: ScreenContext): RecoveryParts => {
    const { messages } = context;
    return {
        form: h('form', { class: 'checkout', attrs: { novalidate: '' } }),
        number: input({ id: 'recover-number', name: 'orderNumber', type: 'text', autocomplete: 'off', autocapitalize: 'characters', maxlength: '16', 'aria-describedby': 'recover-number-hint recover-number-error' }),
        email: input({ id: 'recover-email', name: 'email', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '190', 'aria-describedby': 'recover-email-error' }),
        numberError: h('p', { class: 'field__error', attrs: { id: 'recover-number-error' } }),
        emailError: h('p', { class: 'field__error', attrs: { id: 'recover-email-error' } }),
        submit: h('button', { class: 'button button--primary button--wide', attrs: { type: 'submit' } }, messages.recoverySubmit),
        result: h('p', { class: 'notice notice--neutral', attrs: { role: 'status' } }),
        captchaSlot: h('div', {}),
        captcha: null,
    };
};

const assemble = (parts: RecoveryParts, context: ScreenContext) => {
    const { messages } = context;
    parts.form.append(
        h(
            'div',
            { class: 'field' },
            h('label', { attrs: { for: 'recover-number' } }, messages.fieldOrderNumber),
            parts.number,
            h('p', { class: 'field__hint', attrs: { id: 'recover-number-hint' } }, messages.fieldOrderNumberHint),
            parts.numberError,
        ),
        h('div', { class: 'field' }, h('label', { attrs: { for: 'recover-email' } }, messages.fieldEmail), parts.email, parts.emailError),
        parts.captchaSlot,
        parts.result,
        parts.submit,
    );
};

const validate = (parts: RecoveryParts, context: ScreenContext): boolean => {
    const numberValid = isOrderNumberValid(parts.number.value);
    const emailValid = EMAIL_PATTERN.test(parts.email.value.trim());
    parts.numberError.textContent = numberValid ? '' : context.messages.errorOrderNumber;
    parts.emailError.textContent = emailValid ? '' : context.messages.errorEmail;
    parts.number.setAttribute('aria-invalid', String(!numberValid));
    parts.email.setAttribute('aria-invalid', String(!emailValid));
    if (!numberValid) parts.number.focus();
    else if (!emailValid) parts.email.focus();
    return numberValid && emailValid;
};

const HTTP_FORBIDDEN = 403;

const failureText = (error: unknown, context: ScreenContext): string => {
    const status = (error as { status?: number }).status;
    return status === HTTP_FORBIDDEN ? context.messages.errorCaptcha : context.messages.recoveryFailed;
};

const send = async (parts: RecoveryParts, context: ScreenContext) => {
    parts.submit.disabled = true;
    parts.result.textContent = '';
    try {
        await recoverOrder({
            orderNumber: parts.number.value.trim(), email: parts.email.value.trim(), captchaToken: parts.captcha?.getToken() ?? null,
        });
        if (context.scope.alive) parts.result.textContent = context.messages.recoverySent;
    } catch (error) {
        if (context.scope.alive) parts.result.textContent = failureText(error, context);
    }
    parts.captcha?.reset();
    parts.submit.disabled = false;
};

// Captcha появляется, когда витрина узнаёт site key; без настройки Turnstile её нет.
const mountCaptcha = async (parts: RecoveryParts, context: ScreenContext) => {
    try {
        const config = await fetchConfig();
        if (!context.scope.alive) return;
        parts.captcha = createCaptcha(config.captchaSiteKey, context.locale);
        if (parts.captcha.element) parts.captchaSlot.append(parts.captcha.element);
    } catch {
        // Без конфигурации форма отправится без captcha; сервер сам решит, достаточно ли этого.
    }
};

export const createRecoveryForm = (context: ScreenContext): HTMLFormElement => {
    const parts = buildParts(context);
    assemble(parts, context);
    void mountCaptcha(parts, context);
    parts.form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!parts.submit.disabled && validate(parts, context)) void send(parts, context);
    });
    return parts.form;
};
