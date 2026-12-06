import type { Request, Response } from 'express';
import prisma from '../../../prisma/prisma-client';
import {
    FAKE_CHECKOUT_PATH, fakeGateway, findFakePayment, isFakePaymentEnabled, readFakeOutcome, settleFakePayment,
} from './payment.fake-gateway';
import { isMolliePaymentId, toMollieAmount } from './payment.policy';
import { syncPayment } from './payment.service';
import { readPaymentConfig, readTicketTokenConfig } from './ticketing.config';

// Страница тестовой оплаты (только разработка). Без флага маршрут отвечает 404, как несуществующий.

const escapeHtml = (value: string): string => value
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const outcomeLink = (paymentId: string, outcome: string, label: string, primary = false): string => {
    const href = `${FAKE_CHECKOUT_PATH}/settle?payment=${encodeURIComponent(paymentId)}&outcome=${outcome}`;
    const style = primary ? 'background:#16a34a;color:#fff;border-color:#16a34a' : 'background:#fff;color:#111';
    return `<a href="${escapeHtml(href)}" style="display:block;padding:14px 18px;margin:10px 0;border:1px solid #d1d5db;border-radius:10px;text-align:center;text-decoration:none;font-weight:600;${style}">${escapeHtml(label)}</a>`;
};

export const renderFakeCheckoutPage = (payment: { id: string; amountCents: number; currency: string }): string => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Test payment</title></head>
<body style="margin:0;font-family:system-ui,sans-serif;background:#f3f4f6;color:#111">
<main style="max-width:420px;margin:48px auto;padding:24px;background:#fff;border-radius:14px">
<p style="margin:0 0 8px;padding:6px 10px;background:#fef3c7;border-radius:8px;font-size:14px">Test payment — development only, no money moves.</p>
<h1 style="font-size:22px;margin:16px 0 4px">${escapeHtml(payment.currency)} ${escapeHtml(toMollieAmount(payment.amountCents))}</h1>
<p style="margin:0 0 16px;color:#6b7280;font-size:14px">${escapeHtml(payment.id)}</p>
${outcomeLink(payment.id, 'paid', 'Pay', true)}
${outcomeLink(payment.id, 'failed', 'Fail the payment')}
${outcomeLink(payment.id, 'canceled', 'Cancel')}
</main>
</body>
</html>`;

const openFakePayment = (req: Request) => {
    const paymentId: unknown = req.query.payment;
    if (!isFakePaymentEnabled() || !isMolliePaymentId(paymentId)) return null;
    return findFakePayment(paymentId);
};

export const fakeCheckoutPageController = async (req: Request, res: Response) => {
    const payment = openFakePayment(req);
    if (!payment) return res.status(404).send('Not found');
    return res.type('html').send(renderFakeCheckoutPage(payment.remote));
};

// Решение покупателя приходит обычной ссылкой (GET): это инструмент разработки, а не платёжный
// API. Заказ подтверждает та же обработка, что и по webhook настоящей Mollie.
export const fakeCheckoutSettleController = async (req: Request, res: Response) => {
    const payment = openFakePayment(req);
    const outcome = readFakeOutcome(req.query.outcome);
    const config = readPaymentConfig();
    if (!payment || !outcome || !config) return res.status(404).send('Not found');

    const settled = settleFakePayment(payment.remote.id, outcome);
    await syncPayment({ prisma, gateway: fakeGateway, config, ticketTokens: readTicketTokenConfig() }, settled.remote.id, 'WEBHOOK');
    return res.redirect(303, settled.returnUrl);
};
