import { fetchOrder } from '../api';
import type { ScreenContext } from '../context';
import { h, replaceContent } from '../dom';
import { fill, formatPrice, formatSessionTime } from '../format';
import type { Messages } from '../i18n';
import { rememberOrderToken } from '../order/order-ref';
import type { OrderItem, PublicOrder } from '../types';
import { describeFailure, renderFailure, renderLoading } from './state';

// Заказ по токену из фрагмента адреса: состав, серверная сумма и переход к оплате.

const itemName = (item: OrderItem, messages: Messages): string => fill(
    item.sectionLabel ? messages.seatNameWithSection : messages.seatName,
    { section: item.sectionLabel, row: item.rowLabel, seat: item.seatLabel },
);

const money = (cents: number, order: PublicOrder, context: ScreenContext): string => formatPrice(cents, order.currency, context.locale);

const renderItem = (item: OrderItem, order: PublicOrder, context: ScreenContext): HTMLElement => h(
    'li',
    { class: 'cart__line' },
    h('span', {}, itemName(item, context.messages)),
    h('span', { class: 'cart__category' }, item.categoryName),
    h('strong', {}, money(item.priceCents, order, context)),
);

const totalLine = (label: string, value: string, strong = false): HTMLElement => h(
    'p', { class: strong ? 'order__sum order__sum--total' : 'order__sum' }, h('span', {}, label), h('strong', {}, value),
);

// Суммы — из ответа сервера. Сбор показан отдельной строкой, только если он не нулевой.
const renderTotals = (order: PublicOrder, context: ScreenContext): HTMLElement => {
    const { messages } = context;
    return h(
        'div',
        { class: 'order__totals' },
        order.feeCents > 0 && totalLine(messages.orderSubtotal, money(order.subtotalCents, order, context)),
        order.feeCents > 0 && totalLine(messages.orderFee, money(order.feeCents, order, context)),
        totalLine(messages.orderTotal, money(order.totalCents, order, context), true),
    );
};

// Оплата открывается на верхнем уровне, не во фрейме: Mollie нельзя встраивать, а браузер
// разрешает фрейму менять адрес окна только по явному действию покупателя — отсюда ссылка-кнопка.
const renderPayment = (order: PublicOrder, context: ScreenContext, orderToken: string): HTMLElement => {
    const { messages } = context;
    if (order.status !== 'PENDING_PAYMENT' || !order.checkoutUrl) {
        return h('p', { class: 'order__status' }, fill(messages.orderStatusNote, { status: order.status }));
    }
    return h(
        'div',
        { class: 'order__pay' },
        h('p', { class: 'order__deadline' }, fill(messages.orderPayBefore, { time: formatSessionTime(order.paymentDeadlineAt, context.locale) })),
        h('a', { class: 'button button--primary button--wide', attrs: { href: context.links.pay(orderToken), target: '_top' } }, messages.payButton),
    );
};

export const buildOrderView = (order: PublicOrder, context: ScreenContext, orderToken: string): HTMLElement => h(
    'article',
    { class: 'order' },
    h('h1', { class: 'event__title' }, fill(context.messages.orderHeading, { number: order.number })),
    h('ul', { class: 'cart__lines' }, ...order.items.map((item) => renderItem(item, order, context))),
    renderTotals(order, context),
    renderPayment(order, context, orderToken),
);

const missingOrder = (messages: Messages) => ({ title: messages.orderMissingTitle, text: messages.orderMissingText });

export const renderOrderScreen = async (container: HTMLElement, context: ScreenContext, orderToken: string | null): Promise<void> => {
    renderLoading(container, context);
    try {
        // Без токена запрос не отправляется: ответ был бы тем же «не найдено».
        if (!orderToken) throw new Error('missing order token');
        const order = await fetchOrder(orderToken);
        if (!context.scope.alive) return;
        replaceContent(container, buildOrderView(order, context, orderToken));
        context.onShown(container);
    } catch (error) {
        if (!context.scope.alive) return;
        const retry = () => { void renderOrderScreen(container, context, orderToken); };
        const failure = orderToken ? describeFailure(error, context.messages, missingOrder(context.messages)) : { ...missingOrder(context.messages), canRetry: false };
        renderFailure(container, context, failure, retry);
    }
};

const isSafeCheckoutUrl = (url: string | null): url is string => Boolean(url?.startsWith('https://'));

// Промежуточная страница верхнего уровня перед оплатой. Адрес оплаты берётся только из ответа
// сервера по токену заказа, из URL он не читается — открытого редиректа здесь нет.
export const renderPayScreen = async (container: HTMLElement, context: ScreenContext, orderToken: string | null): Promise<void> => {
    if (!orderToken) {
        await renderOrderScreen(container, context, null);
        return;
    }
    replaceContent(container, h('p', { class: 'state state--loading', attrs: { role: 'status' } }, context.messages.payRedirecting));
    try {
        const order = await fetchOrder(orderToken);
        if (!context.scope.alive) return;
        rememberOrderToken(orderToken);
        if (order.status === 'PENDING_PAYMENT' && isSafeCheckoutUrl(order.checkoutUrl)) context.leaveTo(order.checkoutUrl);
        else context.navigate(context.links.order(orderToken), { replace: true });
    } catch {
        if (context.scope.alive) await renderOrderScreen(container, context, orderToken);
    }
};
