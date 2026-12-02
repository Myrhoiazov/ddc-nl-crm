import type {
    CreateRemotePaymentParams, RefundRemoteParams, RemotePayment, RemoteRefund, TicketPaymentGateway,
} from './payment.types';

// Тестовая оплата для разработки: вместо Mollie покупатель попадает на страницу этого же
// сервера с кнопками «оплатить» и «отказаться». Платёж проходит тот же путь, что и настоящий:
// заказ подтверждает общая обработка сигнала о платеже, билеты выпускаются как обычно.
//
// Включается только в режиме разработки и только явным флагом; в продакшене недостижима.

type Env = Record<string, string | undefined>;

export const isFakePaymentEnabled = (env: Env = process.env): boolean => (
    env.MODE === 'development' && env.TICKETING_FAKE_PAYMENTS === 'true'
);

export const FAKE_CHECKOUT_PATH = '/api/v1/ticketing/dev/fake-checkout';

export type FakeOutcome = 'paid' | 'failed' | 'canceled';

const OUTCOMES: readonly FakeOutcome[] = ['paid', 'failed', 'canceled'];

export const readFakeOutcome = (value: unknown): FakeOutcome | null => (
    OUTCOMES.find((outcome) => outcome === value) ?? null
);

interface FakePayment {
    remote: RemotePayment;
    returnUrl: string;
}

// Платежи живут в памяти процесса: после перезапуска сервера незавершённая тестовая оплата
// теряется, заказ истечёт по своему сроку. Для разработки этого достаточно.
const payments = new Map<string, FakePayment>();
const idByIdempotencyKey = new Map<string, string>();

// Страница оплаты открывается на том же сервере, куда потом вернётся покупатель.
const buildCheckoutUrl = (redirectUrl: string, paymentId: string): string => {
    const url = new URL(FAKE_CHECKOUT_PATH, redirectUrl);
    url.searchParams.set('payment', paymentId);
    return url.toString();
};

const createPayment = async (params: CreateRemotePaymentParams): Promise<RemotePayment> => {
    const existingId = idByIdempotencyKey.get(params.idempotencyKey);
    const existing = existingId ? payments.get(existingId) : undefined;
    if (existing) return existing.remote;

    const id = `tr_fake${params.orderId}x${payments.size + 1}`;
    const remote: RemotePayment = {
        id,
        status: 'open',
        amountCents: params.amountCents,
        currency: params.currency,
        mode: params.mode,
        checkoutUrl: buildCheckoutUrl(params.redirectUrl, id),
        isCancelable: true,
        expiresAt: null,
        paidAt: null,
        method: null,
        refundedCents: 0,
        chargedBackCents: 0,
        metadata: { source: 'ticketing', orderId: params.orderId },
    };
    payments.set(id, { remote, returnUrl: params.redirectUrl });
    idByIdempotencyKey.set(params.idempotencyKey, id);
    return remote;
};

const getPayment = async (paymentId: string): Promise<RemotePayment> => {
    const payment = payments.get(paymentId);
    if (!payment) throw new Error(`Unknown fake payment ${paymentId}`);
    return payment.remote;
};

const cancelPayment = async (paymentId: string): Promise<RemotePayment> => settleFakePayment(paymentId, 'canceled').remote;

const refunds = new Map<string, RemoteRefund>();

// Тестовый возврат: тот же ключ даёт тот же возврат, деньги никуда не двигаются.
const refundPayment = async (params: RefundRemoteParams): Promise<RemoteRefund> => {
    const payment = payments.get(params.molliePaymentId);
    if (!payment) throw new Error(`Unknown fake payment ${params.molliePaymentId}`);
    const existing = refunds.get(params.refundKey);
    if (existing) return existing;
    const refund: RemoteRefund = { id: `re_fake${refunds.size + 1}`, status: 'refunded' };
    refunds.set(params.refundKey, refund);
    payment.remote = { ...payment.remote, refundedCents: payment.remote.refundedCents + params.amountCents };
    return refund;
};

export const fakeGateway: TicketPaymentGateway = { createPayment, getPayment, cancelPayment, refundPayment };

export const findFakePayment = (paymentId: string): FakePayment | null => payments.get(paymentId) ?? null;

// Решение на тестовой странице оплаты. Уже завершённый платёж не меняется: повторное нажатие
// или возврат «назад» не превращает оплаченный заказ в отменённый.
export function settleFakePayment(paymentId: string, outcome: FakeOutcome, now: Date = new Date()): FakePayment {
    const payment = payments.get(paymentId);
    if (!payment) throw new Error(`Unknown fake payment ${paymentId}`);
    if (payment.remote.status !== 'open') return payment;
    payment.remote = {
        ...payment.remote,
        status: outcome,
        isCancelable: false,
        paidAt: outcome === 'paid' ? now : null,
        method: outcome === 'paid' ? 'ideal' : null,
    };
    return payment;
}

export const resetFakePayments = () => {
    payments.clear();
    idByIdempotencyKey.clear();
    refunds.clear();
};
