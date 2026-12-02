import type { Locale, Payment } from '@mollie/api-client';
import { getMollieClientContext } from '../payments/payments.auth.service';
import { normalizePaymentStatus } from '../payments/payments.utils.service';
import {
    fromMollieAmount, readPaymentMetadata, TICKETING_PAYMENT_SOURCE, toMollieAmount, toMollieLocale,
} from './payment.policy';
import { fakeGateway, isFakePaymentEnabled } from './payment.fake-gateway';
import type {
    CreateRemotePaymentParams, PaymentMode, RefundRemoteParams, RemotePayment, RemoteRefund, TicketPaymentGateway,
} from './payment.types';

// Адаптер Mollie: общий клиент CRM, но собственные webhook и metadata.source='ticketing'.

const toDate = (value?: string | null): Date | null => (value ? new Date(value) : null);

const toRemotePayment = (payment: Payment): RemotePayment => ({
    id: payment.id,
    status: normalizePaymentStatus(payment.status),
    amountCents: fromMollieAmount(payment.amount.value),
    currency: payment.amount.currency,
    mode: payment.mode === 'live' ? 'LIVE' : 'TEST',
    checkoutUrl: payment.getCheckoutUrl() ?? null,
    isCancelable: payment.isCancelable === true,
    expiresAt: toDate(payment.expiresAt),
    paidAt: toDate(payment.paidAt),
    method: payment.method ?? null,
    refundedCents: fromMollieAmount(payment.amountRefunded?.value) || 0,
    chargedBackCents: fromMollieAmount(payment.amountChargedBack?.value) || 0,
    metadata: readPaymentMetadata(payment.metadata),
});

const createPayment = async (params: CreateRemotePaymentParams): Promise<RemotePayment> => {
    const { client, usesOAuth } = await getMollieClientContext(params.mode);
    const profileId = usesOAuth ? process.env.TICKETING_MOLLIE_PROFILE_ID?.trim() : undefined;
    if (usesOAuth && !profileId) throw new Error('TICKETING_MOLLIE_PROFILE_ID is required with Mollie OAuth');

    const payment = await client.payments.create({
        ...(usesOAuth ? { profileId, testmode: params.mode === 'TEST' } : {}),
        amount: { currency: params.currency, value: toMollieAmount(params.amountCents) },
        description: params.description,
        redirectUrl: params.redirectUrl,
        webhookUrl: params.webhookUrl,
        locale: toMollieLocale(params.locale) as Locale | undefined,
        metadata: { source: TICKETING_PAYMENT_SOURCE, orderId: params.orderId, orderNumber: params.orderNumber },
        idempotencyKey: params.idempotencyKey,
    });
    return toRemotePayment(payment);
};

const getPayment = async (molliePaymentId: string, mode: PaymentMode): Promise<RemotePayment> => {
    const { client, usesOAuth } = await getMollieClientContext(mode);
    const options = usesOAuth ? { testmode: mode === 'TEST' } : undefined;
    return toRemotePayment(await client.payments.get(molliePaymentId, options));
};

const cancelPayment = async (molliePaymentId: string, mode: PaymentMode): Promise<RemotePayment> => {
    const { client, usesOAuth } = await getMollieClientContext(mode);
    const options = usesOAuth ? { testmode: mode === 'TEST' } : undefined;
    return toRemotePayment(await client.payments.cancel(molliePaymentId, options));
};

// Возврат, который Mollie отменила или не смогла провести, существующим не считается.
const DEAD_REFUND_STATUSES = ['failed', 'canceled'];

const refundKeyOf = (metadata: unknown): string | null => {
    const value = typeof metadata === 'string' ? safeParse(metadata) : metadata;
    const key = (value as { refundKey?: unknown } | null)?.refundKey;
    return typeof key === 'string' ? key : null;
};

const safeParse = (raw: string): unknown => {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

// Ключ идемпотентности Mollie живёт час. Чтобы повтор через день не вернул деньги дважды,
// сначала ищется возврат с тем же refundKey в metadata.
const refundPayment = async (params: RefundRemoteParams): Promise<RemoteRefund> => {
    const { client, usesOAuth } = await getMollieClientContext(params.mode);
    const context = { paymentId: params.molliePaymentId, ...(usesOAuth ? { testmode: params.mode === 'TEST' } : {}) };
    const existing = await client.paymentRefunds.page(context);
    const found = existing.find((refund) => refundKeyOf(refund.metadata) === params.refundKey && !DEAD_REFUND_STATUSES.includes(refund.status));
    if (found) return { id: found.id, status: found.status };

    const refund = await client.paymentRefunds.create({
        ...context,
        amount: { currency: params.currency, value: toMollieAmount(params.amountCents) },
        description: params.description,
        metadata: { source: TICKETING_PAYMENT_SOURCE, refundKey: params.refundKey },
        idempotencyKey: params.refundKey,
    });
    return { id: refund.id, status: refund.status };
};

const mollieGateway: TicketPaymentGateway = { createPayment, getPayment, cancelPayment, refundPayment };

let override: TicketPaymentGateway | null = null;

// В разработке с включённой тестовой оплатой Mollie не вызывается вовсе.
const defaultGateway = (): TicketPaymentGateway => (isFakePaymentEnabled() ? fakeGateway : mollieGateway);

export const getTicketPaymentGateway = (): TicketPaymentGateway => override ?? defaultGateway();

// Шов для тестов HTTP-маршрутов: настоящая Mollie в них не вызывается.
export const overrideTicketPaymentGateway = (gateway: TicketPaymentGateway | null) => {
    override = gateway;
};
