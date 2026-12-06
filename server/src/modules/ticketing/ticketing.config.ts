import type { OrderSettings } from './order.types';
import { isFakePaymentEnabled } from './payment.fake-gateway';
import type { PaymentConfig } from './payment.types';
import type { TicketSmtpConfig } from './ticket-delivery.types';
import type { TicketTokenConfig } from './ticket.types';

// Настройки публичной продажи из окружения. Продажа выключена, пока явно не задан флаг и
// секрет токенов: неполная конфигурация не должна открывать публичный API.

const MIN_TOKEN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

export interface TicketingConfig {
    salesEnabled: boolean;
    tokenSecret: string | null;
    orderSettings: Partial<OrderSettings>;
}

const readTokenSecret = (env: Env): string | null => {
    const secret = env.TICKETING_TOKEN_SECRET?.trim() ?? '';
    return secret.length >= MIN_TOKEN_SECRET_LENGTH ? secret : null;
};

const readFeeCents = (env: Env): number | undefined => {
    const fee = Number(env.TICKETING_FEE_CENTS);
    return env.TICKETING_FEE_CENTS && Number.isInteger(fee) && fee >= 0 ? fee : undefined;
};

const readOrderSettings = (env: Env): Partial<OrderSettings> => {
    const settings: Partial<OrderSettings> = {};
    const feeCents = readFeeCents(env);
    if (feeCents !== undefined) settings.feeCents = feeCents;
    if (env.TICKETING_TERMS_VERSION?.trim()) settings.termsVersion = env.TICKETING_TERMS_VERSION.trim();
    return settings;
};

// Адрес, которому можно доверить ссылку для покупателя: только HTTPS и без логина в адресе.
export const readHttpsUrl = (value: string | undefined): string | null => {
    if (!value) return null;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
    } catch {
        return null;
    }
};

const readSiteOrigin = (env: Env): string | null => {
    try {
        return new URL(env.PUBLIC_SITE_URL ?? '').origin;
    } catch {
        return null;
    }
};

// Тестовая оплата (только разработка): адреса возврата и webhook не нужно задавать вручную,
// они ведут на этот же сервер и могут быть обычным http. Режим всегда TEST.
const readFakePaymentConfig = (env: Env): PaymentConfig | null => {
    const origin = readSiteOrigin(env);
    if (!origin) return null;
    return {
        mode: 'TEST',
        returnUrl: `${origin}/tickets/?step=order`,
        webhookUrl: `${origin}/api/v1/ticketing/webhooks/mollie`,
    };
};

export const readPaymentConfig = (env: Env = process.env): PaymentConfig | null => {
    if (isFakePaymentEnabled(env)) return readFakePaymentConfig(env);
    const mode = env.TICKETING_PAYMENT_MODE ?? 'TEST';
    const returnUrl = readHttpsUrl(env.TICKETING_PAYMENT_RETURN_URL);
    const webhookUrl = readHttpsUrl(env.TICKETING_PAYMENT_WEBHOOK_URL);
    if (!returnUrl || !webhookUrl || (mode !== 'TEST' && mode !== 'LIVE')) return null;
    return { mode, returnUrl, webhookUrl };
};

export const readTicketingConfig = (env: Env = process.env): TicketingConfig => ({
    salesEnabled: env.TICKETING_SALES_ENABLED === 'true',
    tokenSecret: readTokenSecret(env),
    orderSettings: readOrderSettings(env),
});

export const isPublicSalesReady = (config: TicketingConfig): boolean => (
    config.salesEnabled && config.tokenSecret !== null
);

// Билеты подписываются отдельным секретом; пока он не задан, используется секрет токенов
// заказа. Секрет один: набора ключей по версиям нет. Поэтому после первой продажи его менять
// нельзя (в том числе добавлять отдельный секрет поверх общего): покупатели не смогут заново
// скачать уже выпущенные билеты, а повторная отправка писем не пройдёт. Версия хранится в билете
// и попадает в токен как задел под ротацию, но сама по себе старые билеты не сохраняет.
export const readTicketTokenConfig = (env: Env = process.env): TicketTokenConfig | null => {
    const dedicated = env.TICKETING_TICKET_TOKEN_SECRET?.trim() ?? '';
    const fallback = env.TICKETING_TOKEN_SECRET?.trim() ?? '';
    const secret = dedicated.length >= MIN_TOKEN_SECRET_LENGTH ? dedicated : fallback;
    const version = Number(env.TICKETING_TICKET_TOKEN_VERSION ?? 1);
    if (secret.length < MIN_TOKEN_SECRET_LENGTH || !Number.isInteger(version) || version < 1) return null;
    return { secret, version };
};

// Страница условий продажи на сайте: витрина ставит на неё ссылку у согласия покупателя.
export const readTermsUrl = (env: Env = process.env): string | null => readHttpsUrl(env.TICKETING_TERMS_URL);

// Общая политика возвратов: витрина показывает её, если у события нет своей ссылки.
export const readRefundPolicyUrl = (env: Env = process.env): string | null => readHttpsUrl(env.TICKETING_REFUND_POLICY_URL);

// Отправка билетов включается отдельно от продажи: outbox накапливается и без SMTP,
// а фоновый worker не должен отправлять письма до явного разрешения оператора.
export const isTicketEmailEnabled = (env: Env = process.env): boolean => env.TICKETING_EMAIL_ENABLED === 'true';

// Адрес страницы заказа в витрине. Без отдельной настройки используется страница результата
// платежа: ссылка восстановления ведёт туда же, куда покупателя после оплаты.
export const readTicketOrderUrl = (env: Env = process.env): string | null => (
    readHttpsUrl(env.TICKETING_ORDER_URL) ?? readHttpsUrl(env.TICKETING_PAYMENT_RETURN_URL)
);

export const readTicketSmtpConfig = (env: Env = process.env): TicketSmtpConfig | null => {
    const host = env.SMTP_HOST?.trim() ?? '';
    const user = env.SMTP_USER?.trim() ?? '';
    const password = env.SMTP_PASSWORD ?? '';
    if (!host || !user || !password) return null;

    const configuredPort = Number(env.SMTP_PORT ?? 587);
    const port = Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort <= 65_535
        ? configuredPort
        : 587;
    return {
        host,
        port,
        secure: env.SMTP_SECURE === 'true' || port === 465,
        user,
        password,
        from: env.SMTP_FROM?.trim() || user,
    };
};
