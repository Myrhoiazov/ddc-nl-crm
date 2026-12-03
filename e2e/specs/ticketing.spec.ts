import { expect, test, type Page } from '@playwright/test';

// One buyer's journey through ticketing, on the real storefront, API and database. Only the
// payment provider is replaced: the fake gateway serves its own checkout page.

const STOREFRONT = 'http://127.0.0.1:18081/tickets/?event=e2e-gala&lang=ru';
const BUYER = { name: 'Anna E2E', email: 'anna.e2e@example.test' };

const chooseSeat = (page: Page, row: number, seat: number) => (
    page.getByRole('button', { name: new RegExp(`Ряд ${row}, место ${seat}\\b`) }).first().click()
);

const buyTwoSeats = async (page: Page) => {
    await page.goto(STOREFRONT);
    await page.getByRole('link', { name: 'Выбрать места' }).click();
    // The list view exposes every seat as an ordinary button.
    await page.getByRole('button', { name: 'Список' }).click();
    await chooseSeat(page, 1, 1);
    await chooseSeat(page, 1, 2);
    await page.getByRole('button', { name: 'Продолжить' }).click();

    await expect(page.getByRole('heading', { name: 'Ваши места' })).toBeVisible();
    await page.getByLabel('Имя').fill(BUYER.name);
    await page.getByLabel('Email').fill(BUYER.email);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Оформить заказ' }).click();

    // The order page leads to the fake provider's page: pay, and the storefront shows the tickets.
    await page.getByRole('link', { name: 'Оплатить' }).click();
    await page.getByRole('link', { name: 'Pay', exact: true }).click();
    await expect(page.getByText('Оплата прошла.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ваши билеты' })).toBeVisible();
};

// The short code printed on a ticket, as staff see it next to the seat in the order card.
const ticketCodeOf = async (order: ReturnType<Page['locator']>, seat: string): Promise<string> => {
    const row = order.getByRole('listitem').filter({ hasText: seat }).first();
    const code = /\b[0-9A-F]{8}\b/.exec(await row.innerText());
    if (!code) throw new Error(`No ticket code next to ${seat}`);
    return code[0];
};

test('a buyer pays for two seats, staff find the order, admit one guest and refund the other seat', async ({ page }) => {
    await buyTwoSeats(page);

    // Staff find the order by the buyer's email.
    await page.goto(`/ticketing/orders?q=${encodeURIComponent(BUYER.email)}`);
    const order = page.getByRole('listitem').filter({ hasText: BUYER.name }).first();
    await expect(order).toContainText('Оплачен');
    await expect(order).toContainText('E2E Gala');
    const firstCode = await ticketCodeOf(order, 'место 1');

    // The first guest is admitted exactly once.
    await page.goto('/ticketing/check-in');
    // The shared Select does not tie its label to the control, so the session is picked by role.
    await page.getByRole('combobox').selectOption({ index: 1 });
    await page.getByLabel('Код билета').fill(firstCode);
    await page.getByRole('button', { name: 'Проверить' }).click();
    await expect(page.getByText(BUYER.name)).toBeVisible();
    await page.getByLabel('Код билета').fill(firstCode);
    await page.getByRole('button', { name: 'Проверить' }).click();
    await expect(page.getByText(/уже/i).first()).toBeVisible();

    // The used ticket cannot be refunded; the other seat is.
    await page.goto(`/ticketing/orders?q=${encodeURIComponent(BUYER.email)}`);
    await page.getByRole('button', { name: 'Оформить возврат' }).click();
    const refund = page.getByRole('group', { name: 'Возврат по заказу' });
    await expect(refund.getByRole('checkbox').first()).toBeDisabled();
    await refund.getByLabel('Причина возврата').fill('E2E: гость не придёт');
    await refund.getByRole('button', { name: 'Вернуть деньги' }).click();
    await refund.getByRole('button', { name: 'Да, вернуть' }).click();

    await expect(page.getByRole('listitem').filter({ hasText: BUYER.name }).first()).toContainText('Частичный возврат');
    await page.reload();
    await expect(page.getByRole('listitem').filter({ hasText: BUYER.name }).first()).toContainText('Частичный возврат');

    // Nothing is left for a human to resolve.
    await page.goto('/ticketing/attention');
    await expect(page.getByRole('status')).toContainText('Всё в порядке');
});
