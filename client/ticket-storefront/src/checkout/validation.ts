// Проверка формы покупателя до отправки. Правила повторяют серверную checkoutSchema:
// сервер всё равно проверит сам, но покупатель видит ошибку у поля сразу.

export interface BuyerForm {
    name: string;
    email: string;
    acceptTerms: boolean;
}

export type BuyerField = keyof BuyerForm;

const NAME_MIN = 2;
const NAME_MAX = 120;
const EMAIL_MAX = 190;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isNameValid = (name: string): boolean => name.trim().length >= NAME_MIN && name.trim().length <= NAME_MAX;

const isEmailValid = (email: string): boolean => email.trim().length <= EMAIL_MAX && EMAIL_PATTERN.test(email.trim());

export const validateBuyer = (form: BuyerForm): BuyerField[] => {
    const invalid: BuyerField[] = [];
    if (!isNameValid(form.name)) invalid.push('name');
    if (!isEmailValid(form.email)) invalid.push('email');
    if (!form.acceptTerms) invalid.push('acceptTerms');
    return invalid;
};

export const normalizeBuyer = (form: BuyerForm) => ({ name: form.name.trim(), email: form.email.trim().toLowerCase() });
