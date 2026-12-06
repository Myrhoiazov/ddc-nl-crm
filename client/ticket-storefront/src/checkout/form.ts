import { createOrder } from '../api';
import type { ScreenContext } from '../context';
import { h } from '../dom';
import type { CheckoutResult, StorefrontConfig } from '../types';
import { createCaptcha, type Captcha } from './captcha';
import { describeCheckoutFailure, type CheckoutFailure } from './checkout-outcome';
import { normalizeBuyer, validateBuyer, type BuyerField, type BuyerForm } from './validation';

// Форма покупателя в корзине. При любой ошибке введённые данные остаются на месте.

export interface CheckoutFormOptions {
    context: ScreenContext;
    config: StorefrontConfig;
    holdToken: string;
    // Политика возвратов, которую покупатель видит до оформления; null — ссылки нет.
    refundPolicyUrl: string | null;
    onOrdered: (result: CheckoutResult) => void;
    // Удержание истекло или отменено: оформлять больше нечего.
    onHoldGone: () => void;
}

interface FormParts {
    form: HTMLFormElement;
    name: HTMLInputElement;
    email: HTMLInputElement;
    terms: HTMLInputElement;
    submit: HTMLButtonElement;
    alert: HTMLElement;
    errors: Record<BuyerField, HTMLElement>;
    captcha: Captcha;
}

const fieldError = (id: string): HTMLElement => h('p', { class: 'field__error', attrs: { id } });

// «Я принимаю {terms}» — ссылка на страницу условий сайта, если её адрес задан.
const renderTermsLabel = ({ context, config }: CheckoutFormOptions): (Node | string)[] => {
    const [before, after] = context.messages.termsAccept.split('{terms}');
    const link = config.termsUrl
        ? h('a', { attrs: { href: config.termsUrl, target: '_blank', rel: 'noopener' } }, context.messages.termsLink)
        : context.messages.termsLink;
    return [before, link, after ?? ''];
};

// «Отмена и возврат: прочитайте {link}» — только если адрес политики задан и безопасен.
const renderRefundPolicyNote = ({ context, refundPolicyUrl }: CheckoutFormOptions): HTMLElement | null => {
    if (!refundPolicyUrl?.startsWith('https://')) return null;
    const [before, after] = context.messages.refundPolicyNote.split('{link}');
    const link = h('a', { attrs: { href: refundPolicyUrl, target: '_blank', rel: 'noopener' } }, context.messages.refundPolicyLink);
    return h('p', { class: 'field__hint checkout__refund-policy' }, before, link, after ?? '');
};

const textInput = (attrs: Record<string, string>): HTMLInputElement => h('input', { class: 'field__input', attrs: { required: '', ...attrs } });

const buildParts = (options: CheckoutFormOptions): FormParts => {
    const { messages, locale } = options.context;
    return {
        form: h('form', { class: 'checkout', attrs: { novalidate: '' } }),
        name: textInput({ id: 'buyer-name', name: 'name', type: 'text', autocomplete: 'name', maxlength: '120', 'aria-describedby': 'buyer-name-error' }),
        email: textInput({
            id: 'buyer-email', name: 'email', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '190',
            'aria-describedby': 'buyer-email-hint buyer-email-error',
        }),
        terms: h('input', { attrs: { id: 'buyer-terms', name: 'acceptTerms', type: 'checkbox', required: '', 'aria-describedby': 'buyer-terms-error' } }),
        submit: h('button', { class: 'button button--primary button--wide', attrs: { type: 'submit' } }, messages.submitOrder),
        alert: h('p', { class: 'notice', attrs: { role: 'alert' } }),
        errors: { name: fieldError('buyer-name-error'), email: fieldError('buyer-email-error'), acceptTerms: fieldError('buyer-terms-error') },
        captcha: createCaptcha(options.config.captchaSiteKey, locale),
    };
};

const assemble = (parts: FormParts, options: CheckoutFormOptions) => {
    const { messages } = options.context;
    parts.form.append(
        h('h2', { class: 'cart__heading' }, messages.checkoutHeading),
        h('div', { class: 'field' }, h('label', { attrs: { for: 'buyer-name' } }, messages.fieldName), parts.name, parts.errors.name),
        h(
            'div',
            { class: 'field' },
            h('label', { attrs: { for: 'buyer-email' } }, messages.fieldEmail),
            parts.email,
            h('p', { class: 'field__hint', attrs: { id: 'buyer-email-hint' } }, messages.fieldEmailHint),
            parts.errors.email,
        ),
        h('div', { class: 'field' }, h('label', { class: 'field__check', attrs: { for: 'buyer-terms' } }, parts.terms, h('span', {}, ...renderTermsLabel(options))), parts.errors.acceptTerms),
        ...[renderRefundPolicyNote(options)].filter((note): note is HTMLElement => note !== null),
        ...(parts.captcha.element ? [parts.captcha.element] : []),
        parts.alert,
        parts.submit,
    );
};

const readForm = (parts: FormParts): BuyerForm => ({ name: parts.name.value, email: parts.email.value, acceptTerms: parts.terms.checked });

const showFieldErrors = (parts: FormParts, invalid: BuyerField[], options: CheckoutFormOptions) => {
    const { messages } = options.context;
    const text: Record<BuyerField, string> = { name: messages.errorName, email: messages.errorEmail, acceptTerms: messages.errorTerms };
    const inputs: Record<BuyerField, HTMLInputElement> = { name: parts.name, email: parts.email, acceptTerms: parts.terms };
    (Object.keys(inputs) as BuyerField[]).forEach((field) => {
        const failed = invalid.includes(field);
        parts.errors[field].textContent = failed ? text[field] : '';
        inputs[field].setAttribute('aria-invalid', String(failed));
    });
    if (invalid.length > 0) inputs[invalid[0]].focus();
};

const setBusy = (parts: FormParts, busy: boolean, options: CheckoutFormOptions) => {
    parts.submit.disabled = busy;
    parts.submit.textContent = busy ? options.context.messages.submitInProgress : options.context.messages.submitOrder;
};

const failureText = (failure: Exclude<CheckoutFailure, 'holdGone'>, options: CheckoutFormOptions): string => {
    const { messages } = options.context;
    return {
        closed: messages.sessionSalesClosed,
        captcha: messages.errorCaptcha,
        busy: messages.errorBusy,
        paymentUnavailable: messages.errorPaymentUnavailable,
        invalid: messages.errorCheckoutInvalid,
        failed: messages.errorCheckoutFailed,
    }[failure];
};

const placeOrder = async (parts: FormParts, options: CheckoutFormOptions) => {
    const { context, holdToken } = options;
    setBusy(parts, true, options);
    try {
        const buyer = { ...normalizeBuyer(readForm(parts)), locale: context.locale };
        const result = await createOrder({ holdToken, buyer, captchaToken: parts.captcha.getToken() });
        if (context.scope.alive) options.onOrdered(result);
    } catch (error) {
        if (!context.scope.alive) return;
        const failure = describeCheckoutFailure(error);
        if (failure === 'holdGone') {
            options.onHoldGone();
            return;
        }
        parts.alert.textContent = failureText(failure, options);
        parts.captcha.reset();
        setBusy(parts, false, options);
    }
};

const submit = (parts: FormParts, options: CheckoutFormOptions) => {
    // Пока заказ оформляется, повторная отправка ничего не делает: второй заказ не создаётся.
    if (parts.submit.disabled) return;
    const invalid = validateBuyer(readForm(parts));
    showFieldErrors(parts, invalid, options);
    parts.alert.textContent = '';
    if (invalid.length > 0) return;
    if (parts.captcha.required && !parts.captcha.getToken()) {
        parts.alert.textContent = options.context.messages.errorCaptchaPending;
        return;
    }
    void placeOrder(parts, options);
};

export interface CheckoutForm {
    element: HTMLFormElement;
    // Заказ сейчас оформляется: его исход решает ответ сервера, а не таймер и не кнопки экрана.
    isSubmitting(): boolean;
}

export const createCheckoutForm = (options: CheckoutFormOptions): CheckoutForm => {
    const parts = buildParts(options);
    assemble(parts, options);
    parts.form.addEventListener('submit', (event) => {
        event.preventDefault();
        submit(parts, options);
    });
    return { element: parts.form, isSubmitting: () => parts.submit.disabled };
};
